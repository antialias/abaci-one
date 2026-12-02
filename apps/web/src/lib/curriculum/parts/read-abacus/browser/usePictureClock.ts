'use client'

/**
 * The hide clock of the levels that hide (K7, A38): whether the try's picture
 * has been seen for `hideAfterMs`, and the kid's looks again. It counts only
 * while the item is `showing` (no part transition, round interlude or pause
 * over it) and not `sliding` in, and keeps the time already seen when it
 * stops, so a pause holds the time left. While the item slides in the
 * picture waits: it is not shown, so the kid gets the whole time on a still
 * picture. One timeout for the time left, cleared when counting stops; no
 * interval.
 *
 * `lookAgain` (the Again button) shows the hidden picture once more for the
 * same `hideAfterMs`, as often as asked; `again` is how many times it was
 * asked on this try. A new try starts with none.
 */

import { useCallback, useEffect, useRef, useState } from 'react'

export type PictureState = 'shown' | 'waiting' | 'hidden'

export interface PictureClock {
  /** `waiting` while the item slides in (a level with a hide time), `hidden` once its time is up */
  picture: PictureState
  /** The looks again taken on this try */
  again: number
  /** Show the hidden picture once more; nothing while it shows */
  lookAgain(): void
}

/** One look at one try's picture: the first is 0, each Again adds one */
interface Look {
  tryId: string
  look: number
}

const sameLook = (a: Look | null, tryId: string | undefined, look: number) =>
  a !== null && a.tryId === tryId && a.look === look

export function usePictureClock(
  tryId: string | undefined,
  hideAfterMs: number | undefined,
  showing: boolean,
  sliding: boolean
): PictureClock {
  const [againOf, setAgainOf] = useState<{ tryId: string; count: number } | null>(null)
  const again = tryId !== undefined && againOf?.tryId === tryId ? againOf.count : 0
  const [hiddenLook, setHiddenLook] = useState<Look | null>(null)
  const hidden = tryId !== undefined && sameLook(hiddenLook, tryId, again)
  const seen = useRef<{ look: Look | null; ms: number }>({ look: null, ms: 0 })

  useEffect(() => {
    if (!tryId || hideAfterMs === undefined || !showing || sliding || hidden) return
    const look: Look = { tryId, look: again }
    if (!sameLook(seen.current.look, tryId, again)) seen.current = { look, ms: 0 }
    const since = Date.now()
    const timer = setTimeout(() => setHiddenLook(look), Math.max(0, hideAfterMs - seen.current.ms))
    return () => {
      clearTimeout(timer)
      if (sameLook(seen.current.look, tryId, again)) seen.current.ms += Date.now() - since
    }
  }, [tryId, hideAfterMs, showing, sliding, hidden, again])

  const lookAgain = useCallback(() => {
    if (!tryId || !hidden) return
    setAgainOf({ tryId, count: again + 1 })
  }, [tryId, hidden, again])

  const picture: PictureState =
    hideAfterMs === undefined ? 'shown' : hidden ? 'hidden' : sliding ? 'waiting' : 'shown'
  return { picture, again, lookAgain }
}
