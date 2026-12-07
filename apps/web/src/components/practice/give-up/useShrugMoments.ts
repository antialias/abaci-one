'use client'

/**
 * Which pose the give-up character holds (A48), from what the screen says
 * of the item on it:
 * - at rest it shrugs;
 * - the first time the item stalls (the focus light's cue, A45), it shrugs
 *   bigger for `BIGGER_MS`, then back: once per item;
 * - given up, its hands go up at once, and after `UP_MS` it looks at the
 *   answer, until the item changes.
 * The timers only pace the pose; nothing waits on them.
 */

import { useEffect, useRef, useState } from 'react'
import type { ShrugPose } from './shrugRig'

/** How long the bigger shrug lasts */
export const BIGGER_MS = 700
/** How long the hands stay up before it looks at the answer */
export const UP_MS = 450

export interface ShrugMoments {
  /** The item on screen: a new one starts at the shrug */
  itemKey: string | null
  /** The item has stalled (the focus light's cue) */
  stalled: boolean
  /** The item was given up */
  gaveUp: boolean
}

export function useShrugMoments({ itemKey, stalled, gaveUp }: ShrugMoments): ShrugPose {
  const [moment, setMoment] = useState<{ key: string | null; pose: ShrugPose }>({
    key: itemKey,
    pose: 'shrug',
  })
  const biggerOf = useRef<string | null>(null)
  const backTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (backTimer.current !== null) clearTimeout(backTimer.current)
    },
    []
  )

  // The stall: bigger once per item, then back (the cue's end, a key
  // pressed, does not cut the bigger shrug short)
  useEffect(() => {
    if (!stalled || gaveUp || itemKey === null || biggerOf.current === itemKey) return
    biggerOf.current = itemKey
    setMoment({ key: itemKey, pose: 'bigger' })
    if (backTimer.current !== null) clearTimeout(backTimer.current)
    backTimer.current = setTimeout(() => {
      backTimer.current = null
      setMoment((m) => (m.key === itemKey && m.pose === 'bigger' ? { ...m, pose: 'shrug' } : m))
    }, BIGGER_MS)
  }, [stalled, gaveUp, itemKey])

  // Given up: up at once, then a look at the answer
  useEffect(() => {
    if (!gaveUp) return
    setMoment({ key: itemKey, pose: 'up' })
    const timer = setTimeout(() => setMoment({ key: itemKey, pose: 'look' }), UP_MS)
    return () => clearTimeout(timer)
  }, [gaveUp, itemKey])

  // A pose belongs to its item; a new one starts at the shrug (given up: up
  // from the first render, before the effect runs)
  if (moment.key !== itemKey) return gaveUp ? 'up' : 'shrug'
  if (gaveUp && moment.pose !== 'look') return 'up'
  return moment.pose
}
