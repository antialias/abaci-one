/**
 * What the session summary's card says about a Flash part that looked for
 * the kid's level (A47 §10, picture 3), read only from what is stored: the
 * part's run (`part.flash`) and its counted first tries. It works out nothing
 * about why a dial stopped: the rules record that in the step that finds the
 * dial (`how` in `./dials`), and the card reads it. Pure, client-safe.
 *
 * - Only a completed session's parts (the next start reads only those, so
 *   the last line is true of them alone), and only a part that looked this
 *   session: its run still finding, or everyday with `foundBy` (set only on
 *   the part where finding ended). A run whose shape is not one the rules
 *   store has no card.
 * - The marks are the tries finding read: counted first tries of round 0
 *   whose screen said the dials it showed (`dialsShown`, as `flashAfterTry`
 *   gates them), up to the one that found the level (the run's `foundAt`). A
 *   give-up is a miss. No mark, no card.
 * - The level: once found, the level the rules recorded (`found.dials`); for
 *   a run stored before that was recorded, the dials of the slot after the
 *   try that ended finding (made again in that same write), else the run's.
 *   While still finding, the newest dials answered right.
 * - Each dial's note, from `how` only: a miss "missed at <value>", the
 *   hardest step "went to the top", this kid's skills "as far as <Name>'s
 *   skills go", the numbers cap of the sums step "more need harder sums"; a
 *   dial not found yet "so far"; none where nothing was recorded.
 */

import { type TryKindFields, tryKindOfRow, tryRoundOfRow } from '@/db/schema/legacy-try-fields'
import type { SessionPart, SessionPlan, SlotResult } from '@/db/schema/session-plans'
import {
  FLASH_DIAL_ORDER,
  FLASH_DIALS,
  type FlashBounds,
  type FlashDialId,
  type FlashDials,
  type FlashFoundHow,
  type FlashReason,
  flashDialLabel,
  flashVerdictOf,
  parseFlashDials,
  sameDials,
} from './dials'
import { isFlashPart } from './presentation'

/** The rows' labels, as the start screen's panel shows them */
export const FLASH_DIAL_ROW_LABELS: Readonly<Record<FlashDialId, string>> = {
  numbers: 'NUMBERS',
  perTermMs: 'SECONDS EACH',
  sums: 'SUMS LIKE',
}

/** A dial's note beside its value; null for none */
export type FlashDialNote =
  | { kind: 'missed-at'; label: string }
  | { kind: 'top' }
  | { kind: 'skills' }
  | { kind: 'sums' }
  | { kind: 'so-far' }
  | null

export interface FlashDialRow {
  id: FlashDialId
  label: string
  value: number
  /** The value as the panel shows it: `2`, `1.5`, `7 + 8` */
  valueLabel: string
  note: FlashDialNote
}

export interface FlashFindingSummary {
  /** Finding ended in this part (the run is everyday with `foundBy`) */
  finished: boolean
  /** One per try finding read, in order; never empty */
  marks: readonly { right: boolean }[]
  /** From the first of those tries to the last, ms (their recorded times) */
  spanMs: number
  /** numbers, seconds each, sums */
  dials: readonly FlashDialRow[]
  reason: FlashReason
  /** For `gap`: whole weeks since the last Flash, when the run recorded them */
  gapWeeks?: number
}

/** The stored fields this reads of a try */
export type FlashSummaryTry = Pick<
  SlotResult,
  'partNumber' | 'isCorrect' | 'timestamp' | 'payload' | 'practiceOnly' | 'voided'
> &
  Partial<Pick<SlotResult, 'slotIndex'>> &
  TryKindFields

const REASONS: readonly FlashReason[] = [
  'first',
  'hand',
  'gap',
  'gave-up',
  'unfinished',
  'switch',
  'new-dials',
]

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null

const isReason = (v: unknown): v is FlashReason => REASONS.includes(v as FlashReason)

function boundsOk(v: unknown): v is FlashBounds {
  if (!isObject(v)) return false
  const { numbersMaxAtSums: caps, sums } = v
  return (
    Array.isArray(caps) &&
    caps.length === 4 &&
    caps.every((c) => Number.isInteger(c)) &&
    Array.isArray(sums) &&
    sums.length > 0 &&
    sums.every((s) => (FLASH_DIALS.sums as readonly unknown[]).includes(s))
  )
}

function howOf(v: unknown): FlashFoundHow | null {
  if (!isObject(v)) return null
  if (v.by === 'miss') return typeof v.at === 'number' ? { by: 'miss', at: v.at } : null
  if (v.by === 'top' || v.by === 'skills' || v.by === 'sums') return { by: v.by }
  return null
}

function howsOf(v: unknown): Partial<Record<FlashDialId, FlashFoundHow>> {
  const hows: Partial<Record<FlashDialId, FlashFoundHow>> = {}
  if (!isObject(v)) return hows
  for (const id of FLASH_DIAL_ORDER) {
    const how = howOf(v[id])
    if (how) hows[id] = how
  }
  return hows
}

const weeksOf = (v: unknown): number | undefined =>
  Number.isInteger(v) && (v as number) >= 0 ? (v as number) : undefined

/** The part's run as the card reads it; null when it is not one the rules store */
interface CardRun {
  finished: boolean
  reason: FlashReason
  dials: FlashDials
  /** Finished: the level recorded when finding ended (null on a run stored before) */
  foundDials: FlashDials | null
  foundAt: number
  /** Still finding: the newest dials answered right */
  lastRight: FlashDials | null
  found: Partial<Record<FlashDialId, boolean>>
  how: Partial<Record<FlashDialId, FlashFoundHow>>
  gapWeeks?: number
}

function cardRunOf(value: unknown): CardRun | null {
  if (!isObject(value)) return null
  const dials = parseFlashDials(value.dials)
  if (!dials || !boundsOk(value.bounds)) return null
  const gapWeeks = weeksOf(value.gapWeeks)
  if (value.mode === 'finding') {
    if (!isReason(value.reason) || !isObject(value.found)) return null
    const found: Partial<Record<FlashDialId, boolean>> = {}
    for (const id of FLASH_DIAL_ORDER) {
      if (typeof value.found[id] !== 'boolean') return null
      found[id] = value.found[id] as boolean
    }
    return {
      finished: false,
      reason: value.reason,
      dials,
      foundDials: null,
      foundAt: Number.NaN,
      lastRight: parseFlashDials(value.lastRight),
      found,
      how: howsOf(value.how),
      gapWeeks,
    }
  }
  if (value.mode === 'everyday') {
    // Everyday all along: this part did not look
    if (value.foundBy === undefined) return null
    if (!isReason(value.foundBy)) return null
    const recorded = isObject(value.found) ? value.found : null
    return {
      finished: true,
      reason: value.foundBy,
      dials,
      foundDials: parseFlashDials(recorded?.dials),
      foundAt: typeof value.foundAt === 'string' ? Date.parse(value.foundAt) : Number.NaN,
      lastRight: null,
      found: { numbers: true, perTermMs: true, sums: true },
      how: howsOf(recorded?.how),
      gapWeeks,
    }
  }
  return null
}

const msOf = (at: unknown): number =>
  at instanceof Date ? at.getTime() : typeof at === 'string' ? Date.parse(at) : Number.NaN

/** A try finding read: counted, first, round 0, its screen's dials the answered slot's */
function readByFinding(t: FlashSummaryTry): FlashDials | null {
  if (t.practiceOnly === true || t.voided === true) return null
  if (tryKindOfRow(t) !== 'first' || tryRoundOfRow(t) !== 0) return null
  const payload = (t.payload ?? {}) as { flash?: unknown; dialsShown?: unknown }
  const asked = parseFlashDials(payload.flash)
  const shown = parseFlashDials(payload.dialsShown)
  return asked && shown && sameDials(asked, shown) ? asked : null
}

function noteOf(how: FlashFoundHow | undefined, id: FlashDialId, value: number): FlashDialNote {
  if (!how) return null
  if (how.by === 'miss') {
    return how.at === value ? null : { kind: 'missed-at', label: flashDialLabel(id, how.at) }
  }
  return { kind: how.by }
}

/**
 * The card's summary of a Flash part that looked for the level this session;
 * null for any other part, a run whose shape the rules do not store, or a
 * part with no try finding read. The plan's status is its caller's to check
 * (`flashFindingSummariesOf`).
 */
export function flashFindingSummaryOf(
  part: Pick<SessionPart, 'partNumber'> & { flash?: unknown; slots?: unknown },
  tries: readonly FlashSummaryTry[]
): FlashFindingSummary | null {
  const run = cardRunOf(part.flash)
  if (!run) return null

  const read = tries
    .filter((t) => t.partNumber === part.partNumber)
    .map((t) => ({ t, dials: readByFinding(t), at: msOf(t.timestamp) }))
    .filter((r): r is { t: FlashSummaryTry; dials: FlashDials; at: number } => r.dials !== null)

  // Finished: the tries up to the one that found the level
  const ended =
    run.finished && !Number.isNaN(run.foundAt)
      ? read.filter((r) => r.at <= run.foundAt).length
      : read.length
  const finding = read.slice(0, ended)
  if (finding.length === 0) return null

  const marks = finding.map((r) => ({
    right: flashVerdictOf({
      isCorrect: r.t.isCorrect,
      gaveUp: (r.t.payload as { gaveUp?: unknown } | undefined)?.gaveUp === true,
    }).right,
  }))
  const first = finding[0].at
  const last = finding[finding.length - 1].at
  const spanMs = Number.isNaN(first) || Number.isNaN(last) ? 0 : Math.max(0, last - first)

  let level: FlashDials
  if (!run.finished) {
    level = run.lastRight ?? run.dials
  } else if (run.foundDials) {
    level = run.foundDials
  } else {
    // Stored before the level was recorded: the slot made after the ending try
    const endingSlot = finding[finding.length - 1].t.slotIndex
    const slots = part.slots
    const next =
      typeof endingSlot === 'number' && Array.isArray(slots)
        ? parseFlashDials((slots[endingSlot + 1] as { flash?: unknown } | undefined)?.flash)
        : null
    level = next ?? run.dials
  }

  return {
    finished: run.finished,
    marks,
    spanMs,
    dials: FLASH_DIAL_ORDER.map((id) => ({
      id,
      label: FLASH_DIAL_ROW_LABELS[id],
      value: level[id],
      valueLabel: flashDialLabel(id, level[id]),
      note: run.found[id] ? noteOf(run.how[id], id, level[id]) : { kind: 'so-far' },
    })),
    reason: run.reason,
    ...(run.gapWeeks !== undefined ? { gapWeeks: run.gapWeeks } : {}),
  }
}

/**
 * Every Flash part's summary in a plan, in part order, for a completed
 * session only: an abandoned or running one has none (the next start reads
 * completed sessions alone, so "it carries on next time" and "moves a step
 * at a time by itself" would not be true of it)
 */
export function flashFindingSummariesOf(
  plan: Pick<SessionPlan, 'status' | 'parts' | 'results'>
): { partIndex: number; summary: FlashFindingSummary }[] {
  if (plan.status !== 'completed') return []
  const out: { partIndex: number; summary: FlashFindingSummary }[] = []
  plan.parts.forEach((part, partIndex) => {
    if (!isFlashPart(part)) return
    const summary = flashFindingSummaryOf(part, plan.results ?? [])
    if (summary) out.push({ partIndex, summary })
  })
  return out
}

/**
 * A span in plain words, by half minutes: "under a minute", "about a
 * minute", "about a minute and a half", "about 2 minutes", "about 2 and a
 * half minutes"
 */
export function aboutTimeOf(ms: number): string {
  const halves = Math.round(ms / 30_000)
  if (halves < 2) return 'under a minute'
  const whole = Math.floor(halves / 2)
  const half = halves % 2 === 1
  if (whole === 1) return half ? 'about a minute and a half' : 'about a minute'
  return half ? `about ${whole} and a half minutes` : `about ${whole} minutes`
}

/** Why it looked, with `<Name>` for the kid (the panel's token) */
export function flashReasonLine(reason: FlashReason, gapWeeks?: number): string {
  switch (reason) {
    case 'first':
      return "It looked because this was <Name>'s first Flash."
    case 'hand':
      return 'It looked because the level was changed by hand.'
    case 'gap': {
      // A run stored before the weeks were recorded: the rule's three
      const weeks =
        gapWeeks === undefined ? '3 weeks or more' : gapWeeks === 1 ? '1 week' : `${gapWeeks} weeks`
      return `It looked because it had been ${weeks} since <Name>'s last Flash.`
    }
    case 'gave-up':
      return 'It looked because <Name> gave up more than once last time.'
    case 'unfinished':
      return 'It looked because it was still finding the level.'
    case 'switch':
      return 'It looked because you turned it on.'
    case 'new-dials':
      return "It looked because Flash's level is now three parts."
  }
}

/** A dial's note in words, with `<Name>` for the kid; null for none */
export function flashNoteLine(note: FlashDialNote): string | null {
  if (!note) return null
  switch (note.kind) {
    case 'missed-at':
      return `missed at ${note.label}`
    case 'top':
      return 'went to the top'
    case 'skills':
      return "as far as <Name>'s skills go"
    case 'sums':
      return 'more need harder sums'
    case 'so-far':
      return 'so far'
  }
}
