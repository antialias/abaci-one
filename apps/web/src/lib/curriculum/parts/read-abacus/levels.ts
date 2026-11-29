/**
 * Read the abacus's ladder (A28.8): six steps, by columns, then the picture
 * hidden after a time. Labels are the copy deck's C51. Pure, client-safe.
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
  { level: 5, columns: 4, hideAfterMs: 2000, label: '4 columns, hidden after 2 seconds' },
  { level: 6, columns: 4, hideAfterMs: 1000, label: '4 columns, hidden after 1 second' },
]

export const READ_ABACUS_STEPS = READ_ABACUS_LEVELS.length

/** A level's step, clamped to the ladder */
export function readAbacusLevel(level: number): ReadAbacusLevel {
  const i = Math.min(READ_ABACUS_STEPS, Math.max(1, Math.round(level))) - 1
  return READ_ABACUS_LEVELS[i]
}
