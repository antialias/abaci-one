/**
 * Divide's ladder (multiply-divide §5 L3): the shared leaf's ten levels
 * (`parts/soroban/levels.ts`), read here by level, and the idle pause each
 * level's pace gives (§10). Pure, client-safe.
 */

import { DIVIDE_LEVELS, type DivideLevel } from '../soroban/levels'

export { DIVIDE_LEVELS }

export const DIVIDE_STEPS = DIVIDE_LEVELS.length

/** The rods level 1 needs: fewer fit no level */
export const DIVIDE_MIN_RODS = DIVIDE_LEVELS[0].rodsFor

/** A level's row, clamped into the ladder (a level that is not a number is 1) */
export function divideLevel(level: number): DivideLevel {
  const n = Number.isFinite(level) ? Math.round(level) : 1
  return DIVIDE_LEVELS[Math.min(DIVIDE_STEPS, Math.max(1, n)) - 1]
}

/** The shortest idle pause (§10): 90 s */
const IDLE_FLOOR_MS = 90_000

/**
 * How long an item may sit untouched before the session pauses (§10):
 * `max(90 s, 3 × the level's secondsPerItem)`
 */
export const divideIdleMs = (level: number): number =>
  Math.max(IDLE_FLOOR_MS, 3 * divideLevel(level).secondsPerItem * 1000)
