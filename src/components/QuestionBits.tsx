import type { ReactNode } from 'react'
import { Icon, type IconName } from './Icon'

// Gleiche Symbole wie die Schritte im Frage-Editor; Schlüssel wie in missingForReady
const PARTS: { icon: IconName; key: string; label: string }[] = [
  { icon: 'club', key: 'Hinweis 1', label: 'Hinweis 1' },
  { icon: 'diamond', key: 'Hinweis 2', label: 'Hinweis 2' },
  { icon: 'spade', key: 'Lösung als Zahl', label: 'Lösung' },
]

/** Kartensymbole für Hinweis 1, Hinweis 2 und Lösung: gefüllt = vorhanden, blasser Umriss = fehlt */
export function Progress({ missing }: { missing: string[] }) {
  const open = PARTS.filter((p) => missing.includes(p.key)).map((p) => p.label)
  const text = open.length ? `Es fehlt: ${open.join(', ')}` : 'Hinweise und Lösung vollständig'
  return (
    <span role="img" aria-label={text} title={text} className="ml-auto flex items-center gap-1">
      {PARTS.map((p) => (
        <Icon
          key={p.key}
          name={p.icon}
          weight={missing.includes(p.key) ? 'regular' : 'fill'}
          className={`size-[1.15rem] ${missing.includes(p.key) ? 'text-cream-400/60' : 'text-gold-300'}`}
        />
      ))}
    </span>
  )
}

export function Tag({ children, tone }: { children: ReactNode; tone?: 'gold' }) {
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-xs font-medium ${
        tone === 'gold' ? 'bg-gold-400/15 text-gold-200' : 'bg-felt-950/70 text-cream-400'
      }`}
    >
      {children}
    </span>
  )
}

export function Count({ n }: { n: number }) {
  return <span className="text-xs text-cream-400 tabular-nums">{n}</span>
}
