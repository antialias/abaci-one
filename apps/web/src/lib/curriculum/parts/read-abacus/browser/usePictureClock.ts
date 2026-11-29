'use client'

/**
 * The hide clock of levels 5 and 6 (K7): whether the try's picture has been
 * seen for `hideAfterMs`. It counts only while the item is `showing` (no
 * part transition, round interlude or pause over it) and keeps the time
 * already seen when showing stops, so a pause holds the time left. One
 * timeout for the time left, cleared when showing ends; no interval.
 */

import { useEffect, useRef, useState } from 'react'

export function usePictureClock(
  tryId: string | undefined,
  hideAfterMs: number | undefined,
  showing: boolean
): boolean {
  const [hiddenTry, setHiddenTry] = useState<string | null>(null)
  const hidden = tryId !== undefined && hiddenTry === tryId
  const seen = useRef<{ tryId: string | undefined; ms: number }>({ tryId: undefined, ms: 0 })
  useEffect(() => {
    if (!tryId || hideAfterMs === undefined || !showing || hidden) return
    if (seen.current.tryId !== tryId) seen.current = { tryId, ms: 0 }
    const since = Date.now()
    const timer = setTimeout(() => setHiddenTry(tryId), Math.max(0, hideAfterMs - seen.current.ms))
    return () => {
      clearTimeout(timer)
      if (seen.current.tryId === tryId) seen.current.ms += Date.now() - since
    }
  }, [tryId, hideAfterMs, showing, hidden])
  return hidden
}
