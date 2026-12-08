import { isHeldBack, missingForReady, toInput } from './data'
import type { Question } from './types'

export type ColumnKey = 'work' | 'held' | 'ready' | 'played'

export function columnOf(q: Question): ColumnKey {
  if (q.played_at) return 'played'
  if (q.status === 'ready') return 'ready'
  return isHeldBack(q) ? 'held' : 'work'
}

/** Verteilt die Fragen auf die Spalten der Desktop-Ansicht; in „In Arbeit“ stehen fast fertige oben. */
export function toColumns(questions: Question[]): Record<ColumnKey, Question[]> {
  const columns: Record<ColumnKey, Question[]> = { work: [], held: [], ready: [], played: [] }
  for (const q of questions) columns[columnOf(q)].push(q)
  columns.work.sort((a, b) => missingForReady(toInput(a)).length - missingForReady(toInput(b)).length)
  return columns
}
