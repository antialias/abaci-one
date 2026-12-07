/**
 * A stored session, as the `session_plans` row holds it, read down to the
 * report's answers. Every row goes through the app's own readers: the tries
 * through `normalizeTries` (legacy kind, round and part derived as
 * `legacy-try-fields.ts` says), what counts through `isCountedTry` and
 * `isExcludedTry` (as the session report counts), a part's presentation
 * through its kind (`partPresentationLabelOf`), the pad's record through
 * `tryEntryOf` (A51), a try's time through `getEffectiveResponseTimeMs`.
 *
 * Pure: no database, no clock.
 */

import { isCountedTry, isExcludedTry } from '@/db/schema/session-plan-helpers'
import { normalizeTries } from '@/db/schema/session-plan-normalize'
import type { SessionPart, SlotResult } from '@/db/schema/session-plans'
import { tryEntryOf } from '../parts/arithmetic/entry'
import { flashPartOf } from '../parts/arithmetic/presentations/flash-anzan/presentation'
import { partPresentationLabelOf } from '../parts/presentations'
import { getEffectiveResponseTimeMs, isIdleCapped } from '../timing/effective-time'
import { HOLDS_PRESENTATION, QUICK_MAX_TRY_SECONDS, QUICK_MIN_TRY_SECONDS } from './rules'

/**
 * One `session_plans` row as the report reads it: the columns it needs, times
 * in seconds since the epoch (as stored), `parts` and `results` as the stored
 * JSON
 */
export interface StoredSession {
  id: string
  playerId: string
  status: string
  createdAt?: number | null
  startedAt?: number | null
  completedAt: number | null
  parts: readonly unknown[]
  results: readonly unknown[]
}

/** A Flash setting: how many numbers, how long each was shown */
export interface FlashSetting {
  numbers: number
  perTermMs: number
}

/** One answer: a counted first try (round 0) of a finished session */
export interface Answer {
  /** The part's presentation id (`abacus`, `visualization`, `linear`, `flash_anzan`, a kind's own…) */
  presentation: string
  /** Stored correct, no help, and no digit refused where the pad's record is kept */
  right: boolean
  /** Whether the try carries the pad's record (`payload.entry`, A51) */
  entryRecorded: boolean
  /** The skills the try exercised, as stored */
  skills: readonly string[]
  /** Seconds a number, when the try has a usable time (1–300 s, not idle-capped) and terms; else null */
  secondsPerNumber: number | null
  /** The Flash setting the try was shown at; null for any other presentation */
  flashSetting: FlashSetting | null
}

/** A finished session, read */
export interface ReadSession {
  id: string
  /** Seconds since the epoch */
  completedAt: number
  answers: Answer[]
}

function presentationOfPart(part: unknown): string {
  if (!part || typeof part !== 'object') return 'unknown'
  return partPresentationLabelOf(part as SessionPart).id
}

function termsOf(result: SlotResult): number {
  const terms = (result.problem as { terms?: unknown } | undefined)?.terms
  return Array.isArray(terms) ? terms.length : 0
}

function secondsPerNumberOf(result: SlotResult): number | null {
  const terms = termsOf(result)
  if (terms <= 0 || isIdleCapped(result)) return null
  const ms = getEffectiveResponseTimeMs(result)
  if (ms == null) return null
  const seconds = ms / 1000
  if (seconds < QUICK_MIN_TRY_SECONDS || seconds > QUICK_MAX_TRY_SECONDS) return null
  return seconds / terms
}

function flashSettingOf(result: SlotResult, part: unknown): FlashSetting {
  const payload = result.payload as
    | { flash?: { perTermMs?: unknown }; pacing?: { perTermMs?: unknown } }
    | undefined
  const fromSlot = payload?.flash?.perTermMs
  const fromTry = payload?.pacing?.perTermMs
  const perTermMs =
    typeof fromSlot === 'number'
      ? fromSlot
      : typeof fromTry === 'number'
        ? fromTry
        : flashPartOf((part ?? {}) as object).pacing.perTermMs
  return { numbers: termsOf(result), perTermMs }
}

/**
 * The session's answers, or null when the session is not finished (only
 * `completed` sessions with a completion time count; abandoned ones are left
 * out)
 */
export function readSession(session: StoredSession): ReadSession | null {
  if (session.status !== 'completed' || typeof session.completedAt !== 'number') return null
  const parts = (session.parts ?? []) as SessionPart[]
  const results = (session.results ?? []) as SlotResult[]
  const answers: Answer[] = []
  for (const t of normalizeTries(session.id, parts, results)) {
    if (t.kind !== 'first' || t.round !== 0) continue
    if (!isCountedTry(t.result) || isExcludedTry(t.result)) continue
    const part = parts[t.partIndex]
    const presentation = presentationOfPart(part)
    const entry = tryEntryOf((t.result.payload as { entry?: unknown } | undefined)?.entry)
    const right = t.isCorrect && t.result.hadHelp !== true && (entry?.refused.length ?? 0) === 0
    const skills = Array.isArray(t.result.skillsExercised) ? t.result.skillsExercised : []
    answers.push({
      presentation,
      right,
      entryRecorded: entry !== undefined,
      skills,
      secondsPerNumber: secondsPerNumberOf(t.result),
      flashSetting: presentation === HOLDS_PRESENTATION ? flashSettingOf(t.result, part) : null,
    })
  }
  return { id: session.id, completedAt: session.completedAt, answers }
}
