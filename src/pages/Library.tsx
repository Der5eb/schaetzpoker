import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useBlocker, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Board } from '../components/Board'
import { CategoryBadge } from '../components/CategoryBadge'
import { ChipMark } from '../components/ChipMark'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { Icon } from '../components/Icon'
import { Count, Progress, Tag } from '../components/QuestionBits'
import { Fixed, Shell } from '../components/Shell'
import { SwipeRow } from '../components/SwipeRow'
import { toColumns } from '../lib/board'
import { deleteQuestion, ensureCategory, fetchCategories, fetchQuestions, isHeldBack, missingForReady, suggestMeta, toInput, updateQuestion } from '../lib/data'
import { fallbackTitle, formatAnswer } from '../lib/format'
import type { Category, Question, QuestionStatus } from '../lib/types'
import { useWide } from '../lib/useWide'

// Nur am Desktop gebraucht (Bearbeiten neben den Spalten) – das Handy lädt ihn hier nicht mit
const QuestionEditor = lazy(() => import('./QuestionEditor').then((m) => ({ default: m.QuestionEditor })))

// 'incomplete' und 'held' sind Unterfilter von „Entwürfe“
type StatusFilter = 'all' | 'draft' | 'incomplete' | 'held' | 'open' | 'played'
type StatusTab = 'all' | 'draft' | 'open' | 'played'

const STATUS_LABELS: Record<StatusTab, string> = {
  all: 'Alle',
  open: 'Spielbereit',
  draft: 'Entwürfe',
  played: 'Gespielt',
}

const DRAFT_LABELS: Record<'draft' | 'incomplete' | 'held', string> = {
  draft: 'Alle Entwürfe',
  incomplete: 'Nicht vollständig',
  held: 'Zurückgehalten',
}

function tabOf(s: StatusFilter): StatusTab {
  return s === 'incomplete' || s === 'held' ? 'draft' : s
}

const FILTER_KEY = 'schaetzpoker:bibliothek-filter'

function loadFilter(): { status: StatusFilter; category: string } {
  try {
    return { status: 'all', category: 'all', ...JSON.parse(sessionStorage.getItem(FILTER_KEY) ?? '{}') }
  } catch {
    return { status: 'all', category: 'all' }
  }
}

function matchesStatus(q: Question, s: StatusFilter) {
  if (s === 'draft') return q.status === 'draft'
  if (s === 'incomplete') return q.status === 'draft' && !isHeldBack(q)
  if (s === 'held') return isHeldBack(q)
  if (s === 'open') return q.status === 'ready' && !q.played_at
  if (s === 'played') return !!q.played_at
  return true
}

interface SavedNotice {
  savedTitle: string
  savedReady: boolean
  aiFailed?: boolean
}

export function Library() {
  const location = useLocation()
  const navigate = useNavigate()
  const [notice, setNotice] = useState<SavedNotice | null>(() => {
    const st = location.state as SavedNotice | null
    return st?.savedTitle ? st : null
  })

  // Bestätigung nach dem Speichern: kurz zeigen, dann ausblenden (und nicht erneut beim Zurückblättern)
  useEffect(() => {
    if (!notice) return
    navigate('.', { replace: true, state: null })
    const t = window.setTimeout(() => setNotice(null), 4000)
    return () => window.clearTimeout(t)
  }, [notice, navigate])
  const [questions, setQuestions] = useState<Question[] | null>(null)
  const [categories, setCategories] = useState<Category[]>([])
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<StatusFilter>(() => loadFilter().status)
  const [categoryFilter, setCategoryFilter] = useState<string>(() => loadFilter().category)

  const wide = useWide()
  // Am Desktop zeigen die Spalten den Status – der Filter gilt nur fürs Handy
  const statusFilter = wide ? 'all' : status

  useEffect(() => {
    Promise.all([fetchQuestions(), fetchCategories()])
      .then(([qs, cs]) => {
        setQuestions(qs)
        setCategories(cs)
      })
      .catch(() => setError('Fragen konnten nicht geladen werden.'))
  }, [])

  useEffect(() => {
    try {
      sessionStorage.setItem(FILTER_KEY, JSON.stringify({ status, category: categoryFilter }))
    } catch {
      /* egal */
    }
  }, [status, categoryFilter])

  const byId = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories])

  // Kategorie und Suche – ohne Status, damit die Unterfilter von „Entwürfe“ ihre Anzahl zeigen können
  const matching = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('de')
    return (questions ?? []).filter((q) => {
      if (categoryFilter === 'none' && q.category_id) return false
      if (categoryFilter !== 'all' && categoryFilter !== 'none' && q.category_id !== categoryFilter) return false
      if (term && !`${q.title} ${q.question}`.toLocaleLowerCase('de').includes(term)) return false
      return true
    })
  }, [questions, categoryFilter, search])

  const filtered = useMemo(() => matching.filter((q) => matchesStatus(q, statusFilter)), [matching, statusFilter])

  const counts = useMemo(() => {
    const m = new Map<string, number>()
    for (const q of questions ?? []) {
      if (!matchesStatus(q, statusFilter)) continue
      const k = q.category_id ?? 'none'
      m.set(k, (m.get(k) ?? 0) + 1)
    }
    return m
  }, [questions, statusFilter])

  const total = [...counts.values()].reduce((a, b) => a + b, 0)

  // Vollständige Entwürfe (alles ausgefüllt, aber nicht spielbereit)
  const completeDrafts = (questions ?? []).filter(isHeldBack)
  const [releasing, setReleasing] = useState(false)

  async function releaseDrafts() {
    setReleasing(true)
    const updated = new Map<string, Question>()
    for (const q of completeDrafts) {
      try {
        updated.set(q.id, await updateQuestion(q.id, { status: 'ready' }))
      } catch (e) {
        console.error(e)
      }
    }
    setQuestions((qs) => qs?.map((q) => updated.get(q.id) ?? q) ?? null)
    setReleasing(false)
  }

  // Wischen: nach rechts zurückhalten/freigeben, nach links löschen
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null)
  const [deleting, setDeleting] = useState<Question | null>(null)

  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(null), 5000)
    return () => window.clearTimeout(t)
  }, [toast])

  function patchStatus(id: string, status: QuestionStatus) {
    setQuestions((qs) => qs?.map((q) => (q.id === id ? { ...q, status } : q)) ?? null)
  }

  async function changeStatus(id: string, from: QuestionStatus, to: QuestionStatus, undoable = true) {
    patchStatus(id, to)
    setToast(
      undoable
        ? { text: to === 'draft' ? 'Zurückgehalten' : 'Spielbereit', undo: () => void changeStatus(id, to, from, false) }
        : null,
    )
    try {
      await updateQuestion(id, { status: to })
    } catch (e) {
      console.error(e)
      patchStatus(id, from)
      setToast({ text: 'Hat nicht geklappt – bitte nochmal versuchen.' })
    }
  }

  async function removeQuestion(q: Question) {
    setDeleting(null)
    try {
      await deleteQuestion(q)
      if (q.id === selectedId) return questionDeleted(q.id)
      setQuestions((qs) => qs?.filter((x) => x.id !== q.id) ?? null)
      setToast({ text: 'Frage gelöscht' })
    } catch (e) {
      console.error(e)
      setToast({ text: 'Löschen fehlgeschlagen.' })
    }
  }

  // Bearbeiten neben den Spalten: Die offene Frage steht in der Adresse (?frage=…)
  const [searchParams] = useSearchParams()
  const selectedId = searchParams.get('frage')
  const selected = questions?.find((q) => q.id === selectedId)
  const unsaved = useRef(false)
  const onDirty = useCallback((dirty: boolean) => {
    unsaved.current = dirty
  }, [])

  // Nicht unbemerkt Änderungen verlieren – egal ob andere Frage, Link oder Zurück-Taste
  const blocker = useBlocker(
    ({ currentLocation: a, nextLocation: b }) => unsaved.current && (a.pathname !== b.pathname || a.search !== b.search),
  )
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (unsaved.current) e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])

  function closePanel() {
    navigate('/bibliothek', { replace: true })
  }

  function questionSaved(q: Question, aiFailed: boolean) {
    setQuestions((qs) => qs?.map((x) => (x.id === q.id ? q : x)) ?? null)
    // Die KI kann beim Speichern eine neue Kategorie angelegt haben
    if (q.category_id && !byId.has(q.category_id)) fetchCategories().then(setCategories).catch(console.error)
    setToast({ text: aiFailed ? 'Gespeichert – KI nicht erreichbar' : q.status === 'ready' ? 'Gespeichert · spielbereit' : 'Gespeichert' })
  }

  function questionDeleted(id: string) {
    unsaved.current = false
    setQuestions((qs) => qs?.filter((x) => x.id !== id) ?? null)
    setToast({ text: 'Frage gelöscht' })
    closePanel()
  }

  const unfinished = toColumns(filtered).work
  const nextUnfinished = unfinished[(unfinished.findIndex((q) => q.id === selectedId) + 1) % unfinished.length] as Question | undefined

  // Fragen, bei denen die KI beim Speichern nicht erreichbar war
  const unsorted = (questions ?? []).filter((q) => !q.category_id && q.question.trim())
  const [sorting, setSorting] = useState<{ running: boolean; done: number; failed: number; total: number } | null>(null)

  async function sortWithAi() {
    if (!questions) return
    let cats = categories
    let done = 0
    let failed = 0
    const total = unsorted.length
    const updated = new Map<string, Question>()
    setSorting({ running: true, done, failed, total })
    for (const q of unsorted) {
      try {
        const s = await suggestMeta(toInput(q), cats.map((c) => c.name))
        const { category, created } = await ensureCategory(s.category, cats)
        if (created) cats = [...cats, category]
        // Überschrift nur ersetzen, wenn sie noch der automatische Notbehelf ist
        const keepTitle = q.title.trim() && q.title !== fallbackTitle(q.question)
        updated.set(q.id, await updateQuestion(q.id, { category_id: category.id, ...(keepTitle ? {} : { title: s.title }) }))
        done++
      } catch (e) {
        console.error(e)
        failed++
      }
      setSorting({ running: true, done, failed, total })
    }
    setCategories(cats)
    setQuestions((qs) => qs?.map((q) => updated.get(q.id) ?? q) ?? null)
    setSorting(failed ? { running: false, done, failed, total } : null)
  }

  const statusKeys = Object.keys(STATUS_LABELS) as StatusTab[]
  const statusIndex = statusKeys.indexOf(tabOf(status))

  return (
    <Shell
      title="Bibliothek"
      back="/"
      wide
      actions={
        <>
          <Link to="/kategorien" className="btn btn-ghost btn-icon" aria-label="Kategorien verwalten" title="Kategorien verwalten">
            <Icon name="tag" weight="duotone" className="size-5 text-gold-300" />
          </Link>
          <Link to="/erfassen" className="btn btn-primary hidden min-h-11 lg:inline-flex">
            <Icon name="plus" weight="bold" className="size-4" /> Neue Frage
          </Link>
        </>
      }
    >
      {notice && (
        <div role="status" className="animate-enter mb-4 flex items-center gap-3 rounded-2xl border border-ok/35 bg-ok/[0.08] px-4 py-3">
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-ok text-felt-950">
            <Icon name="check" weight="bold" className="size-4" />
          </span>
          <p className="min-w-0 flex-1 text-sm text-cream-100">
            <span className="font-semibold">„{notice.savedTitle}“</span> gespeichert
            {notice.savedReady ? ' · spielbereit' : ' · als Entwurf'}
            {notice.aiFailed && <span className="block text-gold-200">KI nicht erreichbar – Einordnung später ergänzen.</span>}
          </p>
          <button type="button" aria-label="Meldung schließen" className="grid size-11 shrink-0 place-items-center rounded-full text-cream-300 hover:bg-white/5" onClick={() => setNotice(null)}>
            <Icon name="x" className="size-4" />
          </button>
        </div>
      )}

      <div className="lg:mb-5 lg:flex lg:items-center lg:gap-4">
        <label className="relative mb-3 block lg:mb-0 lg:w-72 lg:shrink-0">
          <Icon name="search" className="pointer-events-none absolute top-1/2 left-3.5 size-[1.1rem] -translate-y-1/2 text-cream-400" />
          <input
            className="field pl-10"
            type="search"
            aria-label="Fragen durchsuchen"
            placeholder="Suchen"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>

        <div role="tablist" aria-label="Status" className="relative mb-4 grid grid-cols-4 rounded-xl lg:hidden bg-felt-950/60 p-1 text-sm ring-1 ring-white/[0.06]">
          <span
            aria-hidden="true"
            className="absolute inset-y-1 left-1 w-[calc((100%-0.5rem)/4)] rounded-lg bg-felt-700 shadow-[var(--shadow-lift)] transition-transform duration-300 ease-[var(--ease-out-expo)]"
            style={{ transform: `translateX(${statusIndex * 100}%)` }}
          />
          {statusKeys.map((s) => (
            <button
              key={s}
              type="button"
              role="tab"
              aria-selected={tabOf(status) === s}
              onClick={() => setStatus(s)}
              className={`relative min-h-11 rounded-lg py-2 font-medium transition-colors ${tabOf(status) === s ? 'text-cream-50' : 'text-cream-400 hover:text-cream-100'}`}
            >
              {STATUS_LABELS[s]}
            </button>
          ))}
        </div>

        {tabOf(statusFilter) === 'draft' && questions && (
          <div role="group" aria-label="Entwürfe" className="-mx-4 mb-3 flex min-w-0 gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
            {(Object.keys(DRAFT_LABELS) as (keyof typeof DRAFT_LABELS)[]).map((s) => (
              <Chip key={s} active={status === s} onClick={() => setStatus(s)}>
                {s === 'incomplete' && <Icon name="pencil" className="size-3.5 text-gold-300" />}
                {s === 'held' && <Icon name="eyeOff" className="size-3.5 text-gold-300" />}
                {DRAFT_LABELS[s]} <Count n={matching.filter((q) => matchesStatus(q, s)).length} />
              </Chip>
            ))}
          </div>
        )}

        <div className={`-mx-4 mb-6 flex min-w-0 gap-2 overflow-x-auto px-4 pb-1 lg:m-0 lg:p-0 [scrollbar-width:none] ${questions ? '' : 'invisible'}`}>
          <Chip active={categoryFilter === 'all'} onClick={() => setCategoryFilter('all')}>
            Alle <Count n={total} />
          </Chip>
          {categories.filter((c) => (counts.get(c.id) ?? 0) > 0 || categoryFilter === c.id).map((c) => (
            <Chip key={c.id} active={categoryFilter === c.id} onClick={() => setCategoryFilter(c.id)}>
              <span className="size-2 rounded-full" style={{ background: c.color }} />
              {c.name} <Count n={counts.get(c.id) ?? 0} />
            </Chip>
          ))}
          {(counts.get('none') ?? 0) > 0 && (
            <Chip active={categoryFilter === 'none'} onClick={() => setCategoryFilter('none')}>
              ohne Kategorie <Count n={counts.get('none') ?? 0} />
            </Chip>
          )}
        </div>
      </div>

      {(unsorted.length > 0 || sorting) && (
        <div className="mb-5 flex items-center justify-between gap-3 rounded-2xl border border-gold-400/25 bg-gold-400/[0.06] px-4 py-3">
          <p className="text-sm text-cream-200">
            {sorting?.running
              ? `KI ordnet ein … ${sorting.done + sorting.failed} von ${sorting.total}`
              : sorting
                ? `${sorting.done} eingeordnet, ${sorting.failed} fehlgeschlagen (KI überlastet) – gleich nochmal versuchen.`
                : `${unsorted.length} ${unsorted.length === 1 ? 'Frage' : 'Fragen'} ohne Kategorie`}
          </p>
          {unsorted.length > 0 && (
            <button type="button" className="btn btn-ghost shrink-0 px-3 py-2 text-sm" disabled={sorting?.running} onClick={sortWithAi}>
              <Icon name="sparkle" weight="duotone" className={`size-4 text-gold-300 ${sorting?.running ? 'animate-spin' : ''}`} /> Einordnen
            </button>
          )}
        </div>
      )}

      {(statusFilter === 'draft' || statusFilter === 'held') && completeDrafts.length > 0 && (
        <div className="mb-5 flex items-center justify-between gap-3 rounded-2xl border border-ok/30 bg-ok/[0.07] px-4 py-3">
          <p className="text-sm text-cream-100">
            {completeDrafts.length} {completeDrafts.length === 1 ? 'Entwurf ist' : 'Entwürfe sind'} vollständig
          </p>
          <button type="button" className="btn btn-ghost min-h-11 shrink-0 px-3 py-2 text-sm" disabled={releasing} onClick={releaseDrafts}>
            <Icon name="check" weight="bold" className="size-4 text-ok" /> {releasing ? 'Gibt frei …' : 'Alle spielbereit machen'}
          </button>
        </div>
      )}

      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      {!questions && !error && <p className="text-cream-400">Lädt …</p>}
      {questions && questions.length === 0 && (
        <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
          <Icon name="cards" weight="duotone" className="size-14 text-gold-300/80" />
          <p className="font-display text-2xl font-extrabold text-cream-50">Noch keine Fragen</p>
          <p className="max-w-[28ch] text-cream-400">Die erste Schätzfrage ist schnell notiert – Hinweise und Lösung kannst du später ergänzen.</p>
          <Link to="/erfassen" className="btn btn-primary mt-3">
            <Icon name="plus" weight="bold" className="size-4" /> Frage erfassen
          </Link>
        </div>
      )}
      {!wide && questions && questions.length > 0 && filtered.length === 0 && <p className="py-8 text-center text-cream-400">Keine Fragen für diesen Filter.</p>}

      <div className="lg:flex lg:min-h-0 lg:flex-1 lg:gap-4">
        {wide ? (
          !!questions?.length && (
            <Board
              questions={filtered}
              categories={byId}
              selected={selected ?? null}
              searching={search.trim() !== ''}
              onDelete={setDeleting}
              onSetStatus={(q, to) => void changeStatus(q.id, q.status, to)}
            />
          )
        ) : (
          <ul className="-mx-4 flex flex-col gap-2.5 overflow-x-clip px-4 pb-28">
            {filtered.map((q, i) => {
              const cat = q.category_id ? byId.get(q.category_id) : undefined
              const missing = missingForReady(toInput(q))
              const heldBack = isHeldBack(q)
              return (
                <li key={q.id} className="animate-enter" style={{ animationDelay: `${Math.min(i * 35, 280)}ms` }}>
                  <SwipeRow
                    left={{ icon: 'trash', label: 'Löschen', tone: 'danger', onTrigger: () => setDeleting(q) }}
                    right={
                      q.status === 'ready'
                        ? { icon: 'eyeOff', label: 'Zurückhalten', tone: 'gold', onTrigger: () => void changeStatus(q.id, 'ready', 'draft') }
                        : heldBack
                          ? { icon: 'eye', label: 'Freigeben', tone: 'gold', onTrigger: () => void changeStatus(q.id, 'draft', 'ready') }
                          : { icon: 'pencil', label: 'Unvollständig', tone: 'gold' }
                    }
                  >
                    <Link to={`/frage/${q.id}`} draggable={false} className="card relative flex flex-col gap-2 overflow-hidden px-4 py-3.5">
                      <div className="flex items-start justify-between gap-4">
                        <span className="font-display text-[1.2rem] leading-snug font-extrabold text-cream-50">{q.title || 'Ohne Überschrift'}</span>
                        {q.answer != null && (
                          <span className="shrink-0 pt-0.5 font-display text-[1.05rem] font-extrabold text-gold-200 tabular-nums">{formatAnswer(q)}</span>
                        )}
                      </div>
                      <p className="line-clamp-2 text-sm leading-relaxed text-cream-300">{q.question}</p>
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <CategoryBadge category={cat} />
                        {q.status === 'draft' && <Tag>{heldBack ? 'zurückgehalten' : 'Entwurf'}</Tag>}
                        {q.status === 'ready' && !q.played_at && <Tag tone="gold">spielbereit</Tag>}
                        {q.played_at && <Tag>gespielt</Tag>}
                        <Progress missing={missing} />
                      </div>
                    </Link>
                  </SwipeRow>
                </li>
              )
            })}
          </ul>
        )}

        {/* Wird das Fenster schmal gezogen, liegt der Bereich über der Liste – die Eingaben bleiben erhalten */}
        {selected && (
          <aside
            aria-label="Frage bearbeiten"
            className="animate-enter fixed inset-0 z-30 flex flex-col bg-felt-900 lg:static lg:z-auto lg:w-[28rem] lg:shrink-0 xl:w-[36rem] 2xl:w-[42rem] lg:overflow-hidden lg:rounded-2xl lg:border lg:border-white/10 lg:bg-felt-900/80"
          >
            <Suspense fallback={<p className="p-5 text-cream-400">Lädt …</p>}>
              <QuestionEditor
                key={selected.id}
                panel={{
                  id: selected.id,
                  status: selected.status,
                  onSaved: questionSaved,
                  onDeleted: questionDeleted,
                  onDirty,
                  onClose: closePanel,
                  onNext:
                    nextUnfinished && nextUnfinished.id !== selected.id
                      ? () => navigate(`/bibliothek?frage=${nextUnfinished.id}`, { replace: true })
                      : undefined,
                }}
              />
            </Suspense>
          </aside>
        )}
      </div>

      <Fixed>
        <Link
          to="/erfassen"
          aria-label="Neue Frage"
          className={`group fixed lg:hidden right-[max(1.25rem,calc((100vw-36rem)/2+1rem))] bottom-[max(1.25rem,env(safe-area-inset-bottom))] ${selected ? 'hidden' : 'block'} z-20 size-[4.5rem] rounded-full transition-transform duration-150 active:scale-95`}
        >
          <ChipMark
            symbol="plus"
            className="size-full drop-shadow-[0_12px_18px_rgba(0,0,0,0.75)] transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:rotate-[30deg]"
          />
        </Link>
        {toast && (
          <div
            role="status"
            className="animate-enter fixed right-[calc(max(1.25rem,(100vw-36rem)/2+1rem)+5.25rem)] bottom-[max(1.75rem,calc(env(safe-area-inset-bottom)+0.5rem))] left-[max(1rem,calc((100vw-36rem)/2+1rem))] z-40 flex min-h-14 items-center justify-between gap-2 rounded-2xl border border-white/10 bg-felt-800 lg:right-auto lg:left-8 lg:min-w-72 py-1 pr-1.5 pl-4 text-sm text-cream-100 shadow-[0_12px_30px_-8px_rgb(0_0_0/0.8)]"
          >
            <span>{toast.text}</span>
            {toast.undo && (
              <button type="button" className="min-h-11 shrink-0 rounded-xl px-2.5 font-semibold text-gold-200 hover:bg-white/5" onClick={toast.undo}>
                Rückgängig
              </button>
            )}
          </div>
        )}
      </Fixed>

      <ConfirmDialog
        open={!!deleting}
        danger
        title="Frage löschen?"
        confirmLabel="Löschen"
        onConfirm={() => deleting && void removeQuestion(deleting)}
        onCancel={() => setDeleting(null)}
      >
        {deleting && <>„{deleting.title || 'Ohne Überschrift'}“ wird endgültig gelöscht.</>}
      </ConfirmDialog>

      <ConfirmDialog
        open={blocker.state === 'blocked'}
        danger
        title="Änderungen verwerfen?"
        confirmLabel="Verwerfen"
        cancelLabel="Weiter bearbeiten"
        onConfirm={() => blocker.proceed?.()}
        onCancel={() => blocker.reset?.()}
      >
        Die letzten Änderungen an dieser Frage sind noch nicht gespeichert.
      </ConfirmDialog>
    </Shell>
  )
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm font-medium whitespace-nowrap transition-colors ${
        active ? 'border-gold-400/70 bg-gold-400/15 text-cream-50' : 'border-white/10 text-cream-300 hover:border-white/20 hover:text-cream-100'
      }`}
    >
      {children}
    </button>
  )
}
