/**
 * Listening's ladder (practice-kinds A36): eight steps, 2, 3, 5 and 7
 * numbers, each first `slowly` (1.2 s after each spoken number) then
 * `quickly` (0.5 s). The gap is counted from the end of the spoken word.
 * `perTermMs` = 900 + gap is the estimate of one number's share of an item
 * (the word, about 0.9 s with a two-clip number, then the gap): it sizes the
 * part and lets `itemTimeMsOf` time a Listening item. Labels are C59. Pure,
 * client-safe.
 */

export type ListeningPace = 'slowly' | 'quickly'

export interface ListeningLevel {
  level: number
  /** Numbers spoken in every problem at this level */
  terms: number
  pace: ListeningPace
  /** Silence after each spoken word, ms */
  gapMs: number
  /** One number's estimated share of the item: the word, then the gap */
  perTermMs: number
  label: string
}

/** The word's own share of `perTermMs` (A36) */
export const WORD_MS = 900

const GAP_MS: Record<ListeningPace, number> = { slowly: 1200, quickly: 500 }

const STEPS: readonly (readonly [number, ListeningPace])[] = [
  [2, 'slowly'],
  [2, 'quickly'],
  [3, 'slowly'],
  [3, 'quickly'],
  [5, 'slowly'],
  [5, 'quickly'],
  [7, 'slowly'],
  [7, 'quickly'],
]

export const LISTENING_LEVELS: readonly ListeningLevel[] = STEPS.map(([terms, pace], i) => ({
  level: i + 1,
  terms,
  pace,
  gapMs: GAP_MS[pace],
  perTermMs: WORD_MS + GAP_MS[pace],
  // C59
  label: `${terms} numbers, ${pace}`,
}))

export const LISTENING_STEPS = LISTENING_LEVELS.length

/** A level's step, clamped to the ladder */
export function listeningLevel(level: number): ListeningLevel {
  const i = Math.min(LISTENING_STEPS, Math.max(1, Math.round(level))) - 1
  return LISTENING_LEVELS[i]
}

/** The seconds answering takes, on top of hearing the numbers (as Flash's) */
export const ANSWER_SECONDS = 6

/** Seconds one item takes at a level: numbers × `perTermMs`, then the answer (sizes the part) */
export function listeningSecondsPerItem(level: number): number {
  const { terms, perTermMs } = listeningLevel(level)
  return (terms * perTermMs) / 1000 + ANSWER_SECONDS
}
