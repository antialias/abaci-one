/**
 * When the session will finish, as a time of day (A45): the bar's one still
 * element in the mood box's old place. A good estimate barely moves, which is
 * the point of a time of day rather than minutes left.
 *
 * For each part with problems left: the count × that part's time per problem
 * (this session's mean for the part's presentation once it has three tries,
 * else the plan's `avgTimePerProblemSeconds`, else 10 s), plus the right
 * answer's pause before the next problem; plus the planned length of every
 * game break still ahead. Anchored to when the problem on screen started, so
 * it does not creep while the kid works.
 */

import { breakAfterPart } from '@/db/schema/session-plan-helpers'
import type { SessionPart, SessionPlan } from '@/db/schema/session-plans'
import type { SessionReport } from '@/lib/curriculum/session-report'
import { type LightTry, presentationOfPart } from './lightOf'

export const FINISH_TIME = {
  /** A presentation's mean is used once it has this many tries */
  minTries: 3,
  /** With neither a mean nor the plan's own figure */
  defaultPerProblemMs: 10_000,
  /** The right answer's pause before the next problem (the shell's 500 ms) */
  betweenProblemsMs: 500,
  /** The shown time moves only for a change of at least this */
  minChangeMs: 60_000,
} as const

export interface PartLeft {
  presentation: string
  /** Problems left in the part, the one on screen included */
  remaining: number
}

export interface FinishInput {
  /** When the problem on screen started, paused time left out (epoch ms) */
  anchorMs: number
  partsLeft: readonly PartLeft[]
  /** The session's counted tries (for each presentation's mean) */
  tries: readonly LightTry[]
  /** The plan's own figure, when it has one */
  planSecondsPerProblem?: number | null
  /** The planned length of the game breaks still ahead */
  breaksAheadMs: number
}

/** Each presentation's time per problem, from this session's tries */
export function perProblemMsOf(
  presentation: string,
  tries: readonly LightTry[],
  planSecondsPerProblem?: number | null
): number {
  const times = tries.filter((t) => t.presentation === presentation).map((t) => t.responseTimeMs)
  if (times.length >= FINISH_TIME.minTries) {
    return times.reduce((sum, ms) => sum + ms, 0) / times.length
  }
  if (planSecondsPerProblem && planSecondsPerProblem > 0) return planSecondsPerProblem * 1000
  return FINISH_TIME.defaultPerProblemMs
}

/** The estimated finish (epoch ms, not rounded) */
export function finishTimeOf(input: FinishInput): number {
  let ms = input.breaksAheadMs
  for (const part of input.partsLeft) {
    if (part.remaining <= 0) continue
    const per = perProblemMsOf(part.presentation, input.tries, input.planSecondsPerProblem)
    ms += part.remaining * (per + FINISH_TIME.betweenProblemsMs)
  }
  return input.anchorMs + ms
}

/** To the minute */
export function roundToMinute(ms: number): number {
  return Math.round(ms / 60_000) * 60_000
}

/**
 * The time to show: the new estimate, rounded to the minute, only when it
 * differs from the one shown by a minute or more (else the one shown).
 */
export function nextShownFinish(shown: number | null, estimate: number): number {
  const rounded = roundToMinute(estimate)
  if (shown === null) return rounded
  return Math.abs(rounded - shown) >= FINISH_TIME.minChangeMs ? rounded : shown
}

/**
 * The parts with problems left, from the session report (each part's planned
 * items less the ones attempted), from the part the kid is in.
 */
export function partsLeftOf(
  parts: readonly SessionPart[],
  report: Pick<SessionReport, 'parts' | 'position'>,
  currentPartIndex: number
): PartLeft[] {
  const segment = report.position?.segment
  const from =
    segment?.kind === 'part'
      ? segment.partIndex
      : segment?.kind === 'break'
        ? segment.afterPartIndex + 1
        : currentPartIndex
  return report.parts
    .filter((row) => row.partIndex >= from)
    .map((row) => ({
      presentation: presentationOfPart(parts[row.partIndex]),
      remaining: Math.max(0, row.plannedProblems - row.problems),
    }))
}

/** The planned length of the game breaks still ahead of the part the kid is in */
export function breaksAheadMsOf(
  plan: Pick<SessionPlan, 'gameBreakSettings' | 'parts'>,
  currentPartIndex: number
): number {
  const minutes = plan.gameBreakSettings?.maxDurationMinutes
  if (!minutes || minutes <= 0) return 0
  let count = 0
  for (let i = currentPartIndex; i < plan.parts.length - 1; i++) {
    if (breakAfterPart(plan, i)) count++
  }
  return count * minutes * 60_000
}

/** The time of day, hour and minutes in the device's locale, without AM/PM */
export function formatFinishTime(ms: number, locale?: string): string {
  const parts = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).formatToParts(
    new Date(ms)
  )
  return parts
    .filter((p) => p.type !== 'dayPeriod')
    .map((p) => p.value)
    .join('')
    .trim()
}
