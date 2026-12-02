/**
 * Read the abacus's ladder (A28.8, A38.3): nine steps, by columns, then the
 * beads hidden after a time that shortens by half a second a step, from 3
 * seconds to 1. Labels are the copy deck's C51. Pure, client-safe.
 *
 * A level is a place on this list: a stored level means the step that holds
 * that place now. Until 2026-12-02 the list ended `…, 2 seconds, 1 second`
 * (levels 5 and 6); a session recorded at 5 or 6 before then ran at those
 * times.
 */

export interface ReadAbacusLevel {
  level: number
  columns: number
  /** The picture hides this long after it is shown; absent = it stays */
  hideAfterMs?: number
  label: string
}

export const READ_ABACUS_LEVELS: readonly ReadAbacusLevel[] = [
  { level: 1, columns: 1, label: '1 column' },
  { level: 2, columns: 2, label: '2 columns' },
  { level: 3, columns: 3, label: '3 columns' },
  { level: 4, columns: 4, label: '4 columns' },
  { level: 5, columns: 4, hideAfterMs: 3000, label: '4 columns, hidden after 3 seconds' },
  { level: 6, columns: 4, hideAfterMs: 2500, label: '4 columns, hidden after 2.5 seconds' },
  { level: 7, columns: 4, hideAfterMs: 2000, label: '4 columns, hidden after 2 seconds' },
  { level: 8, columns: 4, hideAfterMs: 1500, label: '4 columns, hidden after 1.5 seconds' },
  { level: 9, columns: 4, hideAfterMs: 1000, label: '4 columns, hidden after 1 second' },
]

export const READ_ABACUS_STEPS = READ_ABACUS_LEVELS.length

/** A level's step, clamped to the ladder */
export function readAbacusLevel(level: number): ReadAbacusLevel {
  const i = Math.min(READ_ABACUS_STEPS, Math.max(1, Math.round(level))) - 1
  return READ_ABACUS_LEVELS[i]
}
