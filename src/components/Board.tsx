import { useEffect, useRef, useState, type DragEvent } from 'react'
import { Link } from 'react-router-dom'
import { columnOf, toColumns, type ColumnKey } from '../lib/board'
import { isHeldBack, missingForReady, toInput } from '../lib/data'
import { formatAnswer } from '../lib/format'
import type { Category, Question, QuestionStatus } from '../lib/types'
import { CategoryBadge } from './CategoryBadge'
import { Icon, type IconName } from './Icon'
import { Count, Progress, Tag } from './QuestionBits'

const COLUMNS: { key: ColumnKey; title: string; empty: string }[] = [
  { key: 'work', title: 'In Arbeit', empty: 'Nichts offen' },
  { key: 'held', title: 'Zurückgehalten', empty: 'Vollständige Fragen hierher ziehen, um sie aufzuheben' },
  { key: 'ready', title: 'Spielbereit', empty: 'Noch keine Frage spielbereit' },
  { key: 'played', title: 'Gespielt', empty: 'Noch nichts gespielt' },
]

// Beim Bearbeiten zählt nur, was noch zu tun ist – der Rest macht Platz
const CLOSED_WHILE_EDITING: ColumnKey[] = ['held', 'ready', 'played']

const CLOSED_KEY = 'schaetzpoker:spalten-zu'

function loadClosed(): ColumnKey[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(CLOSED_KEY) ?? '[]')
    return Array.isArray(saved) ? saved : []
  } catch {
    return []
  }
}

interface Props {
  questions: Question[]
  categories: Map<string, Category>
  selectedId: string | null
  onDelete: (q: Question) => void
  onSetStatus: (q: Question, status: QuestionStatus) => void
}

/** Desktop-Ansicht der Bibliothek: eine Spalte je Stand der Frage. */
export function Board({ questions, categories, selectedId, onDelete, onSetStatus }: Props) {
  const columns = toColumns(questions)
  const [dragged, setDragged] = useState<Question | null>(null)
  const [over, setOver] = useState<ColumnKey | null>(null)

  // Eingeklappte Spalten: in der Übersicht gemerkt, beim Bearbeiten jedes Mal wieder der Standard
  const editing = selectedId != null
  const [wasEditing, setWasEditing] = useState(editing)
  const [overviewClosed, setOverviewClosed] = useState(loadClosed)
  const [editingClosed, setEditingClosed] = useState(CLOSED_WHILE_EDITING)
  if (editing !== wasEditing) {
    setWasEditing(editing)
    setEditingClosed(CLOSED_WHILE_EDITING)
  }
  const closedKeys = editing ? editingClosed : overviewClosed

  function toggle(key: ColumnKey) {
    const next = closedKeys.includes(key) ? closedKeys.filter((k) => k !== key) : [...closedKeys, key]
    if (editing) return setEditingClosed(next)
    setOverviewClosed(next)
    try {
      localStorage.setItem(CLOSED_KEY, JSON.stringify(next))
    } catch {
      /* dann eben nicht gemerkt */
    }
  }

  // Nur vollständige, ungespielte Fragen wandern – zwischen „Zurückgehalten“ und „Spielbereit“
  const from = dragged && columnOf(dragged)
  const target: ColumnKey | null = from === 'held' ? 'ready' : from === 'ready' ? 'held' : null

  function endDrag() {
    setDragged(null)
    setOver(null)
  }

  function dropHandlers(key: ColumnKey) {
    if (key !== target) return {}
    return {
      onDragOver: (e: DragEvent) => {
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        setOver(key)
      },
      onDragLeave: (e: DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null)
      },
      onDrop: (e: DragEvent) => {
        e.preventDefault()
        if (dragged) onSetStatus(dragged, key === 'ready' ? 'ready' : 'draft')
        endDrag()
      },
    }
  }

  return (
    // Innenabstand, damit das Scrollen zur Seite die Rahmen der Spalten nicht abschneidet
    <div className="-m-0.5 flex min-h-0 min-w-0 flex-1 gap-3 overflow-x-auto p-0.5">
      {COLUMNS.map((col) => {
        const cards = columns[col.key]
        const closed = closedKeys.includes(col.key)
        // Offene Frage steckt in einer eingeklappten Spalte
        const hidesSelected = closed && cards.some((q) => q.id === selectedId)
        return (
          <section
            key={col.key}
            aria-label={col.title}
            {...dropHandlers(col.key)}
            className={`flex min-h-0 flex-col rounded-2xl ring-1 transition-[background-color,box-shadow] duration-150 ${closed ? 'w-12 shrink-0' : 'min-w-44 flex-1'} ${
              over === col.key
                ? 'bg-gold-400/15 ring-2 ring-gold-400'
                : target === col.key
                  ? 'bg-gold-400/[0.06] ring-gold-400/50'
                  : `bg-felt-950/40 ${hidesSelected ? 'ring-gold-400' : 'ring-white/[0.06]'}`
            }`}
          >
            <h2 className={closed ? 'min-h-0 flex-1' : 'shrink-0'}>
              <button
                type="button"
                aria-expanded={!closed}
                title={closed ? `${col.title} ausklappen` : `${col.title} einklappen`}
                onClick={() => toggle(col.key)}
                className={`flex w-full items-center gap-2 rounded-2xl font-semibold text-cream-100 transition-colors hover:bg-white/5 ${
                  closed ? 'h-full flex-col-reverse justify-end py-4' : 'min-h-11 px-4 py-2.5'
                }`}
              >
                <span className={closed ? 'min-h-0 truncate [writing-mode:vertical-rl]' : 'truncate'}>{col.title}</span>
                <Count n={cards.length} />
                <Icon name={closed ? 'next' : 'back'} className={`size-4 shrink-0 text-cream-400 ${closed ? '' : 'ml-auto'}`} />
              </button>
            </h2>
            {!closed && (
              // Breite Spalten zeigen mehrere Karten nebeneinander
              <ul className="grid min-h-0 flex-1 grid-cols-[repeat(auto-fill,minmax(min(100%,14rem),1fr))] content-start gap-2 overflow-y-auto px-2.5 pb-2.5">
                {cards.length === 0 && <li className="col-span-full px-2 py-4 text-center text-sm text-cream-400">{col.empty}</li>}
                {cards.map((q) => (
                  <BoardCard
                    key={q.id}
                    question={q}
                    category={q.category_id ? categories.get(q.category_id) : undefined}
                    selected={q.id === selectedId}
                    replace={editing}
                    draggable={col.key === 'held' || col.key === 'ready'}
                    dragging={dragged?.id === q.id}
                    onDragStart={() => setDragged(q)}
                    onDragEnd={endDrag}
                    onDelete={() => onDelete(q)}
                    onSetStatus={(s) => onSetStatus(q, s)}
                  />
                ))}
              </ul>
            )}
          </section>
        )
      })}
    </div>
  )
}

function BoardCard({
  question: q,
  category,
  selected,
  replace,
  draggable,
  dragging,
  onDragStart,
  onDragEnd,
  onDelete,
  onSetStatus,
}: {
  question: Question
  category: Category | undefined
  selected: boolean
  /** Beim Durchklicken keinen eigenen „Zurück“-Schritt je Frage anlegen */
  replace: boolean
  draggable: boolean
  dragging: boolean
  onDragStart: () => void
  onDragEnd: () => void
  onDelete: () => void
  onSetStatus: (s: QuestionStatus) => void
}) {
  const ref = useRef<HTMLLIElement>(null)
  const missing = missingForReady(toInput(q))
  const heldBack = isHeldBack(q)

  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  return (
    <li
      ref={ref}
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', q.title)
        onDragStart()
      }}
      onDragEnd={onDragEnd}
      className={`card group relative flex min-w-0 flex-col gap-1.5 px-3.5 py-3 transition-[border-color,opacity] duration-150 ${
        selected ? 'border-gold-400' : 'hover:border-gold-400/45'
      } ${dragging ? 'opacity-40' : ''}`}
    >
      {/* Der Link spannt sich über die ganze Karte, die Knöpfe liegen darüber */}
      <Link
        to={`/bibliothek?frage=${q.id}`}
        replace={replace}
        draggable={false}
        aria-current={selected || undefined}
        className="font-display text-[1.0625rem] leading-snug font-extrabold break-words text-cream-50 hyphens-auto after:absolute after:inset-0 after:rounded-2xl"
      >
        {q.title || 'Ohne Überschrift'}
      </Link>
      <p className="line-clamp-2 text-sm leading-snug text-cream-300">{q.question}</p>
      {q.answer != null && <p className="font-display text-sm font-extrabold text-gold-200 tabular-nums">{formatAnswer(q)}</p>}
      <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-0.5">
        <CategoryBadge category={category} />
        {q.played_at && q.status === 'draft' && <Tag>{heldBack ? 'zurückgehalten' : 'Entwurf'}</Tag>}
        <Progress missing={missing} />
      </div>
      {/* Erscheinen beim Darüberfahren über den Symbolen; ohne Maus (Tablet) stehen sie immer darunter */}
      <div className="absolute right-2 bottom-2 z-10 flex justify-end gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:relative [@media(hover:none)]:right-0 [@media(hover:none)]:bottom-0 [@media(hover:none)]:opacity-100">
        {q.status === 'ready' && <CardButton icon="eyeOff" label="Zurückhalten" onClick={() => onSetStatus('draft')} />}
        {heldBack && <CardButton icon="eye" label="Freigeben" onClick={() => onSetStatus('ready')} />}
        <CardButton icon="trash" label="Löschen" danger onClick={onDelete} />
      </div>
    </li>
  )
}

function CardButton({ icon, label, danger, onClick }: { icon: IconName; label: string; danger?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`grid size-9 place-items-center rounded-lg bg-felt-950 text-cream-200 ring-1 ring-white/10 transition-colors ${
        danger ? 'hover:bg-chip-red hover:text-cream-50' : 'hover:bg-gold-400 hover:text-felt-950'
      }`}
    >
      <Icon name={icon} className="size-[1.1rem]" />
    </button>
  )
}
