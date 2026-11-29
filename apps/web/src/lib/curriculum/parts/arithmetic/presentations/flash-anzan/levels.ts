/**
 * Flash's ladder (practice-kinds A28.8): nine steps of (numbers, seconds
 * each). The level sets every problem's term count and the part's
 * `perTermMs`; labels are the copy deck's C52. Pure, client-safe.
 */

export interface FlashLevel {
  level: number
  /** Terms in every problem at this level */
  terms: number
  /** How long each term's interval lasts (it shows for 80 %, then blank) */
  perTermMs: number
  label: string
}

const STEPS: readonly (readonly [number, number])[] = [
  [2, 1500],
  [3, 1500],
  [3, 1000],
  [5, 1500],
  [5, 1000],
  [7, 1500],
  [7, 1000],
  [5, 700],
  [7, 700],
]

/** C52: `1 second` at 1.0; `1.5 seconds`; `0.7 seconds` */
function secondsLabel(ms: number): string {
  return ms === 1000 ? '1 second' : `${ms / 1000} seconds`
}

export const FLASH_LEVELS: readonly FlashLevel[] = STEPS.map(([terms, perTermMs], i) => ({
  level: i + 1,
  terms,
  perTermMs,
  label: `${terms} numbers, ${secondsLabel(perTermMs)} each`,
}))

export const FLASH_STEPS = FLASH_LEVELS.length

/** A level's step, clamped to the ladder */
export function flashLevel(level: number): FlashLevel {
  const i = Math.min(FLASH_STEPS, Math.max(1, Math.round(level))) - 1
  return FLASH_LEVELS[i]
}

/** The seconds answering takes, on top of watching the flash */
export const ANSWER_SECONDS = 6

/** Seconds one item takes at a level: the flash, then the answer (sizes the part) */
export function flashSecondsPerItem(level: number): number {
  const { terms, perTermMs } = flashLevel(level)
  return (terms * perTermMs) / 1000 + ANSWER_SECONDS
}
