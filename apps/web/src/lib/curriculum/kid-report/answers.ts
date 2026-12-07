/**
 * A stored session, as the `session_plans` row holds it, read down to the
 * report's answers. Every row goes through the app's own readers: the tries
 * through `normalizeTries` (legacy kind, round and part derived as
 * `legacy-try-fields.ts` says), what counts through `isCountedTry` and
 * `isExcludedTry` (as the session report counts), a part's presentation
 * through its kind (`partPresentationLabelOf`), the pad's record through
 * `tryEntryOf` (A51), a try's time through the timing classifier
 * (`classifyAttemptTiming`, then `getEffectiveResponseTimeMs`), a Flash try's
 * setting through Flash's own dials and levels.
 *
 * A finished session that cannot be read (its `parts` or `results` not
 * arrays, a null element, a try without the fields an answer needs) is
 * returned as unreadable: never thrown, never part-read.
 *
 * Pure: no database, no clock.
 */

import { isCountedTry, isExcludedTry } from '@/db/schema/session-plan-helpers'
import { normalizeTries } from '@/db/schema/session-plan-normalize'
import type { SessionPart, SlotResult } from '@/db/schema/session-plans'
import { tryEntryOf } from '../parts/arithmetic/entry'
import {
  FLASH_EASIEST,
  type FlashDials,
  parseFlashDials,
  sameDials,
} from '../parts/arithmetic/presentations/flash-anzan/dials'
import { FLASH_STEPS } from '../parts/arithmetic/presentations/flash-anzan/levels'
import { pacedLevelOf } from '../parts/arithmetic/presentations/paced/settings'
import { partPresentationLabelOf } from '../parts/presentations'
import { classifyAttemptTiming, getEffectiveResponseTimeMs } from '../timing/effective-time'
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
  parts: unknown
  results: unknown
}

/**
 * The setting a Flash try was shown at: its slot's dials (from A47), or, on
 * a row from before the dials, the old ladder's level
 */
export type FlashSetting = { dials: FlashDials } | { level: number }

/** Whether a Flash setting is Flash's own starting one: the dials' easiest, or the old ladder's first level */
export function isFirstFlashSetting(setting: FlashSetting): boolean {
  return 'dials' in setting ? sameDials(setting.dials, FLASH_EASIEST) : setting.level === 1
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
  /** Seconds a number, when the try has a usable time (1–300 s, not quarantined) and terms; else null */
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

/** A finished session that could not be read; left out whole */
export interface UnreadableSession {
  unreadable: true
  /** Seconds since the epoch, when the row says it */
  completedAt: number | null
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
  if (terms <= 0) return null
  // The app's classifier: an adult's corrected time is read as it stands; an
  // idle-capped or provably broken one is dropped
  if (classifyAttemptTiming(result).tier === 'tier1') return null
  const ms = getEffectiveResponseTimeMs(result)
  if (ms == null) return null
  const seconds = ms / 1000
  if (seconds < QUICK_MIN_TRY_SECONDS || seconds > QUICK_MAX_TRY_SECONDS) return null
  return seconds / terms
}

function flashSettingOf(result: SlotResult, part: unknown): FlashSetting {
  const payload = result.payload as { flash?: unknown; level?: unknown } | undefined
  const dials = parseFlashDials(payload?.flash)
  if (dials) return { dials }
  const level = pacedLevelOf(
    typeof payload?.level === 'number' ? { level: payload.level } : ((part ?? {}) as object),
    FLASH_STEPS
  )
  return { level }
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** Whether a stored try has what an answer is read from */
function isReadableTry(r: unknown, parts: readonly unknown[]): boolean {
  if (!isObject(r)) return false
  if (r.source === 'recency-refresh') return true
  if (typeof r.isCorrect !== 'boolean' || typeof r.partNumber !== 'number') return false
  if (typeof r.responseTimeMs !== 'number') return false
  if (r.skillsExercised !== undefined && !Array.isArray(r.skillsExercised)) return false
  const partIndex =
    typeof r.partIndex === 'number'
      ? r.partIndex
      : parts.findIndex((p) => isObject(p) && p.partNumber === r.partNumber)
  return isObject(parts[partIndex])
}

/**
 * The session's answers; null when the session is not finished (only
 * `completed` sessions count; abandoned ones are left out); unreadable when
 * it is finished but cannot be read
 */
export function readSession(session: StoredSession): ReadSession | UnreadableSession | null {
  if (!isObject(session) || session.status !== 'completed') return null
  const completedAt =
    typeof session.completedAt === 'number' && Number.isFinite(session.completedAt)
      ? session.completedAt
      : null
  const unreadable: UnreadableSession = { unreadable: true, completedAt }
  const { parts, results } = session
  if (completedAt === null || typeof session.id !== 'string') return unreadable
  if (!Array.isArray(parts) || !Array.isArray(results)) return unreadable
  if (!parts.every(isObject)) return unreadable
  if (!results.every((r) => isReadableTry(r, parts))) return unreadable
  try {
    const answers: Answer[] = []
    const stored = parts as unknown as SessionPart[]
    for (const t of normalizeTries(session.id, stored, results as SlotResult[])) {
      if (t.kind !== 'first' || t.round !== 0) continue
      if (!isCountedTry(t.result) || isExcludedTry(t.result)) continue
      const part = stored[t.partIndex]
      const presentation = presentationOfPart(part)
      const entry = tryEntryOf((t.result.payload as { entry?: unknown } | undefined)?.entry)
      const right = t.isCorrect && t.result.hadHelp !== true && (entry?.refused.length ?? 0) === 0
      answers.push({
        presentation,
        right,
        entryRecorded: entry !== undefined,
        skills: (t.result.skillsExercised ?? []).filter((s) => typeof s === 'string'),
        secondsPerNumber: secondsPerNumberOf(t.result),
        flashSetting: presentation === HOLDS_PRESENTATION ? flashSettingOf(t.result, part) : null,
      })
    }
    return { id: session.id, completedAt, answers }
  } catch {
    return unreadable
  }
}

/** Whether a read session is an unreadable one */
export function isUnreadable(s: ReadSession | UnreadableSession): s is UnreadableSession {
  return 'unreadable' in s
}
