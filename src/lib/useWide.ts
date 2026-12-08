import { useSyncExternalStore } from 'react'

// Entspricht dem Tailwind-Umbruch „lg“
const query = window.matchMedia('(min-width: 64rem)')

function subscribe(onChange: () => void) {
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

/** true auf breiten Bildschirmen (Desktop) */
export function useWide(): boolean {
  return useSyncExternalStore(subscribe, () => query.matches)
}
