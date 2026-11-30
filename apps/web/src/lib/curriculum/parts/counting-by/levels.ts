/**
 * Counting by's ladder (counting by CB4): ten levels on the shared rule.
 * Levels 1–6 keep adding (or taking away) one step; 7–10 are the schools'
 * running sum 1 + 2 + 3 + …, checked at every tenth number. Labels are the
 * copy deck's C77. Pure, client-safe.
 */

import type { Direction } from './content'

export interface CountingLevel {
  level: number
  shape: 'same' | 'running'
  direction: Direction
  /** The steps a `same` chain draws from (levels 1–6) */
  steps: readonly number[]
  /** The start value's range (up), or the start's range for a down chain */
  start: readonly [number, number]
  /** Additions per stretch, inclusive (a running level's stretch is always 10) */
  additions: readonly [number, number]
  /**
   * Most stretches one run of the level holds (a running level's
   * checkpoints); a part wanting more starts another run
   */
  maxPerRun: number
  /** The pace with fewer than three clean stretches of history (CB5.2) */
  defaultSecondsPerAddition: number
  label: string
}

const SAME_MAX_PER_RUN = 12

export const COUNTING_LEVELS: readonly CountingLevel[] = [
  {
    level: 1,
    shape: 'same',
    direction: 'up',
    steps: [1, 10],
    start: [0, 9],
    additions: [4, 6],
    maxPerRun: SAME_MAX_PER_RUN,
    defaultSecondsPerAddition: 6,
    label: 'By 1s and 10s',
  },
  {
    level: 2,
    shape: 'same',
    direction: 'up',
    steps: [2, 5],
    start: [0, 9],
    additions: [4, 6],
    maxPerRun: SAME_MAX_PER_RUN,
    defaultSecondsPerAddition: 6,
    label: 'By 2s and 5s',
  },
  {
    level: 3,
    shape: 'same',
    direction: 'up',
    steps: [3, 4],
    start: [0, 19],
    additions: [5, 7],
    maxPerRun: SAME_MAX_PER_RUN,
    defaultSecondsPerAddition: 7,
    label: 'By 3s and 4s',
  },
  {
    level: 4,
    shape: 'same',
    direction: 'up',
    steps: [6, 7, 8, 9],
    start: [0, 19],
    additions: [5, 7],
    maxPerRun: SAME_MAX_PER_RUN,
    defaultSecondsPerAddition: 7,
    label: 'By 6s to 9s',
  },
  {
    level: 5,
    shape: 'same',
    direction: 'down',
    steps: [2, 3, 4, 5],
    start: [30, 60],
    additions: [5, 7],
    maxPerRun: SAME_MAX_PER_RUN,
    defaultSecondsPerAddition: 7,
    label: 'Counting down',
  },
  {
    level: 6,
    shape: 'same',
    direction: 'down',
    steps: [6, 7, 8, 9],
    start: [50, 99],
    additions: [5, 7],
    maxPerRun: SAME_MAX_PER_RUN,
    defaultSecondsPerAddition: 7,
    label: 'Counting down, big steps',
  },
  {
    level: 7,
    shape: 'running',
    direction: 'up',
    steps: [],
    start: [0, 0],
    additions: [10, 10],
    maxPerRun: 1,
    defaultSecondsPerAddition: 5,
    label: 'Add 1 to 10',
  },
  {
    level: 8,
    shape: 'running',
    direction: 'down',
    steps: [],
    start: [55, 55],
    additions: [10, 10],
    maxPerRun: 1,
    defaultSecondsPerAddition: 5,
    label: 'Take 1 to 10 back',
  },
  {
    level: 9,
    shape: 'running',
    direction: 'up',
    steps: [],
    start: [0, 0],
    additions: [10, 10],
    maxPerRun: 4,
    defaultSecondsPerAddition: 5,
    label: 'Add 1 to 20 and on',
  },
  {
    level: 10,
    shape: 'running',
    direction: 'up',
    steps: [],
    start: [0, 0],
    additions: [10, 10],
    maxPerRun: 10,
    defaultSecondsPerAddition: 5,
    label: 'Add 1 to 100',
  },
]

export const COUNTING_STEPS = COUNTING_LEVELS.length

/** A level's row, clamped to the ladder; anything but a finite number reads as level 1 */
export function countingLevel(level: unknown): CountingLevel {
  if (typeof level !== 'number' || !Number.isFinite(level)) return COUNTING_LEVELS[0]
  const i = Math.min(COUNTING_STEPS, Math.max(1, Math.round(level))) - 1
  return COUNTING_LEVELS[i]
}

/** The additions a typical stretch of the level makes (the estimate's) */
export function typicalAdditions(row: CountingLevel): number {
  return (row.additions[0] + row.additions[1]) / 2
}

/** The check-in itself, in the estimate (CB4) */
export const CHECK_IN_SECONDS = 8

/** Seconds one stretch takes: additions × pace + the check-in (CB4, CB6.5) */
export function secondsPerStretch(row: CountingLevel, secondsPerAddition: number): number {
  return typicalAdditions(row) * secondsPerAddition + CHECK_IN_SECONDS
}
