import { useEffect } from 'react'

/**
 * Bildschirm anlassen, solange die Seite offen ist (wo der Browser das kann).
 * Das System gibt die Sperre frei, sobald die Seite im Hintergrund war –
 * dann wird sie beim Zurückkommen neu angefordert. Manche Browser erlauben
 * sie erst nach einer Berührung; deshalb wird es dabei erneut versucht.
 */
export function useWakeLock() {
  useEffect(() => {
    if (!('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    let asking = false
    let stopped = false

    const request = () => {
      if (stopped || asking || (lock && !lock.released) || document.visibilityState !== 'visible') return
      asking = true
      navigator.wakeLock
        .request('screen')
        .then((l) => {
          if (stopped) l.release().catch(() => {})
          else lock = l
        })
        .catch(() => {})
        .finally(() => (asking = false))
    }

    request()
    document.addEventListener('visibilitychange', request)
    window.addEventListener('pointerdown', request)
    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', request)
      window.removeEventListener('pointerdown', request)
      lock?.release().catch(() => {})
    }
  }, [])
}
