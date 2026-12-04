/**
 * Keeps the phone's column count steady over frames (Gitea #68).
 *
 * The counter runs off the detection loop, one run at a time, on a frame and the quad found in it.
 * A count is a kind and a number of columns (a Studio abacus's 7 is not a soroban's 7); with a
 * soroban come its rods, as shares of the quad's width, taken from the latest run that agreed.
 * A count is taken, or changed, only when two runs in a row agree on it. "Not sure" leaves the
 * count as it is while the abacus stays where it was counted (a hand over it makes the counter
 * unsure without changing the abacus); once the quad has moved away from there, two "not sure"
 * runs in a row drop the count, and the laptop's setting stands again. The caller drops it at
 * once (NO_COUNT) when it has no quad at all.
 *
 * It recounts at most every COUNT_GAP_MS while it has no settled count or the quad has moved,
 * and every RECOUNT_MS once settled, so a different abacus put in the same place is noticed.
 *
 * Pure: every step takes the state and returns the next one. Times are the caller's clock (ms).
 * The constants are judgement, not tuned on any picture.
 */

import type { QuadCorners } from '@/types/vision'
import type { AbacusKind, RodRow } from './columnCounter'
import { quadWidth } from './frameFinderHold'

/** The quad has moved when a corner is further than this share of its width from where it was */
export const MOVED_SHARE = 0.1
/** Between runs while unsettled, ms */
export const COUNT_GAP_MS = 300
/** Between runs while settled, ms */
export const RECOUNT_MS = 2000

/** What one sure run counted */
export interface Counted {
  kind: AbacusKind
  count: number
  /** The rods, as shares of the quad's width (from the run that counted them) */
  row: RodRow | null
}

const same = (a: Counted | null, b: Counted) =>
  a !== null && a.kind === b.kind && a.count === b.count

export interface CountHold {
  /** The count in use, or null (the laptop's setting) */
  count: Counted | null
  /** Where the quad was when `count` was last supported */
  at: QuadCorners | null
  /** A count seen once, waiting for the next run to agree */
  pending: Counted | null
  /** "Not sure" runs in a row since the quad moved away from `at` */
  unsure: number
  /** When the last run started, or null before the first */
  ranAt: number | null
}

export const NO_COUNT: CountHold = { count: null, at: null, pending: null, unsure: 0, ranAt: null }

const CORNERS = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'] as const

/** True when any corner of `b` is further than MOVED_SHARE of `a`'s width from `a`'s */
export function quadMoved(a: QuadCorners | null, b: QuadCorners): boolean {
  if (!a) return true
  const limit = MOVED_SHARE * Math.max(quadWidth(a), 1)
  return CORNERS.some((k) => Math.hypot(b[k].x - a[k].x, b[k].y - a[k].y) > limit)
}

/** Whether to start a run now, on a frame with this quad (the caller runs one at a time) */
export function wantCount(hold: CountHold, quad: QuadCorners, now: number): boolean {
  if (hold.ranAt === null) return true
  const settled = hold.count !== null && hold.pending === null && !quadMoved(hold.at, quad)
  return now - hold.ranAt >= (settled ? RECOUNT_MS : COUNT_GAP_MS)
}

/** A run starts now */
export function startCount(hold: CountHold, now: number): CountHold {
  return { ...hold, ranAt: now }
}

/** A run's result (a count, or null: not sure) on a frame whose quad was `quad` */
export function stepCount(hold: CountHold, count: Counted | null, quad: QuadCorners): CountHold {
  if (count !== null) {
    if (same(hold.count, count) || same(hold.pending, count)) {
      return { ...hold, count, at: quad, pending: null, unsure: 0 }
    }
    return { ...hold, pending: count, unsure: 0 }
  }
  if (hold.count === null || !quadMoved(hold.at, quad)) return { ...hold, pending: null, unsure: 0 }
  const unsure = hold.unsure + 1
  if (unsure >= 2) return { ...NO_COUNT, ranAt: hold.ranAt }
  return { ...hold, pending: null, unsure }
}
