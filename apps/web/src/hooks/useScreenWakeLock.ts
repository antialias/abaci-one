'use client'

import { useEffect } from 'react'

interface WakeLockSentinelLike {
  release: () => Promise<void>
  addEventListener: (type: 'release', listener: () => void) => void
}

interface WakeLockLike {
  request: (type: 'screen') => Promise<WakeLockSentinelLike>
}

function screenWakeLock(): WakeLockLike | null {
  if (typeof navigator === 'undefined') return null
  const wakeLock = (navigator as Navigator & { wakeLock?: WakeLockLike }).wakeLock
  return wakeLock && typeof wakeLock.request === 'function' ? wakeLock : null
}

/**
 * Keep the screen on while `active` (the phone streaming the abacus), so the phone doesn't dim and
 * lock mid-session.
 *
 * The browser drops the lock whenever the page is hidden; it is taken again when the page is shown.
 * Where there is no Wake Lock API the hook does nothing, and a refused request (low battery, not
 * allowed) is harmless: the screen just sleeps as before. Event-driven: no timers.
 */
export function useScreenWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active) return
    const wakeLock = screenWakeLock()
    if (!wakeLock) return

    let sentinel: WakeLockSentinelLike | null = null
    let requesting = false
    let stopped = false

    const acquire = async () => {
      if (stopped || sentinel || requesting) return
      if (document.visibilityState !== 'visible') return
      requesting = true
      try {
        const lock = await wakeLock.request('screen')
        if (stopped) {
          lock.release().catch(() => {})
          return
        }
        sentinel = lock
        // Released by the browser (the page hidden): taken again on the next visibilitychange
        lock.addEventListener('release', () => {
          if (sentinel === lock) sentinel = null
        })
      } catch {
        // Refused: harmless, the screen may sleep
      } finally {
        requesting = false
      }
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible') void acquire()
    }

    void acquire()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', onVisibility)
      const lock = sentinel
      sentinel = null
      lock?.release().catch(() => {})
    }
  }, [active])
}
