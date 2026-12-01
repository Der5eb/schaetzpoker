import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { BlindEditor } from '../components/BlindEditor'
import { ChipInput } from '../components/ChipPanels'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { Icon } from '../components/Icon'
import { PlayerPicker } from '../components/PlayerPicker'
import { QuestionModePicker } from '../components/QuestionModePicker'
import { ActionBar, SectionTitle, Shell } from '../components/Shell'
import { defaultLevels, formatBlinds, validateLevels } from '../game/blinds'
import { loadStartChips, newChips, saveStartChips } from '../game/chips'
import { availableQuestions } from '../game/display'
import { newRoomCode, normalizeRoomCode } from '../game/room'
import type { QuestionMode } from '../game/types'
import { createGame, fetchLastPlayerIds, fetchOpenGame, fetchPlayers, fetchPlayHistory, fetchQuestions, updateGame } from '../lib/data'
import type { BlindLevel, Game, Player, PlayRecord, Question } from '../lib/types'

const MODE_KEY = 'schaetzpoker:fragen-modus'
const CHIPS_KEY = 'schaetzpoker:chips-an'

function loadMode(): QuestionMode {
  try {
    return localStorage.getItem(MODE_KEY) === 'random' ? 'random' : 'pick'
  } catch {
    return 'pick'
  }
}

function tvUrl(): string {
  return `${location.origin}${location.pathname}#/tv`
}

export function GameSetup() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [openGame, setOpenGame] = useState<Game | null>(null)
  const [questions, setQuestions] = useState<Question[] | null>(null)
  const [history, setHistory] = useState<PlayRecord[]>([])
  // null = Spieler noch nicht geladen, 'missing' = Datenbank-Update 002 fehlt
  const [players, setPlayers] = useState<Player[] | null | 'missing'>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [roomCode, setRoomCode] = useState(() => normalizeRoomCode(params.get('raum') ?? ''))
  const [name, setName] = useState(() => `Spielabend ${new Date().toLocaleDateString('de-DE')}`)
  const [levels, setLevels] = useState<BlindLevel[]>(() => defaultLevels(10, 20, 6))
  const [perLevel, setPerLevel] = useState(3)
  const [mode, setMode] = useState<QuestionMode>(loadMode)
  const [trackChips, setTrackChips] = useState(() => {
    try {
      return localStorage.getItem(CHIPS_KEY) === '1'
    } catch {
      return false
    }
  })
  const [startChips, setStartChips] = useState(() => loadStartChips() ?? 1000)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<null | 'new' | 'finish'>(null)

  useEffect(() => {
    fetchOpenGame().then(setOpenGame).catch(() => {})
    fetchQuestions().then(setQuestions).catch(() => {})
    fetchPlayHistory().then(setHistory).catch(() => {})
    Promise.all([fetchPlayers(), fetchLastPlayerIds().catch(() => [] as string[])])
      .then(([ps, last]) => {
        setPlayers(ps)
        // Vorauswahl: wer beim letzten Abend dabei war
        setSelected(last.filter((id) => ps.some((p) => p.id === id)))
      })
      .catch(() => setPlayers('missing'))
  }, [])

  const playerIds = useMemo(() => (Array.isArray(players) ? selected : []), [players, selected])
  const stats = useMemo(() => {
    if (!questions) return null
    const av = availableQuestions(questions, { playerIds, history })
    return { questions: av.length, categories: new Set(av.map((q) => q.category_id).filter(Boolean)).size }
  }, [questions, history, playerIds])

  async function resume(game: Game) {
    // Neuer TV-Code aus dem QR-Code? Dann den laufenden Abend dorthin verbinden.
    if (roomCode.length === 6 && roomCode !== game.room_code) {
      await updateGame(game.id, { room_code: roomCode })
    }
    navigate(`/leitung/${game.id}`)
  }

  async function finish(game: Game) {
    await updateGame(game.id, { finished_at: new Date().toISOString(), state: { ...game.state, phase: 'ended' } })
    setOpenGame(null)
  }

  const chipsOn = trackChips && playerIds.length >= 2 && startChips > 0
  const blindProblem = validateLevels(levels, perLevel)

  async function start() {
    setBusy(true)
    setError(null)
    try {
      if (openGame) await updateGame(openGame.id, { finished_at: new Date().toISOString() })
      const game = await createGame({
        room_code: roomCode.length === 6 ? roomCode : newRoomCode(),
        name: name.trim() || 'Spielabend',
        blind_levels: levels,
        questions_per_level: perLevel,
        player_ids: playerIds,
        questionMode: mode,
        chips: chipsOn ? newChips(playerIds, startChips) : null,
      })
      if (chipsOn) saveStartChips(startChips)
      try {
        localStorage.setItem(CHIPS_KEY, trackChips ? '1' : '0')
      } catch {
        /* egal */
      }
      try {
        localStorage.setItem(MODE_KEY, mode)
      } catch {
        /* egal */
      }
      navigate(`/leitung/${game.id}`)
    } catch (e) {
      console.error(e)
      setError('Spielabend konnte nicht angelegt werden.')
      setBusy(false)
    }
  }

  return (
    <Shell title="Spielabend" back="/">
      {openGame && (
        <div className="animate-focus-in mb-8 rounded-2xl border border-gold-400/40 bg-[linear-gradient(135deg,rgb(209_164_70/0.16),rgb(209_164_70/0.03))] p-4 shadow-[var(--shadow-lift)]">
          <div className="flex items-center gap-3">
            <span className="relative flex size-2.5">
              <span className="animate-pulse-dot absolute inset-0 rounded-full bg-ok" />
              <span className="relative size-2.5 rounded-full bg-ok" />
            </span>
            <span className="text-sm font-medium text-gold-200">Läuft gerade</span>
          </div>
          <p className="mt-1.5 font-display text-2xl font-extrabold text-cream-50">{openGame.name}</p>
          <p className="text-sm text-cream-400">
            {openGame.state.completed ?? 0} {(openGame.state.completed ?? 0) === 1 ? 'Frage' : 'Fragen'} gespielt
          </p>
          <button type="button" className="btn btn-ghost mt-4 min-h-11 py-2 text-sm" onClick={() => setConfirm('finish')}>
            <Icon name="flag" className="size-4" /> Abend beenden
          </button>
        </div>
      )}

      <div className={`flex flex-col gap-10 ${openGame ? "pb-48" : "pb-32"}`}>
        <section className="flex flex-col gap-3">
          <SectionTitle>TV verbinden</SectionTitle>
          <p className="text-sm leading-relaxed text-cream-300">
            Am Fernseher <span className="font-medium text-cream-100">{tvUrl().replace(/^https?:\/\//, '')}</span> öffnen und den QR-Code scannen – oder den Code
            hier eintippen. Geht auch später.
          </p>
          <div className="relative">
            <Icon name="tv" weight="duotone" className="pointer-events-none absolute top-1/2 left-4 size-6 -translate-y-1/2 text-gold-300" />
            <input
              className="field py-3.5 pl-14 font-display text-2xl font-extrabold tracking-[0.35em] text-gold-200 uppercase placeholder:font-sans placeholder:text-base placeholder:font-normal placeholder:tracking-normal"
              aria-label="TV-Code"
              placeholder="TV-Code"
              autoCapitalize="characters"
              autoComplete="off"
              value={roomCode}
              onChange={(e) => setRoomCode(normalizeRoomCode(e.target.value))}
            />
            {roomCode.length === 6 && (
              <Icon name="check" weight="bold" className="animate-enter absolute top-1/2 right-4 size-5 -translate-y-1/2 text-ok" />
            )}
          </div>
        </section>

        <section className="flex flex-col gap-3">
          <SectionTitle hint={playerIds.length > 0 ? `${playerIds.length} am Tisch` : undefined}>Wer spielt mit?</SectionTitle>
          {players === 'missing' ? (
            <p className="text-sm leading-relaxed text-cream-400">
              Für Spieler fehlt noch ein Datenbank-Update: <span className="text-cream-200">supabase/updates/002-players.sql</span> einmal im
              Supabase SQL Editor ausführen.
            </p>
          ) : (
            players && (
              <>
                <p className="text-sm leading-relaxed text-cream-300">
                  Die App merkt sich, wer welche Frage schon kennt, und bietet nur Fragen an, die für alle am Tisch neu sind.
                </p>
                <PlayerPicker players={players} selected={selected} onChange={setSelected} onPlayersChange={setPlayers} />
              </>
            )
          )}
          {stats && (
            <p
              className={`flex items-start gap-2.5 rounded-2xl px-4 py-3 text-sm ${
                stats.questions < 10 ? 'bg-gold-400/10 text-gold-200' : 'bg-felt-950/40 text-cream-300'
              }`}
            >
              <Icon name="cards" weight="duotone" className="mt-px size-5 shrink-0" />
              <span>
                {stats.questions} {stats.questions === 1 ? 'Frage' : 'Fragen'} in {stats.categories}{' '}
                {stats.categories === 1 ? 'Kategorie' : 'Kategorien'}{' '}
                {playerIds.length > 0
                  ? `${stats.questions === 1 ? 'ist' : 'sind'} neu für ${playerIds.length === 1 ? 'diesen Spieler' : `alle ${playerIds.length}`}`
                  : 'noch nie gespielt'}.
                {stats.questions < 10 && ' Für einen Abend werden etwa 10 gebraucht.'}
              </span>
            </p>
          )}
        </section>

        <section className="flex flex-col gap-3">
          <SectionTitle>Fragen</SectionTitle>
          <QuestionModePicker value={mode} onChange={setMode} />
        </section>

        <section className="flex flex-col gap-3">
          <SectionTitle>Chips</SectionTitle>
          <label className="card flex min-h-14 cursor-pointer items-center gap-3 px-4 py-3">
            <input
              type="checkbox"
              className="size-5 accent-[var(--color-gold-300)]"
              checked={trackChips}
              onChange={(e) => setTrackChips(e.target.checked)}
            />
            <span className="flex flex-1 flex-col">
              <span className="font-medium text-cream-50">Chip-Stände mitführen</span>
              <span className="text-sm text-cream-300">Pro Setzrunde nur Einsatz und Aussteiger antippen – der TV zeigt, wer wie viel hat.</span>
            </span>
          </label>
          {trackChips && (
            <>
              <label className="flex items-center justify-between gap-3">
                <span className="label">Startchips pro Spieler</span>
                <ChipInput value={startChips} onChange={setStartChips} label="Startchips pro Spieler" className="w-32 py-2 text-xl" />
              </label>
              <p className="text-xs text-cream-400">
                = {Math.floor(startChips / Math.max(1, levels[0]?.big ?? 1))} Big Blinds.{' '}
                {playerIds.length < 2 ? 'Dafür oben mindestens zwei Spieler auswählen.' : 'Die Sitzreihenfolge legst du gleich vor dem Start fest.'}
              </p>
            </>
          )}
        </section>

        {/* Selten geändert: zusammengefasst, bei Bedarf aufklappen */}
        <details className="card group overflow-hidden" open={!!blindProblem}>
          <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3.5 [&::-webkit-details-marker]:hidden">
            <Icon name="stack" weight="duotone" className="size-5 shrink-0 text-gold-300" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium text-cream-50">Name & Blinds</span>
              <span className="truncate text-sm text-cream-300">{name.trim() || 'Spielabend'}</span>
              <span className="truncate text-sm text-cream-300">
                Blinds {levels[0] ? formatBlinds(levels[0]) : '–'}, steigen alle {perLevel} {perLevel === 1 ? 'Frage' : 'Fragen'}
              </span>
            </span>
            <span className="shrink-0 text-sm font-semibold text-gold-200 group-open:hidden">Ändern</span>
            <Icon name="down" className="hidden size-4 shrink-0 text-cream-400 group-open:block group-open:rotate-180" />
          </summary>
          <div className="flex flex-col gap-5 border-t border-white/[0.06] px-4 pt-4 pb-5">
            <label className="flex flex-col gap-2">
              <span className="label">Name des Abends</span>
              <input className="field" value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <BlindEditor
              levels={levels}
              perLevel={perLevel}
              onChange={(l, p) => {
                setLevels(l)
                setPerLevel(p)
              }}
            />
            {blindProblem && (
              <p role="alert" className="text-sm text-danger">
                {blindProblem}
              </p>
            )}
          </div>
        </details>

      </div>

      <ActionBar>
        {error && <p className="text-sm text-danger">{error}</p>}
        {openGame ? (
          <>
            <button type="button" className="btn btn-primary w-full py-3.5 text-base" onClick={() => resume(openGame)}>
              „{openGame.name}“ fortsetzen <Icon name="arrow" weight="bold" className="size-5" />
            </button>
            <button type="button" className="btn btn-ghost min-h-11 w-full text-sm" disabled={busy} onClick={() => setConfirm('new')}>
              Stattdessen neuen Abend starten
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn btn-primary w-full py-3.5 text-base"
            disabled={busy || !!blindProblem}
            onClick={start}
          >
            <Icon name="chip" weight="duotone" className="size-5" /> Spielabend starten
          </button>
        )}
      </ActionBar>

      <ConfirmDialog
        open={confirm === 'new'}
        danger
        title="Laufenden Abend ersetzen?"
        confirmLabel="Beenden und neu starten"
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          setConfirm(null)
          start()
        }}
      >
        „{openGame?.name}“ läuft noch ({openGame?.state.completed ?? 0} Fragen gespielt). Ein neuer Abend beendet ihn.
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === 'finish'}
        danger
        title="Spielabend beenden?"
        confirmLabel="Abend beenden"
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          setConfirm(null)
          if (openGame) finish(openGame)
        }}
      >
        „{openGame?.name}“ wird beendet. Gespielte Fragen bleiben als gespielt markiert.
      </ConfirmDialog>
    </Shell>
  )
}
