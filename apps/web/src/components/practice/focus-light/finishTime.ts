/**
 * When the session will finish, as a time of day (A45): the bar's one still
 * element in the mood box's old place. A good estimate barely moves, which is
 * the point of a time of day rather than minutes left.
 *
 * For each part with work left: its problems not yet tried plus the retries
 * it already owes (wrong tries queued for a retry round, and the running
 * round's items left, the one on screen included), × that part's time per
 * problem (this session's mean for the part's presentation once it has three
 * tries, else the plan's `avgTimePerProblemSeconds`, else 10 s) plus the pause
 * after an answer (500 ms after a right one, 1500 ms after a wrong one,
 * weighted by this session's share of each; 500 ms with no tries yet); plus
 * the part change's fixed screen before each part ahead; plus every game
 * break still ahead at the plan's longest length. Anchored to when the
 * problem on screen started, so it does not creep while the kid works; not
 * worked out during a break, so a running break does not move it.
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
  /** The pause after a right answer before the next problem (the shell's 500 ms) */
  afterRightMs: 500,
  /** The pause after a wrong answer (the shell's 1500 ms) */
  afterWrongMs: 1500,
  /** The shown time moves only for a change of at least this */
  minChangeMs: 60_000,
} as const

export interface PartLeft {
  presentation: string
  /** Problems left in the part, the one on screen included, retries owed included */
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
  /** The fixed length of the screen between two parts (0: none) */
  partChangeMs?: number
}

/** The pause after an answer: right's and wrong's, by this session's share of each */
export function afterAnswerMsOf(tries: readonly Pick<LightTry, 'isCorrect'>[]): number {
  if (tries.length === 0) return FINISH_TIME.afterRightMs
  const wrong = tries.filter((t) => !t.isCorrect).length / tries.length
  return FINISH_TIME.afterRightMs * (1 - wrong) + FINISH_TIME.afterWrongMs * wrong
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
  const after = afterAnswerMsOf(input.tries)
  let partsWithWork = 0
  for (const part of input.partsLeft) {
    if (part.remaining <= 0) continue
    partsWithWork++
    const per = perProblemMsOf(part.presentation, input.tries, input.planSecondsPerProblem)
    ms += part.remaining * (per + after)
  }
  ms += Math.max(0, partsWithWork - 1) * (input.partChangeMs ?? 0)
  return input.anchorMs + ms
}

/** To the minute */
export function roundToMinute(ms: number): number {
  return Math.round(ms / 60_000) * 60_000
}

/**
 * The time to show: the one shown stays until the new estimate (not rounded)
 * is a minute or more away from it; then the estimate, rounded to the minute.
 * An estimate that wobbles about a half minute never flips the minute.
 */
export function nextShownFinish(shown: number | null, estimate: number): number {
  if (shown === null) return roundToMinute(estimate)
  return Math.abs(estimate - shown) >= FINISH_TIME.minChangeMs ? roundToMinute(estimate) : shown
}

/**
 * The retries a part already owes, from its retry-rounds state (the shared
 * cursor's stored fields): the wrong tries queued for the next round, and
 * the running round's items not yet answered, the one on screen included.
 * Items a do-over redeemed are skipped, as the cursor skips them. A part
 * without that state owes none.
 */
export function retriesOwedOf(state: unknown): number {
  const retry = (state as { retry?: unknown } | null | undefined)?.retry as
    | {
        pendingRetries?: { originalSlotIndex: number }[]
        currentEpochItems?: { originalSlotIndex: number }[]
        currentRetryIndex?: number
        redeemedSlots?: number[]
      }
    | undefined
  if (!retry || typeof retry !== 'object') return 0
  const redeemed = new Set(retry.redeemedSlots ?? [])
  const open = (queue: { originalSlotIndex: number }[] | undefined, from: number) =>
    (queue ?? []).slice(Math.max(0, from)).filter((q) => !redeemed.has(q.originalSlotIndex)).length
  return open(retry.currentEpochItems, retry.currentRetryIndex ?? 0) + open(retry.pendingRetries, 0)
}

/**
 * The parts with work left, from the session report (each part's planned
 * items less the ones attempted) and the retries each owes, from the part
 * the kid is in.
 */
export function partsLeftOf(
  parts: readonly SessionPart[],
  report: Pick<SessionReport, 'parts' | 'position'>,
  currentPartIndex: number,
  retriesOwed: (partIndex: number) => number = () => 0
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
      remaining: Math.max(0, row.plannedProblems - row.problems) + retriesOwed(row.partIndex),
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
