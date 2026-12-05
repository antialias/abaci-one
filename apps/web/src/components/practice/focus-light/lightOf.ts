/**
 * The focus light's level (practice-kinds plan of record A45): a still light
 * around the problem, calm (0) to full (3), stepped by the session's tries.
 * Pure: the same tries in give the same level out, so a reload shows the
 * light it left.
 *
 * Each try is judged against the kid's own pace in this session: the mean
 * and spread of the earlier counted tries of the same presentation (the
 * spread taken as at least 15% of the mean). Fewer than three earlier tries:
 * no pace yet, and nothing counts as slow.
 *
 *   help used (right or wrong)              holds
 *   right, time ≤ mean + 1 sd, or no pace   +1 (max 3)
 *   right, slower, under the stall time     holds
 *   right or wrong, over the stall time     −1 (min 0)
 *   wrong                                   −1 (min 0)
 *
 * Stall time = clamp(mean + 2 sd, 10 s, 120 s); 30 s with no pace yet. A
 * try whose recorded time was capped as idle is tested against the stall
 * time by its raw time (what the screen's live stall saw); the pace keeps
 * the capped time.
 */

import { isCountedTry, isExcludedTry } from '@/db/schema/session-plan-helpers'
import type { SessionPart, SlotResult } from '@/db/schema/session-plans'
import { partPresentationLabelOf } from '@/lib/curriculum/parts/presentations'

/** Every number of the focus light, the stall cue and the reward (A45) */
export const FOCUS_LIGHT = {
  /** Calm 0 … full 3 */
  maxLevel: 3,
  /** Earlier tries of a presentation before it has a pace */
  minPaceTries: 3,
  /** The spread is taken as at least this share of the mean */
  minSdOfMean: 0.15,
  /** A right try within mean + this many sd steps the light up */
  goodPaceSd: 1,
  /** The stall time: mean + this many sd … */
  stallSd: 2,
  /** … clamped to these */
  stallMinMs: 10_000,
  stallMaxMs: 120_000,
  /** The stall time while a presentation has no pace yet */
  stallNoPaceMs: 30_000,
  /** The stall cue waits for this long without any input */
  stallQuietMs: 4_000,
  /** How long the reward's sparkle shows */
  sparkleMs: 450,
} as const

export type LightLevel = 0 | 1 | 2 | 3

/** What the light needs of a try */
export interface LightTry {
  isCorrect: boolean
  responseTimeMs: number
  /** The time the stall is tested against, when it is not `responseTimeMs` (an idle cap's raw time) */
  stallTestMs?: number
  hadHelp: boolean
  /** The presentation of the try's part (`partPresentationLabelOf(part).id`) */
  presentation: string
}

export interface Pace {
  meanMs: number
  sdMs: number
}

/** The kid's pace from these tries (one presentation's), or null below the minimum */
export function paceOf(times: readonly number[]): Pace | null {
  if (times.length < FOCUS_LIGHT.minPaceTries) return null
  const meanMs = times.reduce((sum, t) => sum + t, 0) / times.length
  const variance = times.reduce((sum, t) => sum + (t - meanMs) ** 2, 0) / (times.length - 1)
  const sdMs = Math.max(Math.sqrt(variance), meanMs * FOCUS_LIGHT.minSdOfMean)
  return { meanMs, sdMs }
}

/** The stall time for a pace (none yet: the fixed one) */
export function stallTimeOf(pace: Pace | null): number {
  if (!pace) return FOCUS_LIGHT.stallNoPaceMs
  const raw = pace.meanMs + FOCUS_LIGHT.stallSd * pace.sdMs
  return Math.min(FOCUS_LIGHT.stallMaxMs, Math.max(FOCUS_LIGHT.stallMinMs, raw))
}

/** A presentation's pace from all of these tries (for the problem on screen) */
export function paceFor(tries: readonly LightTry[], presentation: string): Pace | null {
  return paceOf(tries.filter((t) => t.presentation === presentation).map((t) => t.responseTimeMs))
}

/** One try's step: +1, 0 or −1 */
function stepOf(t: LightTry, pace: Pace | null): -1 | 0 | 1 {
  const stallMs = stallTimeOf(pace)
  if (t.hadHelp) return 0
  if ((t.stallTestMs ?? t.responseTimeMs) > stallMs) return -1
  if (!t.isCorrect) return -1
  if (!pace || t.responseTimeMs <= pace.meanMs + FOCUS_LIGHT.goodPaceSd * pace.sdMs) return 1
  return 0
}

/** The light's level after these counted tries, in the order they were made */
export function lightOf(tries: readonly LightTry[]): { level: LightLevel } {
  let level = 0
  const earlier = new Map<string, number[]>()
  for (const t of tries) {
    const times = earlier.get(t.presentation) ?? []
    level = Math.min(FOCUS_LIGHT.maxLevel, Math.max(0, level + stepOf(t, paceOf(times))))
    times.push(t.responseTimeMs)
    earlier.set(t.presentation, times)
  }
  return { level: level as LightLevel }
}

/** The timing fields of a recorded or pending try that the light reads */
export type TryTiming = Pick<
  SlotResult,
  'responseTimeMs' | 'responseTimeMsRaw' | 'wasIdleCapped' | 'capReason'
>

/**
 * The time a try's stall is tested against: the raw time when the capture
 * guard capped it as idle (`idle-exceeded`), else its recorded time. The
 * same for the saved try and the screen's pending copy, so the level does
 * not move when the save lands.
 */
export function stallTestMsOf(t: TryTiming): number | undefined {
  return t.wasIdleCapped && t.capReason === 'idle-exceeded' && typeof t.responseTimeMsRaw === 'number'
    ? t.responseTimeMsRaw
    : undefined
}

/** The presentation of a plan's part (by index) */
export function presentationOfPart(part: SessionPart | undefined): string {
  return part ? partPresentationLabelOf(part).id : 'unknown'
}

/**
 * The session's tries as the light reads them: the plan's saved tries that
 * count (practice-only, voided and teacher-excluded ones left out), each with
 * its saved verdict, then the screen's own verdicts of tries not saved yet.
 */
export function lightTriesOf(
  parts: readonly SessionPart[],
  results: readonly SlotResult[],
  unsaved: readonly (LightTry & { tryId: string })[] = []
): LightTry[] {
  const saved = new Set<string>()
  const tries: LightTry[] = []
  for (const r of results) {
    if (r.tryId) saved.add(r.tryId)
    if (!isCountedTry(r) || isExcludedTry(r) || r.source === 'recency-refresh') continue
    const stallTestMs = stallTestMsOf(r)
    tries.push({
      isCorrect: r.isCorrect,
      responseTimeMs: r.responseTimeMs,
      ...(stallTestMs !== undefined ? { stallTestMs } : {}),
      hadHelp: r.hadHelp,
      presentation: presentationOfPart(parts.find((p) => p.partNumber === r.partNumber)),
    })
  }
  for (const t of unsaved) {
    if (saved.has(t.tryId)) continue
    tries.push({
      isCorrect: t.isCorrect,
      responseTimeMs: t.responseTimeMs,
      ...(t.stallTestMs !== undefined ? { stallTestMs: t.stallTestMs } : {}),
      hadHelp: t.hadHelp,
      presentation: t.presentation,
    })
  }
  return tries
}
