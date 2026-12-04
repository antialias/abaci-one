/**
 * When the phone uses the frame finder's corners (Gitea #62): it finds the frame while the abacus
 * is in clear view and holds that frame until the abacus moves, so a hand coming in later doesn't
 * lose it.
 *
 * The finder's weak spot is a hidden corner: it still places the corners it can see, but guesses
 * the hidden ones. A hand over one side hides two corners, and the hold has to survive that
 * (Gitea #71: with both left-hand corners hidden, the drawings show the two visible corners right
 * in 11 of 12 pictures and the hidden ones off).
 *
 * - One corner off is read as a hand, and counts as support.
 * - Two corners off is either a hand or a real move that leaves two corners nearly in place (the
 *   abacus turned about one end). They are told apart by shape: a moved abacus is the held frame
 *   turned, shifted or scaled as a whole, and guessed corners are not. A move is followed after
 *   two results in a row; a hand keeps the hold, but only for KEEP_UNCONFIRMED_MS after three or
 *   more corners last agreed, so a frame taken wrong, or an abacus tilted up by one edge, is
 *   dropped in the end and found again.
 * - Three or more corners off is a move, followed after two results in a row that agree.
 *
 * Pure: every step takes the state and returns the next one. Times are the caller's clock (ms).
 * The constants are judgement, not tuned on any picture.
 */

import type { QuadCorners } from '@/types/vision'

/** Two corners agree when they are within this share of the abacus's width. */
export const AGREE_SHARE = 0.02
/** The hold is dropped after this long without a confident result that supports it. */
export const HOLD_FOR_MS = 3000
/** Two corners off fit the held frame moved as a whole when every corner is within this share. */
export const RIGID_SHARE = 0.01
/** Two corners off support the hold for at most this long after three or more corners agreed. */
export const KEEP_UNCONFIRMED_MS = 10000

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
  /** Last time three or more corners agreed with the hold (or it was taken or moved) */
  confirmedAt: number
  /** Where the last confident result says the frame is, when it is a step towards taking or moving */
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
  /** One or two corners disagree, most likely a hand: the hold stays as it was */
  | 'keep'
  /** Two corners have disagreed for longer than KEEP_UNCONFIRMED_MS: the hold stays, unsupported */
  | 'doubt'
  /** The abacus has moved, once: the hold stays until the next result says the same */
  | 'moving'
  /** The abacus moved, in two results in a row: held where it is now */
  | 'move'

export interface HoldStep {
  state: HoldState
  decision: HoldDecision
  /** The hold had gone HOLD_FOR_MS without support and was dropped before this result */
  dropped: boolean
}

export const NO_HOLD: HoldState = { held: null, supportedAt: 0, confirmedAt: 0, pending: null }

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

/**
 * The held frame turned, shifted and scaled as a whole to best match `q` (least squares), and how
 * far the worst corner of `q` is from it, as a share of the held width.
 */
export function fitMoved(held: QuadCorners, q: QuadCorners): { moved: QuadCorners; worst: number } {
  const n = KEYS.length
  let pcx = 0
  let pcy = 0
  let qcx = 0
  let qcy = 0
  for (const k of KEYS) {
    pcx += held[k].x / n
    pcy += held[k].y / n
    qcx += q[k].x / n
    qcy += q[k].y / n
  }
  // z' = a z + b over complex numbers: a = sum(conj(p) q) / sum(|p|^2), centred
  let re = 0
  let im = 0
  let norm = 0
  for (const k of KEYS) {
    const px = held[k].x - pcx
    const py = held[k].y - pcy
    const qx = q[k].x - qcx
    const qy = q[k].y - qcy
    re += px * qx + py * qy
    im += px * qy - py * qx
    norm += px * px + py * py
  }
  const ar = norm > 0 ? re / norm : 1
  const ai = norm > 0 ? im / norm : 0
  const moved = {} as QuadCorners
  let worst = 0
  for (const k of KEYS) {
    const px = held[k].x - pcx
    const py = held[k].y - pcy
    const x = qcx + ar * px - ai * py
    const y = qcy + ai * px + ar * py
    moved[k] = { x, y }
    worst = Math.max(worst, Math.hypot(q[k].x - x, q[k].y - y))
  }
  const width = quadWidth(held)
  return { moved, worst: width > 0 ? worst / width : Number.POSITIVE_INFINITY }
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
  const t = reading.t

  const finite = KEYS.every((k) => Number.isFinite(q[k].x) && Number.isFinite(q[k].y))
  if (!(reading.here >= threshold) || !finite) return step({ ...s, pending: null }, 'unsure')

  if (!s.held) {
    if (s.pending && cornersOff(s.pending, q) === 0) {
      return step({ held: q, supportedAt: t, confirmedAt: t, pending: null }, 'take')
    }
    return step({ ...s, pending: q }, 'wait')
  }

  // Where the abacus now is, if it has moved; followed when the result before said the same
  const moveTo = (to: QuadCorners): HoldStep => {
    if (s.pending && cornersOff(s.pending, to) <= 1) {
      return step({ held: to, supportedAt: t, confirmedAt: t, pending: null }, 'move')
    }
    return step({ ...s, pending: to }, 'moving')
  }

  const off = cornersOff(s.held, q)
  if (off === 0) {
    return step({ held: q, supportedAt: t, confirmedAt: t, pending: null }, 'refresh')
  }
  if (off === 1) {
    return step({ ...s, supportedAt: t, confirmedAt: t, pending: null }, 'keep')
  }
  if (off === 2) {
    const fit = fitMoved(s.held, q)
    // The held frame moved as a whole: follow it, keeping its shape
    if (fit.worst <= RIGID_SHARE) return moveTo(fit.moved)
    // A hand over two corners: kept, for a while
    if (t - s.confirmedAt <= KEEP_UNCONFIRMED_MS) {
      return step({ ...s, supportedAt: t, pending: null }, 'keep')
    }
    return step({ ...s, pending: null }, 'doubt')
  }
  // Three or four corners moved: twice in a row, and the same way, before the hold follows
  return moveTo(q)
}
