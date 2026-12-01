import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { ChipMark } from '../components/ChipMark'
import { ChipStack } from '../components/ChipStack'
import { Icon, type IconName } from '../components/Icon'
import { MediaGallery } from '../components/MediaGallery'
import { Qr } from '../components/Qr'
import { formatBlinds } from '../game/blinds'
import { mediaKey } from '../game/display'
import { newRoomCode, useTvRoom } from '../game/room'
import { formatChips } from '../game/chips'
import type { DisplayChips, DisplayState, VideoCommand } from '../game/types'
import { activateVideos, controlVideo, onSoundState, type VideoRegistry } from '../game/video'
import { useWakeLock } from '../lib/wakeLock'

const STEPS: { label: string; icon: IconName }[] = [
  { label: 'Frage', icon: 'cards' },
  { label: 'Hinweis 1', icon: 'club' },
  { label: 'Hinweis 2', icon: 'diamond' },
  { label: 'Lösung', icon: 'spade' },
]

/** Präsentations-Bildschirm für Laptop/TV. Braucht kein Login. */
export function Tv() {
  // Der Code bleibt, solange dieser Tab offen ist: Neu laden verbindet wieder mit demselben Abend.
  // Ein neuer Tab – oder „Neuer Code“ – beginnt eine neue Kopplung.
  const [code, setCode] = useState(loadTvCode)
  const [display, setDisplay] = useState<DisplayState | null>(null)
  const renewCode = () => {
    setDisplay(null)
    setCode(storeTvCode(newRoomCode()))
  }

  // Auf Tablets lädt ein Wisch nach unten die Seite neu – auf dem TV-Bildschirm unterbinden.
  // Die Schrift-Mindestgrößen (in rem) sind für einen Fernseher quer durch den Raum gedacht:
  // Auf kleinen Bildschirmen schrumpft die Basisgröße mit, ab ca. 1280 px Breite bleibt alles wie gehabt.
  useEffect(() => {
    const html = document.documentElement
    const before = { overscroll: html.style.overscrollBehavior, fontSize: html.style.fontSize }
    html.style.overscrollBehavior = 'none'
    document.body.style.overscrollBehavior = 'none'
    html.style.fontSize = 'clamp(11px, calc(9px + 0.55vw), 16px)'
    return () => {
      html.style.overscrollBehavior = before.overscroll
      html.style.fontSize = before.fontSize
      document.body.style.overscrollBehavior = ''
    }
  }, [])
  const [videos] = useState<VideoRegistry>(() => new Map())

  const onVideo = useCallback(
    (c: VideoCommand) => {
      const iframe = videos.get(c.key)
      if (iframe) controlVideo(iframe, c.cmd)
    },
    [videos],
  )

  const { connected } = useTvRoom(code, setDisplay, onVideo)

  // Tablet/Laptop als TV: Bildschirm soll während des Spiels nicht ausgehen
  useWakeLock()

  // Browser spielen Videos mit Ton erst, wenn jemand einmal auf die Seite geklickt hat.
  // Bis dahin bittet der TV darum, sobald ein Video kommt; blockierte Videos laufen stumm
  // (oder starten nach dem Klick).
  const [soundBlocked, setSoundBlocked] = useState(false)
  const [activated, setActivated] = useState(() => navigator.userActivation?.hasBeenActive ?? false)
  useEffect(
    () =>
      onSoundState(({ blocked, works }) => {
        setSoundBlocked(blocked)
        // Lief schon ein Video mit Ton, braucht es keinen Hinweis mehr (auch nicht bei der nächsten Frage)
        if (works) setActivated(true)
      }),
    [],
  )
  useEffect(() => {
    const activate = () => {
      setActivated(true)
      activateVideos()
    }
    window.addEventListener('pointerdown', activate)
    window.addEventListener('keydown', activate)
    return () => {
      window.removeEventListener('pointerdown', activate)
      window.removeEventListener('keydown', activate)
    }
  }, [])
  const hasVideo =
    display?.phase === 'round' &&
    [display.question, ...display.hints, display.answer?.explanation].some((b) => b?.media.some((m) => m.type === 'youtube'))
  const soundHint = soundBlocked
    ? 'Video braucht einen Klick: einmal auf den Bildschirm klicken oder eine Taste drücken'
    : hasVideo && !activated
      ? 'Damit das Video mit Ton läuft: einmal auf den Bildschirm klicken oder eine Taste drücken'
      : null
  const focus = display?.phase === 'round' ? display.focus : null

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'f' || e.key === 'F') toggleFullscreen()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const pairUrl = `${location.origin}${location.pathname}#/spiel?raum=${code}`
  // Bei jedem Phasen- oder Fragenwechsel wird die Bühne neu "scharfgestellt"
  const sceneKey = display ? `${display.phase}-${display.question?.text ?? ''}-${display.questionNumber}` : 'waiting'
  useMediaZoom(focus, sceneKey)
  const focusCaption = display && focus ? findMedia(display, focus)?.caption : undefined

  return (
    <div
      className="relative flex h-dvh w-full cursor-default flex-col overflow-hidden text-cream-100 select-none"
      onDoubleClick={toggleFullscreen}
    >
      <TableBackdrop />

      {display && display.phase !== 'ended' && display.phase !== 'lobby' && <TopBar d={display} />}

      <main
        key={sceneKey}
        className={`animate-focus-in relative flex min-h-0 flex-1 flex-col px-[5vw] pt-[2vh] ${display?.chips ? 'pb-[2vh]' : 'pb-[6vh]'}`}
      >
        {!display && <Waiting code={code} pairUrl={pairUrl} />}
        {display?.phase === 'lobby' && <Lobby d={display} />}
        {display?.phase === 'category' && <CategoryPick d={display} />}
        {display?.phase === 'round' && <Round d={display} videos={videos} />}
        {display?.phase === 'showdown' && <Showdown d={display} />}
        {display?.phase === 'blinds' && <BlindsUp d={display} />}
        {display?.phase === 'ended' && <Ended d={display} />}
      </main>

      {display?.chips && <ChipBar c={display.chips} phase={display.phase} />}

      {/* Abdunklung hinter einem vergrößerten Bild oder Video */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 z-40 bg-felt-950/85 transition-opacity duration-500 ${
          focus ? 'opacity-100' : 'opacity-0'
        }`}
      />
      {focusCaption && (
        <p
          key={focus}
          className="animate-enter fixed inset-x-0 bottom-[3.5vh] z-50 text-center text-[clamp(1rem,1.6vw,2.2rem)] text-cream-100 [animation-delay:400ms]"
        >
          {focusCaption}
        </p>
      )}

      {soundHint && (
        <div
          role="status"
          className="animate-enter fixed inset-x-0 top-[3vh] z-[60] mx-auto flex w-fit items-center gap-[0.7em] rounded-full bg-gold-300 px-[1.4em] py-[0.6em] text-[clamp(1rem,1.5vw,2rem)] font-semibold text-felt-950 shadow-2xl shadow-black/50"
        >
          <Icon name="youtube" weight="fill" className="size-[1.3em]" />
          {soundHint}
        </div>
      )}

      <footer className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between px-[2vw] pb-[1.4vh] text-[clamp(0.7rem,0.85vw,1rem)] text-cream-400/80">
        <span className="flex items-center gap-2">
          <span className={`size-[0.55em] rounded-full ${connected ? 'bg-ok' : 'animate-pulse-dot bg-danger'}`} />
          {display ? `TV-Code ${code}` : connected ? 'bereit' : 'verbindet …'}
        </span>
        <span className="flex items-center gap-[0.5vw]">
          <NewCodeButton confirmFirst={!!display} onConfirm={renewCode} />
          <button
            type="button"
            onClick={toggleFullscreen}
            className="pointer-events-auto flex items-center gap-1.5 rounded-lg px-2 py-1 transition-colors hover:bg-white/5 hover:text-cream-100"
          >
            <Icon name="fullscreen" className="size-[1.2em]" /> Vollbild (F)
          </button>
        </span>
      </footer>
    </div>
  )
}

const TV_CODE_KEY = 'schaetzpoker:tv-code'

/** TV-Code dieses Tabs (überlebt Neuladen, nicht aber das Schließen des Tabs) */
function loadTvCode(): string {
  try {
    const saved = sessionStorage.getItem(TV_CODE_KEY)
    if (saved && /^[A-Z0-9]{6}$/.test(saved)) return saved
  } catch {
    /* ohne Speicher: jedes Mal ein neuer Code */
  }
  return storeTvCode(newRoomCode())
}

function storeTvCode(code: string): string {
  try {
    sessionStorage.setItem(TV_CODE_KEY, code)
  } catch {
    /* egal */
  }
  return code
}

/**
 * „Neuer Code“: trennt die Spielleitung und zeigt einen frischen QR-Code.
 * Läuft schon ein Abend, muss ein zweites Mal getippt werden (verhindert Versehen).
 */
function NewCodeButton({ confirmFirst, onConfirm }: { confirmFirst: boolean; onConfirm: () => void }) {
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    if (!asking) return
    const t = window.setTimeout(() => setAsking(false), 4000)
    return () => window.clearTimeout(t)
  }, [asking])
  return (
    <button
      type="button"
      onDoubleClick={(e) => e.stopPropagation()}
      onClick={() => {
        if (confirmFirst && !asking) return setAsking(true)
        setAsking(false)
        onConfirm()
      }}
      className={`pointer-events-auto flex items-center gap-1.5 rounded-lg px-2 py-1 transition-colors hover:bg-white/5 hover:text-cream-100 ${
        asking ? 'bg-gold-300 text-felt-950 hover:bg-gold-200 hover:text-felt-950' : ''
      }`}
    >
      <Icon name="restart" className="size-[1.2em]" /> {asking ? 'Spielleitung trennen? Nochmal tippen' : 'Neuer Code'}
    </button>
  )
}

/** Wartet, bis die Einblend-Animationen der Szene fertig sind (Endlos-Animationen zählen nicht). */
function afterSceneAnimations(el: Element): Promise<void> {
  const scene = el.closest('main') ?? document.body
  const running = scene
    .getAnimations({ subtree: true })
    .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
    .map((a) => a.finished.catch(() => undefined))
  return Promise.all(running).then(() => undefined)
}

/** Effektiver CSS-zoom (Produkt aller Vorfahren) – für Verschiebungen in Bildschirm-Pixeln */
function effectiveZoom(el: Element): number {
  let z = 1
  for (let n: Element | null = el; n; n = n.parentElement) z *= parseFloat(getComputedStyle(n).zoom) || 1
  return z
}

/**
 * Passt Inhalt in den verfügbaren Platz: Ist `content` höher als `container`,
 * wird er per CSS-zoom stufenlos verkleinert (min. 45 %). Reagiert auf Größenänderungen
 * und nachladende Bilder.
 */
function useFitZoom(container: RefObject<HTMLElement | null>, content: RefObject<HTMLElement | null>, key: string) {
  useLayoutEffect(() => {
    const box = container.current
    const inner = content.current
    if (!box || !inner) return
    const fit = () => {
      inner.style.zoom = '1'
      const avail = box.getBoundingClientRect().height
      let z = 1
      for (let i = 0; i < 4; i++) {
        const h = inner.getBoundingClientRect().height
        if (h <= avail + 1) break
        z = Math.max(0.45, z * (avail / h) * 0.98)
        inner.style.zoom = String(z)
      }
    }
    fit()
    // Neu messen, wenn sich Platz ODER Inhalt ändern (z. B. Schrift-Animation, nachladende Bilder).
    // Jede Messung endet beim selben Zoom – der Observer meldet sich danach nicht erneut.
    const ro = new ResizeObserver(fit)
    ro.observe(box)
    ro.observe(inner)
    inner.addEventListener('load', fit, true)
    inner.addEventListener('transitionend', fit, true)
    return () => {
      ro.disconnect()
      inner.removeEventListener('load', fit, true)
      inner.removeEventListener('transitionend', fit, true)
    }
  }, [container, content, key])
}

/** Medium zu einem Schlüssel aus der aktuellen Anzeige */
function findMedia(d: DisplayState, key: string) {
  const [part, index] = key.split('-')
  const i = Number(index)
  if (part === 'q') return d.question?.media[i]
  if (part === 'h1') return d.hints[0]?.media[i]
  if (part === 'h2') return d.hints[1]?.media[i]
  if (part === 'a') return d.answer?.explanation.media[i]
  return undefined
}

/**
 * Vergrößert das Medium mit dem Schlüssel `focus` an Ort und Stelle:
 * Das Original-Element (Bild oder laufendes Video) fliegt in die Bildmitte,
 * statt dass eine Kopie geöffnet wird – Videos laufen so ohne Neuladen weiter.
 */
function useMediaZoom(focus: string | null, sceneKey: string) {
  useEffect(() => {
    if (!focus) return
    const figure = document.querySelector<HTMLElement>(`[data-media-key="${CSS.escape(focus)}"]`)
    const media = figure?.firstElementChild as HTMLElement | null
    if (!figure || !media) return
    let cancelled = false
    let undo: (() => void) | undefined

    // Erst zoomen, wenn die Szene fertig eingeblendet ist (sonst stimmen Position und Ebenen nicht)
    // und das Bild geladen ist – bei langsamem Netz hätte es sonst noch keine echte Größe
    Promise.all([afterSceneAnimations(figure), imageReady(media)]).then(() => {
      if (!cancelled) undo = zoom(figure, media)
    })

    return () => {
      cancelled = true
      undo?.()
    }
  }, [focus, sceneKey])
}

/** Wartet, bis ein Bild fertig geladen (oder gescheitert) ist; Videos sofort. */
function imageReady(el: HTMLElement): Promise<void> {
  if (!(el instanceof HTMLImageElement) || el.complete) return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => {
      el.removeEventListener('load', done)
      el.removeEventListener('error', done)
      resolve()
    }
    el.addEventListener('load', done)
    el.addEventListener('error', done)
  })
}

/** Laufende Rück-Animationen je Medium – ein erneutes Vergrößern bricht sie ab. */
const pendingReset = new WeakMap<HTMLElement, () => void>()

/** Fliegt das Medium in die Bildmitte; gibt die Rückgängig-Funktion zurück. */
function zoom(figure: HTMLElement, media: HTMLElement): (() => void) | undefined {
  // Endet gerade noch das vorige Verkleinern, sofort fertig machen
  pendingReset.get(media)?.()

  const r = media.getBoundingClientRect()
  // Ohne echtes Bild (fehlt oder lädt nicht) nicht zoomen – der Platzhalter würde riesig skaliert
  if (r.width < 8 || r.height < 8 || (media instanceof HTMLImageElement && media.naturalWidth === 0)) return undefined

  const layer = figure.closest<HTMLElement>('[data-zoom-layer]')
  // Karte geradestellen: ohne eigene Drehung bildet sie keine eigene Ebene,
  // so liegt nur das Medium über der Abdunklung – nicht die ganze Karte
  if (layer) {
    layer.style.transition = 'none'
    layer.style.transform = 'none'
  }
  figure.style.position = 'relative'
  figure.style.zIndex = '50'

  const z = effectiveZoom(media) // eingepasste Szenen sind per zoom verkleinert
  // Höchstens 6-fach: sehr große Ebenen bringen Tablets und schwache Geräte ins Stocken
  const scale = Math.min(6, (window.innerWidth * 0.86) / r.width, (window.innerHeight * 0.78) / r.height)
  const dx = (window.innerWidth / 2 - (r.left + r.width / 2)) / z
  const dy = (window.innerHeight / 2 - (r.top + r.height / 2) - window.innerHeight * 0.02) / z

  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  // Nur die Verschiebung animieren – ein mitanimierter Schatten müsste in jedem Bild neu gezeichnet werden
  media.style.transition = reduce ? 'none' : 'transform 0.75s var(--ease-out-expo)'
  media.style.transformOrigin = 'center'
  media.style.transform = `translate(${dx}px, ${dy}px) scale(${scale})`
  media.style.boxShadow = '0 3vh 8vh -2vh rgb(0 0 0 / 0.8)'

  return () => {
    media.style.transition = reduce ? 'none' : 'transform 0.45s var(--ease-out-quart)'
    media.style.transform = ''
    media.style.boxShadow = ''
    const finish = () => {
      window.clearTimeout(timer)
      pendingReset.delete(media)
      figure.style.zIndex = ''
      figure.style.position = ''
      if (layer) {
        layer.style.transition = 'transform 0.4s var(--ease-out-quart)'
        layer.style.transform = ''
      }
    }
    const timer = window.setTimeout(finish, reduce ? 0 : 450)
    pendingReset.set(media, finish)
  }
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
  else document.documentElement.requestFullscreen().catch(() => {})
}

// ---------------------------------------------------------------------------
// Tisch

/** Lichtkegel, Setzlinie und dunkle Tischkante. */
function TableBackdrop() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0">
      <div className="absolute inset-0 bg-[radial-gradient(60%_55%_at_50%_42%,rgb(255_226_160/0.10),transparent_70%)]" />
      <svg className="absolute inset-0 size-full" viewBox="0 0 1600 900" preserveAspectRatio="none">
        <ellipse cx="800" cy="470" rx="700" ry="360" fill="none" stroke="#d1a446" strokeOpacity="0.16" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        <ellipse
          cx="800"
          cy="470"
          rx="672"
          ry="334"
          fill="none"
          stroke="#d1a446"
          strokeOpacity="0.09"
          strokeWidth="1"
          strokeDasharray="2 10"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div className="absolute inset-0 shadow-[inset_0_0_14vw_3vw_rgb(2_8_5/0.75)]" />
    </div>
  )
}

function TopBar({ d }: { d: DisplayState }) {
  // In der Blind-Szene zuerst die alten Blinds, nach der Enthüllung die neuen
  const [revealed, setRevealed] = useState(d.phase !== 'blinds')
  useEffect(() => {
    if (d.phase !== 'blinds') return setRevealed(true)
    setRevealed(false)
    const t = window.setTimeout(() => setRevealed(true), 1900)
    return () => window.clearTimeout(t)
  }, [d.phase])
  const increaseText =
    d.untilIncrease === 1 ? 'letzte Frage vor der Erhöhung' : `Erhöhung nach Frage ${d.questionNumber + d.untilIncrease - 1}`
  return (
    <header className="relative flex items-start justify-between gap-[2vw] px-[5vw] pt-[3.5vh] text-[clamp(1rem,1.5vw,2rem)]">
      <div className="text-cream-300">
        {d.phase === 'round' || d.phase === 'category' || d.phase === 'showdown' ? (
          <span className="flex items-baseline gap-[0.4em]">
            Frage <span className="font-display text-[1.6em] leading-none font-extrabold text-cream-50 tabular-nums">{d.questionNumber}</span>
          </span>
        ) : d.phase === 'lobby' ? null : (
          <span className="font-display text-[1.2em] font-extrabold text-cream-100">{d.gameName}</span>
        )}
      </div>
      <div className="flex flex-col items-end gap-[0.3vh]">
        <span className="flex items-center gap-[0.5em]">
          <ChipMark className="size-[1.7em] drop-shadow-[0_0.3vh_0.6vh_rgba(0,0,0,0.6)]" />
          <span className="font-display text-[1.5em] leading-none font-extrabold text-cream-50 tabular-nums">
            {/* In der Blind-Szene erst die alten Blinds zeigen – die neuen enthüllt die Szene selbst */}
            {formatBlinds(!revealed && d.previousBlinds ? d.previousBlinds : d.blinds)}
          </span>
        </span>
        {d.phase !== 'blinds' && <span className="text-[0.85em] font-medium text-cream-200">{increaseText}</span>}
      </div>
    </header>
  )
}

// ---------------------------------------------------------------------------
// Szenen

/** Zentrierte Szene; passt sich bei Platzmangel (z. B. Handy hochkant) per Verkleinerung ein. */
function Center({ children, className = '' }: { children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  useFitZoom(box, content, '')
  return (
    <div ref={box} className="flex min-h-0 flex-1 flex-col justify-center">
      <div ref={content} className={`flex flex-col items-center text-center ${className}`}>
        {children}
      </div>
    </div>
  )
}

function Wordmark({ className = '' }: { className?: string }) {
  return (
    <h1 className={`wordmark leading-none ${className}`}>
      Schätz<em>poker</em>
    </h1>
  )
}

function Waiting({ code, pairUrl }: { code: string; pairUrl: string }) {
  return (
    <Center className="gap-[5vh]">
      <div className="flex items-center gap-[1.5vw] max-sm:gap-[2.5vw]">
        <ChipMark className="size-[12vh] drop-shadow-[0_1vh_2vh_rgba(0,0,0,0.6)] max-sm:size-[8vh]" />
        <Wordmark className="text-[clamp(3rem,7.5vw,9rem)]" />
      </div>
      <div className="flex items-center gap-[4vw] max-sm:flex-col max-sm:gap-[3.5vh]">
        <div
          className="playing-card animate-deal p-[2.2vh]"
          style={{ '--deal-x': '-20vw', '--deal-r': '-14deg', '--rest-r': '-3deg', animationDelay: '250ms' } as CSSProperties}
        >
          <Qr value={pairUrl} className="size-[min(30vh,60vw)] overflow-hidden rounded-[0.6vw] [&>svg]:size-full" />
        </div>
        <div className="flex flex-col items-start gap-[2vh] text-left max-sm:items-center max-sm:text-center">
          <p className="max-w-[26vw] max-sm:max-w-[80vw] text-[clamp(1rem,1.5vw,2rem)] leading-snug text-cream-100">
            Spielleitung: QR-Code mit dem Handy scannen oder diesen Code eingeben
          </p>
          <p className="font-display text-[clamp(2.5rem,5.5vw,7rem)] leading-none font-extrabold tracking-[0.18em] text-gold-200">{code}</p>
        </div>
      </div>
    </Center>
  )
}

const RULES: { icon: IconName; title: string; text: string; red?: boolean }[] = [
  { icon: 'club', title: 'Geheim schätzen', text: 'Jeder schreibt seine Zahl verdeckt auf.' },
  { icon: 'diamond', title: 'Setzen wie beim Poker', text: 'Nach der Frage, nach jedem Hinweis und nach der Lösung.', red: true },
  { icon: 'spade', title: 'Am nächsten dran gewinnt', text: 'Wer noch im Spiel ist, deckt beim Showdown auf.' },
]

function Lobby({ d }: { d: DisplayState }) {
  return (
    <Center className="gap-[5vh]">
      <div className="flex flex-col items-center gap-[1.5vh]">
        <h1 className="max-w-[80vw] font-display text-[clamp(2.6rem,5.8vw,7.5rem)] leading-[1.02] font-extrabold text-cream-50">{d.gameName}</h1>
        <p className="flex items-center gap-[0.8vw] text-[clamp(1.1rem,2vw,2.6rem)] text-cream-200">
          <ChipMark className="size-[1.3em]" />
          Start-Blinds <span className="font-display font-extrabold text-gold-200 tabular-nums">{formatBlinds(d.blinds)}</span>
        </p>
      </div>
      <ol className="flex items-stretch justify-center gap-[2vw] max-sm:flex-col max-sm:items-center max-sm:gap-[1.6vh]" aria-label="So wird gespielt">
        {RULES.map((r, i) => (
          <li
            key={r.title}
            className="playing-card animate-deal flex w-[min(24vw,30rem)] flex-col gap-[1.2vh] px-[1.8vw] py-[2.6vh] text-left max-sm:w-[84vw] max-sm:px-[5vw] max-sm:py-[1.8vh]"
            style={
              {
                '--deal-x': `${(1 - i) * 20}vw`,
                '--deal-r': `${-14 + i * 8}deg`,
                '--rest-r': `${(i - 1) * 1.5}deg`,
                animationDelay: `${300 + i * 160}ms`,
              } as CSSProperties
            }
          >
            <span className="flex items-center gap-[0.6vw]">
              <Icon name={r.icon} weight="fill" className={`size-[clamp(1.2rem,2vw,2.6rem)] ${r.red ? 'text-chip-red' : 'text-ink'}`} />
              <span className="font-display text-[clamp(1rem,1.5vw,2rem)] font-black text-ink-soft tabular-nums">{i + 1}</span>
            </span>
            <span className="font-display text-[clamp(1.2rem,1.9vw,2.5rem)] leading-tight font-extrabold text-ink">{r.title}</span>
            <span className="text-[clamp(0.95rem,1.25vw,1.65rem)] leading-snug text-ink-soft">{r.text}</span>
          </li>
        ))}
      </ol>
    </Center>
  )
}

function CategoryPick({ d }: { d: DisplayState }) {
  const n = d.categories.length
  const picked = d.pickedCategory
  const box = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)
  useFitZoom(box, content, `${n}`)

  // Gewählte Karte in die Mitte holen, die anderen vom Tisch fegen
  useEffect(() => {
    const ul = list.current
    if (!ul || !picked) return
    const cards = [...ul.querySelectorAll<HTMLElement>('[data-category-id]')]
    let cancelled = false
    afterSceneAnimations(ul).then(() => {
      if (cancelled) return
      cards.forEach((el, i) => {
        el.style.transition = 'transform 0.85s var(--ease-out-expo), opacity 0.6s ease'
        if (el.dataset.categoryId === picked) {
          const r = el.getBoundingClientRect()
          const z = effectiveZoom(el)
          const scale = Math.min(2, (window.innerHeight * 0.58) / r.height)
          const dx = (window.innerWidth / 2 - (r.left + r.width / 2)) / z
          const dy = (window.innerHeight * 0.58 - (r.top + r.height / 2)) / z
          el.style.transform = `translate(${dx}px, ${dy}px) scale(${scale})`
          el.style.zIndex = '10'
        } else {
          const side = i % 2 ? 1 : -1
          el.style.transform = `translate(${side * 12}vw, 85vh) rotate(${side * 28}deg)`
          el.style.opacity = '0'
        }
      })
    })
    return () => {
      cancelled = true
      cards.forEach((el) => {
        el.style.transform = ''
        el.style.opacity = ''
        el.style.zIndex = ''
      })
    }
  }, [picked])

  // Kartenbreite nach Anzahl – bei vielen Kategorien kleiner
  const width = n <= 5 ? 'w-[clamp(9rem,15vw,20rem)]' : n <= 8 ? 'w-[clamp(8rem,12vw,16rem)]' : 'w-[clamp(7rem,10vw,13rem)]'

  return (
    <div ref={box} className="flex min-h-0 flex-1 flex-col justify-center">
      <div ref={content} className="flex flex-col gap-[6vh]">
        <h1
          key={picked ? 'picked' : 'choose'}
          className="animate-enter text-center font-display text-[clamp(2.2rem,4.4vw,5.6rem)] leading-tight font-extrabold text-cream-50"
        >
          {d.questionMode === 'random' ? (
            <>
              Die nächste Frage kommt <em className="font-normal text-gold-200 italic">per Zufall …</em>
            </>
          ) : picked ? (
            <>
              Die Spielleitung wählt <em className="font-normal text-gold-200 italic">eine Frage …</em>
            </>
          ) : (
            <>
              {d.chips?.bigBlind ?? 'Der Big Blind'} wählt <em className="font-normal text-gold-200 italic">eine Kategorie</em>
            </>
          )}
        </h1>
        {n === 0 ? (
          <p className="text-center text-[2vw] text-cream-300">Keine spielbereiten Fragen mehr.</p>
        ) : (
          <ul ref={list} className="mx-auto flex w-full max-w-[90vw] flex-wrap justify-center gap-[1.8vw]">
            {d.categories.map((c, i) => {
              const rest = ((i % 3) - 1) * 1.6
              return (
                <li
                  key={c.id}
                  data-category-id={c.id}
                  className={`playing-card animate-deal @container relative flex aspect-[5/7] ${width} flex-col items-center justify-center px-[0.9vw] py-[2.4vh]`}
                  style={
                    {
                      '--deal-x': `${(n / 2 - i) * 9}vw`,
                      '--deal-r': `${-20 + i * 7}deg`,
                      '--rest-r': `${rest}deg`,
                      animationDelay: `${150 + i * 110}ms`,
                    } as CSSProperties
                  }
                >
                  <CardIndex color={c.color} letter={c.name.replace(/^TEST\s+/i, '').charAt(0).toUpperCase()} className="absolute top-[6%] left-[8%]" />
                  <CardIndex color={c.color} letter={c.name.replace(/^TEST\s+/i, '').charAt(0).toUpperCase()} className="absolute right-[8%] bottom-[6%] rotate-180" />
                  <span lang="de" className="w-full text-center font-display text-[16cqi] leading-[1.1] font-extrabold text-balance break-words hyphens-auto text-ink">
                    {c.name}
                  </span>
                  <span className="mt-[5cqi] text-[8.5cqi] font-medium text-ink-soft">
                    {c.count} {c.count === 1 ? 'Frage' : 'Fragen'}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}

/** Eckindex wie auf einer Spielkarte: Anfangsbuchstabe + Kategoriefarbe */
function CardIndex({ color, letter, className = '' }: { color: string; letter: string; className?: string }) {
  return (
    <span className={`flex flex-col items-center gap-[0.3vh] leading-none ${className}`}>
      <span className="font-display text-[11cqi] font-black text-ink">{letter}</span>
      <span className="size-[7cqi] rotate-45 rounded-[0.15vw] ring-1 ring-black/15" style={{ background: color }} />
    </span>
  )
}

function Round({ d, videos }: { d: DisplayState; videos: VideoRegistry }) {
  const solved = d.reveal >= 3 && d.answer

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-[3vh]">
      <div className="flex flex-wrap items-center justify-between gap-[1.5vw] text-[clamp(0.85rem,1.2vw,1.6rem)]">
        <div className="flex items-center gap-[1.6vw]">
          {d.category && (
            <span className="flex items-center gap-[0.6vw] rounded-full bg-felt-950/55 px-[1.1vw] py-[0.7vh] text-cream-100 ring-1 ring-white/[0.06]">
              <span className="size-[0.8em] rounded-full" style={{ background: d.category.color }} />
              {d.category.name}
            </span>
          )}
          <ol className="flex items-center gap-[0.3vw]">
            {STEPS.map((s, i) => (
              <li
                key={s.label}
                className={`flex items-center gap-[0.4em] rounded-full px-[0.9vw] py-[0.5vh] transition-colors duration-500 ${
                  i === d.reveal ? 'bg-gold-300 text-felt-950' : i < d.reveal ? 'text-cream-100' : 'text-cream-300/75'
                }`}
              >
                <Icon name={s.icon} weight="fill" className="size-[0.95em]" />
                <span className={i === d.reveal ? '' : 'max-sm:sr-only'}>{s.label}</span>
              </li>
            ))}
          </ol>
        </div>
        <span className="flex items-center gap-[0.5em] rounded-full bg-chip-red px-[1.1vw] py-[0.7vh] font-semibold text-cream-50 shadow-[0_0.6vh_1.6vh_-0.4vh_rgb(0_0_0/0.7),inset_0_1px_0_rgb(255_255_255/0.2)]">
          <Icon name="chip" weight="fill" className="size-[1.1em]" />
          {d.decided ? 'Runde entschieden' : d.reveal >= 3 ? 'Setzrunde 4 · danach Showdown' : `Setzrunde ${d.reveal + 1}`}
        </span>
      </div>

      {solved ? <Solution d={d} videos={videos} /> : <QuestionAndHints d={d} videos={videos} />}
    </div>
  )
}

function QuestionAndHints({ d, videos }: { d: DisplayState; videos: VideoRegistry }) {
  const hasHints = d.hints.length > 0
  const box = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  useFitZoom(box, content, `${d.reveal}-${d.question?.text}`)
  return (
    <div ref={box} className="flex min-h-0 flex-1 flex-col justify-center">
      <div ref={content} className="flex flex-col gap-[4vh]">
      <div className="flex flex-col items-center gap-[2.5vh] text-center">
        <h1
          className={`max-w-[84vw] font-display leading-[1.08] font-extrabold text-cream-50 drop-shadow-[0_0.4vh_1vh_rgba(0,0,0,0.45)] transition-[font-size] duration-700 ease-[var(--ease-out-expo)] ${
            hasHints ? 'text-[clamp(1.6rem,3.2vw,4.4rem)]' : 'text-[clamp(2.2rem,5vw,6.6rem)]'
          }`}
        >
          {d.question?.text}
        </h1>
        {d.question && <MediaGallery media={d.question.media} keyFor={mediaKey.question} registry={videos} size={hasHints ? 'sm' : 'lg'} />}
      </div>

      {hasHints && (
        <div className="flex items-stretch justify-center gap-[2.5vw] max-sm:flex-col max-sm:items-center max-sm:gap-[2vh]">
          {d.hints.map((h, i) => (
            <section
              key={i}
              data-zoom-layer
              className="playing-card animate-deal flex w-[min(40vw,46rem)] flex-col gap-[1.6vh] px-[2.4vw] pt-[2.8vh] pb-[3vh] max-sm:w-[88vw] max-sm:px-[5vw] max-sm:pt-[1.8vh] max-sm:pb-[2vh]"
              style={
                {
                  '--deal-x': i === 0 ? '30vw' : '10vw',
                  '--deal-r': '-18deg',
                  '--rest-r': i === 0 ? '-1deg' : '1deg',
                } as CSSProperties
              }
            >
              <span className="flex items-center gap-[0.5vw] text-[clamp(0.9rem,1.25vw,1.6rem)] font-semibold text-ink-soft">
                <Icon
                  name={i === 0 ? 'club' : 'diamond'}
                  weight="fill"
                  className={`size-[1.3em] ${i === 0 ? 'text-ink' : 'text-chip-red'}`}
                />
                Hinweis {i + 1}
              </span>
              {h.text && <p className="font-display text-[clamp(1.2rem,2.2vw,3rem)] leading-snug font-bold text-ink">{h.text}</p>}
              <MediaGallery media={h.media} keyFor={(j) => mediaKey.hint(i + 1, j)} registry={videos} size={h.media.length > 1 ? 'xs' : 'sm'} />
            </section>
          ))}
        </div>
      )}
      </div>
    </div>
  )
}

function Solution({ d, videos }: { d: DisplayState; videos: VideoRegistry }) {
  const a = d.answer!
  const box = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  useFitZoom(box, content, `${a.display}-${a.explanation.text}`)
  return (
    <div ref={box} className="flex min-h-0 flex-1 flex-col justify-center">
      <div ref={content} className="flex flex-col items-center gap-[3.5vh] text-center">
      <p className="max-w-[78vw] font-display text-[clamp(1.1rem,2vw,2.6rem)] leading-snug text-cream-300">{d.question?.text}</p>

      {/* Die Lösung als Karte, die umgedreht wird */}
      <div className="[perspective:2400px]">
        <div className="animate-flip relative [transform-style:preserve-3d]">
          <div className="playing-card flex min-w-[min(44vw,52rem)] flex-col items-center gap-[1vh] px-[4vw] py-[4.5vh] [backface-visibility:hidden]">
            <Icon name="spade" weight="fill" className="absolute top-[2.2vh] left-[1.6vw] size-[2.2vw] text-ink" />
            <Icon name="spade" weight="fill" className="absolute right-[1.6vw] bottom-[2.2vh] size-[2.2vw] rotate-180 text-ink" />
            <span className="font-display text-[clamp(3rem,8.5vw,11rem)] leading-none font-black text-ink tabular-nums">{a.display}</span>
          </div>
          <div className="card-back absolute inset-0 [backface-visibility:hidden] [transform:rotateY(180deg)]" />
        </div>
      </div>

      {a.explanation.text && (
        <p className="animate-enter max-w-[66vw] max-sm:max-w-[88vw] text-[clamp(1rem,1.65vw,2.2rem)] leading-relaxed text-cream-100 [animation-delay:1500ms]">
          {a.explanation.text}
        </p>
      )}
      <MediaGallery media={a.explanation.media} keyFor={mediaKey.answer} registry={videos} size="sm" className="animate-enter [animation-delay:1700ms]" />
      </div>
    </div>
  )
}

function BlindsUp({ d }: { d: DisplayState }) {
  return (
    <Center className="gap-[5vh]">
      <h1 className="font-display text-[clamp(2.5rem,6vw,7.5rem)] leading-none font-extrabold text-cream-50">
        Die Blinds <em className="font-normal text-gold-200 italic">steigen</em>
      </h1>
      <div className="flex items-end gap-[4vw] max-sm:flex-col max-sm:items-center max-sm:gap-[2vh]">
        <ChipStack className="h-[30vh] w-auto max-w-[80vw] drop-shadow-[0_1vh_1.5vh_rgba(0,0,0,0.45)] max-sm:h-auto max-sm:w-[70vw]" />
        <div className="flex flex-col items-start gap-[1.5vh] pb-[2vh] font-display tabular-nums max-sm:items-center">
          {d.previousBlinds && (
            <span className="relative text-[clamp(1.4rem,3.2vw,4rem)] leading-none text-cream-400">
              {formatBlinds(d.previousBlinds)}
              <span
                aria-hidden="true"
                className="absolute inset-x-[-0.1em] top-1/2 h-[0.08em] origin-left rounded-full bg-chip-red [animation:strike_0.5s_var(--ease-out-expo)_0.9s_both]"
              />
            </span>
          )}
          <span className="animate-enter text-[clamp(3rem,8vw,10rem)] leading-none font-semibold text-gold-200 [animation-delay:1100ms]">
            {formatBlinds(d.blinds)}
          </span>
        </div>
      </div>
    </Center>
  )
}

function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} Min.`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m === 0 ? `${h} Std.` : `${h} Std. ${m} Min.`
}

/** Nach der Lösung: Alle, die noch dabei sind, decken auf. */
function Showdown({ d }: { d: DisplayState }) {
  const a = d.answer
  return (
    <Center className="gap-[4vh]">
      <div className="flex flex-col items-center gap-[1vh]">
        <h1 className="font-display text-[clamp(2.6rem,6.5vw,8rem)] leading-none font-extrabold text-cream-50">Showdown</h1>
        <p className="font-display text-[clamp(1.3rem,2.6vw,3.4rem)] text-gold-200 italic">Wer lag am nächsten?</p>
      </div>
      {a && (
        <div className="playing-card animate-focus-in relative flex min-w-[min(40vw,48rem)] flex-col items-center gap-[1vh] px-[4vw] py-[4vh]">
          <Icon name="spade" weight="fill" className="absolute top-[2vh] left-[1.5vw] size-[2vw] text-ink" />
          <Icon name="spade" weight="fill" className="absolute right-[1.5vw] bottom-[2vh] size-[2vw] rotate-180 text-ink" />
          <span className="font-display text-[clamp(2.6rem,7vw,9rem)] leading-none font-black text-ink tabular-nums">{a.display}</span>
        </div>
      )}
      <p className="max-w-[70vw] text-[clamp(1rem,1.7vw,2.2rem)] leading-snug text-cream-200">{d.question?.text}</p>
    </Center>
  )
}

function Ended({ d }: { d: DisplayState }) {
  const played = Math.max(0, d.questionNumber - 1)
  const minutes = Math.max(1, Math.round((Date.now() - new Date(d.startedAt).getTime()) / 60000))
  const stats = [
    { value: String(played), label: played === 1 ? 'Frage gespielt' : 'Fragen gespielt' },
    { value: formatBlinds(d.blinds), label: 'Blinds zuletzt' },
    { value: formatDuration(minutes), label: 'am Tisch' },
  ]
  // Größte und kleinste Zahl des Abends hervorheben
  const values = d.recap.map((r) => r.value).filter((v): v is number => v != null)
  const max = values.length > 1 ? Math.max(...values) : null
  const min = values.length > 1 ? Math.min(...values) : null
  const n = d.recap.length
  const box = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  useFitZoom(box, content, `${n}`)
  // Mit Chip-Ständen: wer am Ende die meisten Chips hat (nur bei eindeutigem Ergebnis)
  const top = d.chips ? Math.max(...d.chips.seats.map((x) => x.stack)) : 0
  const leaders = d.chips?.seats.filter((x) => x.stack === top && top > 0) ?? []
  const winner = leaders.length === 1 ? leaders[0] : null

  return (
    <div ref={box} className="flex min-h-0 flex-1 flex-col justify-center">
      <div ref={content} className="flex flex-col items-center gap-[4vh] text-center">
        <div className="flex items-center gap-[2vw]">
          <ChipMark className="size-[9vh] drop-shadow-[0_1.4vh_2.4vh_rgba(0,0,0,0.6)]" />
          <div className="flex flex-col items-start">
            <h1 className="font-display text-[clamp(2.4rem,5.4vw,7rem)] leading-none font-extrabold text-cream-50">
              Danke fürs <em className="font-normal text-gold-200 italic">Spielen!</em>
            </h1>
            <p className="mt-[1vh] text-[clamp(1rem,1.6vw,2rem)] text-cream-200">{d.gameName} in Zahlen</p>
            {winner && (
              <p className="animate-enter mt-[1.2vh] flex items-center gap-[0.4em] rounded-full bg-gold-300 px-[0.9em] py-[0.3em] text-[clamp(1rem,1.7vw,2.2rem)] font-bold text-felt-950 [animation-delay:400ms]">
                <Icon name="crown" weight="fill" className="size-[1.1em]" />
                {winner.name} gewinnt mit {formatChips(winner.stack)} Chips
              </p>
            )}
          </div>
        </div>
        <ul className="flex items-stretch justify-center gap-[2vw] max-sm:w-[92vw]">
          {stats.map((st, i) => (
            <li key={st.label} className="flex min-w-[min(16vw,20rem)] flex-col items-center gap-[0.6vh] rounded-[1vw] bg-felt-950/50 px-[1.6vw] py-[2vh] ring-1 ring-white/[0.07] animate-enter max-sm:min-w-0 max-sm:flex-auto max-sm:rounded-xl max-sm:px-[2.5vw]" style={{ animationDelay: `${200 + i * 120}ms` }}>
              <span className="font-display text-[clamp(1.6rem,3vw,4rem)] leading-none font-black whitespace-nowrap text-cream-50 tabular-nums max-sm:text-[1.15rem]">{st.value}</span>
              <span className="text-[clamp(0.9rem,1.2vw,1.6rem)] text-cream-300">{st.label}</span>
            </li>
          ))}
        </ul>
        {n > 0 && (
          // Alle Fragen des Abends als aufgefächerte Karten
          <ol className="flex items-end justify-center pt-[3vh]" aria-label="Die Fragen des Abends">
            {d.recap.map((r, i) => {
              const mid = (n - 1) / 2
              const rot = (i - mid) * Math.min(6, 40 / n)
              const lift = Math.abs(i - mid) * Math.min(1.2, 8 / n)
              const tag = r.value != null && r.value === max ? 'größte Zahl' : r.value != null && r.value === min ? 'kleinste Zahl' : null
              return (
                <li
                  key={`${r.title}-${i}`}
                  className="playing-card animate-deal relative flex aspect-[5/7] w-[clamp(8rem,13vw,16rem)] flex-col justify-between p-[1vw] text-left @container"
                  style={
                    {
                      marginLeft: i === 0 ? 0 : `calc(-1 * clamp(2rem, ${Math.max(2, 5 - n * 0.2)}vw, 6rem))`,
                      '--deal-x': `${(mid - i) * 6}vw`,
                      '--deal-r': `${rot * 2}deg`,
                      '--rest-r': `${rot}deg`,
                      translate: `0 ${lift}vh`,
                      transformOrigin: '50% 110%',
                      animationDelay: `${600 + i * 110}ms`,
                      zIndex: i,
                    } as CSSProperties
                  }
                >
                  {tag && (
                    <span className="absolute -top-[3.2vh] left-1/2 -translate-x-1/2 rounded-full bg-gold-300 px-[0.8vw] py-[0.3vh] text-[clamp(0.65rem,0.85vw,1.1rem)] font-bold whitespace-nowrap text-felt-950">
                      {tag}
                    </span>
                  )}
                  <span lang="de" className="text-[9.5cqi] leading-snug font-semibold text-balance hyphens-auto text-ink-soft">
                    {r.title}
                  </span>
                  <span className="font-display text-[11.5cqi] leading-[1.05] font-black text-balance break-words text-ink tabular-nums">{r.answer}</span>
                </li>
              )
            })}
          </ol>
        )}
      </div>
    </div>
  )
}

/** Chip-Stände am unteren Rand: während der Frage der Einsatz im Pot, sonst der Stand; nach dem Showdown Gewinn/Verlust. */
function ChipBar({ c, phase }: { c: DisplayChips; phase: DisplayState['phase'] }) {
  const leader = phase === 'ended' ? Math.max(...c.seats.map((x) => x.stack)) : null
  return (
    <div className="relative z-10 flex items-end justify-center gap-[1.2vw] px-[3vw] pb-[4.6vh] text-[clamp(0.85rem,1.3vw,1.8rem)] max-sm:flex-wrap max-sm:gap-x-[2vw] max-sm:gap-y-[2.6vh] max-sm:pt-[1.6vh]">
      {c.inHand && (
        <div className="flex flex-col items-center gap-[0.4vh] self-stretch justify-center rounded-[0.9vw] bg-gold-300 px-[1.3vw] py-[1vh] text-felt-950 shadow-[0_1vh_2.4vh_-1vh_rgb(0_0_0/0.8)]">
          <span className="text-[0.8em] font-semibold">Pot</span>
          <span key={c.pot} className="animate-enter font-display text-[1.7em] leading-none font-black tabular-nums">{formatChips(c.pot)}</span>
        </div>
      )}
      {c.seats.map((x) => (
        <div
          key={x.id}
          className={`relative flex min-w-[min(10vw,12rem)] max-sm:min-w-[27vw] flex-col items-center gap-[0.35vh] rounded-[0.9vw] px-[1vw] pt-[1vh] pb-[0.9vh] ring-1 transition-[opacity,background-color,translate,box-shadow] duration-500 ${
            x.out ? 'bg-felt-950/30 opacity-40 ring-white/[0.04]' : x.folded ? 'bg-felt-950/40 opacity-50 ring-white/[0.05]' : 'bg-felt-950/65 ring-white/[0.08]'
          } ${(leader != null && x.stack === leader) || x.toAct ? 'ring-2 ring-gold-300' : ''} ${x.toAct ? '-translate-y-[0.6vh] shadow-[0_1.4vh_3vh_-1vh_rgb(209_164_70/0.45)]' : ''}`}
        >
          {x.blind && (
            <span
              className={`absolute -top-[1.1em] rounded-full px-[0.6em] py-[0.15em] text-[0.75em] font-bold shadow-md ${
                x.blind === 'bb' ? 'bg-gold-300 text-felt-950' : 'bg-cream-100 text-felt-950'
              }`}
            >
              {x.blind === 'bb' ? 'Big Blind' : 'Small Blind'}
            </span>
          )}
          {x.dealer && (
            <span
              aria-label="Dealer Button"
              className="absolute -top-[0.9em] -right-[0.9em] grid size-[2em] place-items-center rounded-full bg-[#111] font-display text-[0.9em] font-black text-white shadow-[0_0.4vh_1vh_rgb(0_0_0/0.7)] ring-2 ring-white/30"
            >
              D
            </span>
          )}
          <span className="max-w-[12vw] max-sm:max-w-[25vw] truncate font-medium text-cream-200">{x.name}</span>
          {c.inHand && x.delta == null && !x.out ? (
            // Während der Frage: groß, was die Person im Pot hat – der Stand klein darunter
            <>
              <span key={x.inPot} className="animate-enter font-display text-[1.55em] leading-none font-extrabold text-gold-200 tabular-nums">
                {formatChips(x.inPot)}
              </span>
              <span className="text-[0.75em] text-cream-400 tabular-nums">Stand {formatChips(x.stack)}</span>
            </>
          ) : (
            <span className={`font-display text-[1.55em] leading-none font-extrabold tabular-nums ${x.out ? 'text-cream-400 line-through' : 'text-cream-50'}`}>
              {formatChips(x.stack)}
            </span>
          )}
          <span className="flex h-[1.3em] items-center text-[0.8em] font-semibold tabular-nums">
            {x.delta != null && x.delta !== 0 ? (
              <span key={`d-${x.delta}`} className={`animate-enter ${x.delta > 0 ? 'text-ok' : 'text-danger'}`}>
                {x.delta > 0 ? '+' : '−'}
                {formatChips(Math.abs(x.delta))}
              </span>
            ) : x.toAct ? (
              <span className="rounded-full bg-gold-300 px-[0.6em] text-felt-950">ist dran</span>
            ) : x.allIn ? (
              <span className="rounded-full bg-chip-red px-[0.6em] text-cream-50">All-in</span>
            ) : x.action ? (
              <span key={x.action} className={`animate-enter ${x.folded ? 'text-cream-400' : 'text-gold-200'}`}>
                {x.action}
              </span>
            ) : x.folded ? (
              <span className="text-cream-400">ausgestiegen</span>
            ) : x.out ? (
              <span className="text-cream-400">ausgeschieden</span>
            ) : null}
          </span>
        </div>
      ))}
    </div>
  )
}
