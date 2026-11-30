/**
 * Times tables' ladder (multiply-divide L1, A28.8): seven steps, the tables
 * two at a time, then all of them, then all against a clock of 5 seconds a
 * line, then 3. Labels are the copy deck's TT3. Pure, client-safe.
 */

export interface TimesTablesLevel {
  level: number
  /** The tables the level draws its lines from (each times 2 to 9, both orders) */
  tables: readonly number[]
  /** The clock: time up after this long showing; absent = no clock */
  limitMs?: number
  /** The estimate's pace and the part's item count (§6.4) */
  secondsPerItem: number
  label: string
}

const ALL = [2, 3, 4, 5, 6, 7, 8, 9] as const

export const TIMES_TABLES_LEVELS: readonly TimesTablesLevel[] = [
  { level: 1, tables: [2, 5], secondsPerItem: 6, label: '2s and 5s' },
  { level: 2, tables: [3, 4], secondsPerItem: 6, label: '3s and 4s' },
  { level: 3, tables: [6, 7], secondsPerItem: 6, label: '6s and 7s' },
  { level: 4, tables: [8, 9], secondsPerItem: 6, label: '8s and 9s' },
  { level: 5, tables: ALL, secondsPerItem: 6, label: 'All tables' },
  {
    level: 6,
    tables: ALL,
    limitMs: 5000,
    secondsPerItem: 6,
    label: 'All tables, 5 seconds each',
  },
  {
    level: 7,
    tables: ALL,
    limitMs: 3000,
    secondsPerItem: 5,
    label: 'All tables, 3 seconds each',
  },
]

export const TIMES_TABLES_STEPS = TIMES_TABLES_LEVELS.length

/** A level's step, clamped to the ladder (a level that is not a number is 1) */
export function timesTablesLevel(level: number): TimesTablesLevel {
  const n = Number.isFinite(level) ? Math.round(level) : 1
  return TIMES_TABLES_LEVELS[Math.min(TIMES_TABLES_STEPS, Math.max(1, n)) - 1]
}
