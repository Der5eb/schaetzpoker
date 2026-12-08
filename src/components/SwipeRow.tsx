import { useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { Icon, type IconName } from './Icon'

/** So weit muss gewischt werden, damit das Loslassen die Aktion auslöst */
const TRIGGER = 96
/** Ab hier gilt eine Bewegung als Wischen statt Tippen */
const SLOP = 10

export interface SwipeAction {
  icon: IconName
  label: string
  tone: 'danger' | 'gold'
  /** Fehlt sie, gibt die Karte nur ein Stück nach und zeigt das Label als Begründung */
  onTrigger?: () => void
}

interface Props {
  /** Aktion beim Wischen nach links */
  left: SwipeAction
  /** Aktion beim Wischen nach rechts */
  right: SwipeAction
  children: ReactNode
}

const TONES = {
  danger: { idle: 'bg-chip-red/25 text-danger', armed: 'bg-chip-red text-cream-50' },
  gold: { idle: 'bg-gold-400/15 text-gold-200', armed: 'bg-gold-400 text-felt-950' },
}

/** Zeile, die sich wie in Mail-Apps nach links und rechts wischen lässt. */
export function SwipeRow({ left, right, children }: Props) {
  const [dx, setDx] = useState(0)
  const [dragging, setDragging] = useState(false)
  const start = useRef<{ x: number; y: number } | null>(null)
  const swiped = useRef(false)

  const actionFor = (d: number) => (d > 0 ? right : left)
  const isArmed = (d: number) => Math.abs(d) >= TRIGGER && !!actionFor(d).onTrigger

  /** Folgt dem Finger bis zum Auslösepunkt, danach (oder wenn gesperrt) nur noch zäh */
  function resist(d: number) {
    const way = Math.abs(d)
    const damped = actionFor(d).onTrigger ? (way <= TRIGGER ? way : TRIGGER + (way - TRIGGER) * 0.3) : Math.min(way * 0.7, TRIGGER)
    return Math.sign(d) * Math.min(damped, TRIGGER * 1.5)
  }

  function reset() {
    start.current = null
    setDragging(false)
    setDx(0)
  }

  function onPointerDown(e: PointerEvent) {
    if (!e.isPrimary) return
    swiped.current = false
    // Ganz links am Rand gehört die Geste dem Handy („Zurück“)
    if (e.button !== 0 || (e.pointerType === 'touch' && e.clientX < 24)) return
    start.current = { x: e.clientX, y: e.clientY }
  }

  function onPointerMove(e: PointerEvent) {
    if (!e.isPrimary || !start.current) return
    if (e.buttons === 0) return reset()
    let d = e.clientX - start.current.x
    if (!swiped.current) {
      if (Math.abs(d) < SLOP || Math.abs(d) < Math.abs(e.clientY - start.current.y)) return
      e.currentTarget.setPointerCapture(e.pointerId)
      swiped.current = true
      setDragging(true)
      // Ohne Sprung loslaufen: die Anlaufstrecke zählt nicht mit
      start.current.x += Math.sign(d) * SLOP
      d -= Math.sign(d) * SLOP
    }
    setDx(resist(d))
  }

  function onPointerUp(e: PointerEvent) {
    if (!e.isPrimary || !start.current) return
    const d = e.clientX - start.current.x
    const fire = swiped.current && isArmed(d)
    reset()
    if (fire) actionFor(d).onTrigger?.()
  }

  const action = actionFor(dx)
  const armed = isArmed(dx)

  return (
    <div
      className="relative touch-pan-y select-none"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={reset}
      onDragStart={(e) => e.preventDefault()}
      onClickCapture={(e) => {
        // Das Loslassen nach dem Wischen soll die Frage nicht öffnen (Tastatur: detail === 0)
        if (!swiped.current || e.detail === 0) return
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      {dx !== 0 && (
        <div
          aria-hidden="true"
          className={`absolute inset-y-0 flex flex-col items-center justify-center gap-1 overflow-hidden rounded-2xl text-xs font-semibold whitespace-nowrap transition-colors duration-150 ${dx > 0 ? 'left-0' : 'right-0'} ${
            action.onTrigger ? TONES[action.tone][armed ? 'armed' : 'idle'] : 'bg-felt-950/60 text-cream-400'
          }`}
          style={{ width: Math.max(0, Math.abs(dx) - 8) }}
        >
          <Icon name={action.icon} weight={armed ? 'fill' : 'regular'} className="size-5 shrink-0" />
          {/* Erst einblenden, wenn der Platz für das Wort reicht */}
          <span style={{ opacity: Math.min(1, Math.max(0, (Math.abs(dx) - 76) / 16)) }}>{action.label}</span>
        </div>
      )}
      <div
        className={dragging ? '' : 'transition-transform duration-300 ease-[var(--ease-out-expo)]'}
        style={dx ? { transform: `translateX(${dx}px)` } : undefined}
      >
        {children}
      </div>
    </div>
  )
}
