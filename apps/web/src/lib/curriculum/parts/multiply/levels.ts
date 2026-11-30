/**
 * Multiply's ladder (multiply-divide §5 L2): eight steps in the ministry's
 * order, rod-monotone (D7). The ladder itself is the shared leaf's
 * (`parts/soroban/levels.ts`, D13); this is the kind's view of it, and the
 * idle pause each level gives (§10). Pure, client-safe.
 */

import { MULTIPLY_LEVELS, type MultiplyLevel } from '../soroban/levels'

export { MULTIPLY_LEVELS }

export const MULTIPLY_STEPS = MULTIPLY_LEVELS.length

/** A level's step, clamped to the ladder (a non-number is level 1) */
export function multiplyLevel(level: number): MultiplyLevel {
  const n = Number.isFinite(level) ? Math.round(level) : 1
  return MULTIPLY_LEVELS[Math.min(MULTIPLY_STEPS, Math.max(1, n)) - 1]
}

/** The shortest idle pause (§10): 90 s */
const IDLE_FLOOR_MS = 90_000

/**
 * The kind's own idle pause (§10): `max(90 s, 3 × the level's
 * secondsPerItem)` with no key, box tap or help step while the item shows
 */
export const idlePauseMsOf = (level: number): number =>
  Math.max(IDLE_FLOOR_MS, 3 * multiplyLevel(level).secondsPerItem * 1000)
