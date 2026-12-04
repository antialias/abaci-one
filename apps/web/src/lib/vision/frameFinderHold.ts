/**
 * When the phone uses the frame finder's corners (Gitea #62): it finds the frame while the abacus
 * is in clear view and holds that frame until the abacus moves, so a hand coming in later doesn't
 * lose it.
 *
 * The finder's weak spot is a hidden corner: it still places the corners it can see, but guesses
 * the hidden ones. So one or two corners disagreeing is read as a hand, not a move. Two corners
 * that still agree are enough to show that an abacus lying on a table hasn't moved. A hand over
 * one side hides two corners, and the hold has to survive that (Gitea #71: with both left-hand
 * corners hidden, the drawings show the two visible corners right in 11 of 12 pictures and the
 * hidden ones off). The hold moves only when three or more corners have moved the same way in
 * two results in a row.
 *
 * Pure: every step takes the state and returns the next one. Times are the caller's clock (ms).
 * The constants are judgement, not tuned on any picture.
 */

import type { QuadCorners } from '@/types/vision'

/** Two corners agree when they are within this share of the abacus's width. */
export const AGREE_SHARE = 0.02
/** The hold is dropped after this long without a confident result that supports it. */
export const HOLD_FOR_MS = 3000

export interface FinderReading {
  corners: QuadCorners
  /** "Abacus here", 0-1 */
  here: number
  /** When the frame it looked at was taken (ms) */
  t: number
}

export interface HoldState {
  /** The corners in use, or null */
  held: QuadCorners | null
  /** Last time a confident result supported the hold */
  supportedAt: number
  /** The previous confident result, when it is a step towards taking or moving the hold */
  pending: QuadCorners | null
}

export type HoldDecision =
  /** Not confident: nothing changes, the streak starts again */
  | 'unsure'
  /** No hold; a first confident result (or one that disagrees with the last) */
  | 'wait'
  /** No hold; two confident results in a row agree: held */
  | 'take'
  /** Every corner agrees with the hold: it follows the new corners */
  | 'refresh'
  /** One or two corners disagree (most likely a hand): the hold stays as it was */
  | 'keep'
  /** Three or more disagree, once: the abacus may have moved */
  | 'moving'
  /** Three or more disagreed in two results in a row, the same way: held where it is now */
  | 'move'

export interface HoldStep {
  state: HoldState
  decision: HoldDecision
  /** The hold had gone HOLD_FOR_MS without support and was dropped before this result */
  dropped: boolean
}

export const NO_HOLD: HoldState = { held: null, supportedAt: 0, pending: null }

const KEYS = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'] as const

/** The abacus's width in the picture: the mean of its top and bottom edges. */
export function quadWidth(q: QuadCorners): number {
  const top = Math.hypot(q.topRight.x - q.topLeft.x, q.topRight.y - q.topLeft.y)
  const bottom = Math.hypot(q.bottomRight.x - q.bottomLeft.x, q.bottomRight.y - q.bottomLeft.y)
  return (top + bottom) / 2
}

/** How many corners of `b` are further from those of `a` than AGREE_SHARE of a's width. */
export function cornersOff(a: QuadCorners, b: QuadCorners): number {
  const limit = AGREE_SHARE * quadWidth(a)
  // A corner that isn't a finite number counts as off, never as agreeing
  return KEYS.filter((k) => !(Math.hypot(a[k].x - b[k].x, a[k].y - b[k].y) <= limit)).length
}

/** Drop a hold that has gone HOLD_FOR_MS without support (also called on frames with no result). */
export function expireHold(state: HoldState, now: number): { state: HoldState; dropped: boolean } {
  if (state.held && now - state.supportedAt > HOLD_FOR_MS) return { state: NO_HOLD, dropped: true }
  return { state, dropped: false }
}

/** One finder result in; the next state and what was decided. */
export function stepHold(state: HoldState, reading: FinderReading, threshold: number): HoldStep {
  const { state: s, dropped } = expireHold(state, reading.t)
  const step = (next: HoldState, decision: HoldDecision): HoldStep => ({
    state: next,
    decision,
    dropped,
  })
  const q = reading.corners

  const finite = KEYS.every((k) => Number.isFinite(q[k].x) && Number.isFinite(q[k].y))
  if (!(reading.here >= threshold) || !finite) return step({ ...s, pending: null }, 'unsure')

  if (!s.held) {
    if (s.pending && cornersOff(s.pending, q) === 0) {
      return step({ held: q, supportedAt: reading.t, pending: null }, 'take')
    }
    return step({ ...s, pending: q }, 'wait')
  }

  const off = cornersOff(s.held, q)
  if (off === 0) {
    return step({ held: q, supportedAt: reading.t, pending: null }, 'refresh')
  }
  if (off <= 2) {
    return step({ ...s, supportedAt: reading.t, pending: null }, 'keep')
  }
  // Three or four corners moved: twice in a row, and the same way, before the hold follows
  if (s.pending && cornersOff(s.pending, q) <= 1) {
    return step({ held: q, supportedAt: reading.t, pending: null }, 'move')
  }
  return step({ ...s, pending: q }, 'moving')
}
