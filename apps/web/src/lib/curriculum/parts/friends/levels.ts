/**
 * Friends of 5 and 10's ladder (A28.8, A34.1): three steps, no clock, then
 * 5 seconds a fact, then 3. Labels are the copy deck's C55. Pure, client-safe.
 */

export interface FriendsLevel {
  level: number
  /** The clock: time up after this long showing; absent = no clock */
  limitMs?: number
  /** The estimate's pace and the part's item count (A34.1 "A part") */
  secondsPerItem: number
  label: string
}

export const FRIENDS_LEVELS: readonly FriendsLevel[] = [
  { level: 1, secondsPerItem: 5, label: 'No clock' },
  { level: 2, limitMs: 5000, secondsPerItem: 5, label: '5 seconds each' },
  { level: 3, limitMs: 3000, secondsPerItem: 4, label: '3 seconds each' },
]

export const FRIENDS_STEPS = FRIENDS_LEVELS.length

/** A level's step, clamped to the ladder */
export function friendsLevel(level: number): FriendsLevel {
  const i = Math.min(FRIENDS_STEPS, Math.max(1, Math.round(level))) - 1
  return FRIENDS_LEVELS[i]
}
