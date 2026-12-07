/**
 * What the session summary's card says about a Flash part that looked for
 * the kid's level (A47, picture 3), read only from what is stored: the part's
 * run (`part.flash`) and its counted first tries, each with the dials it was
 * asked at (`payload.flash`). Pure, client-safe.
 *
 * - A part looked this session when its run is still finding, or is everyday
 *   with `foundBy` (set only on the part where finding ended); any other part
 *   (everyday all along, or a part from before A47) has no card.
 * - The marks are the tries finding read: counted first tries of round 0
 *   whose screen said the dials it showed (`dialsShown`, as `flashAfterTry`
 *   gates them), up to the one that found the level (its time is the run's
 *   `foundAt`). A give-up is a miss.
 * - The level: once found, the dials the next problem was really made at
 *   (the first try after finding ended, else the run's), so a step the
 *   everyday rule took later in the same part does not change what was
 *   found; while still finding, the newest dials answered right.
 * - Each dial's note: `missed at` the next harder value when a try at it was
 *   missed; else `went to the top` at the dial's hardest value; else `as far
 *   as <Name>'s skills go` when the kid's bounds stop it; else none. While
 *   still finding only a dial already found has a note.
 */

import type { SessionPart, SlotResult } from '@/db/schema/session-plans'
import { type TryKindFields, tryKindOfRow, tryRoundOfRow } from '@/db/schema/legacy-try-fields'
import {
  FLASH_DIAL_ORDER,
  FLASH_DIALS,
  type FlashDialId,
  type FlashDials,
  type FlashReason,
  flashDialLabel,
  flashVerdictOf,
  parseFlashDials,
  sameDials,
  stepDial,
} from './dials'
import { flashRunOf } from './presentation'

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
  /** One per try finding read, in order */
  marks: readonly { right: boolean }[]
  /** From the first of those tries to the last, ms (their recorded times) */
  spanMs: number
  /** numbers, seconds each, sums */
  dials: readonly FlashDialRow[]
  reason: FlashReason
}

/** The stored fields this reads of a try */
export type FlashSummaryTry = Pick<
  SlotResult,
  'partNumber' | 'isCorrect' | 'timestamp' | 'payload' | 'practiceOnly' | 'voided'
> &
  TryKindFields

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

/**
 * The card's summary of a Flash part that looked for the level this session;
 * null for any other part
 */
export function flashFindingSummaryOf(
  part: Pick<SessionPart, 'partNumber'> & object,
  tries: readonly FlashSummaryTry[]
): FlashFindingSummary | null {
  const run = flashRunOf(part)
  if (!run) return null
  if (run.mode === 'everyday' && !run.foundBy) return null
  const finished = run.mode === 'everyday'
  const reason = run.mode === 'everyday' ? (run.foundBy as FlashReason) : run.reason

  const read = tries
    .filter((t) => t.partNumber === part.partNumber)
    .map((t) => ({ t, dials: readByFinding(t), at: msOf(t.timestamp) }))
    .filter((r): r is { t: FlashSummaryTry; dials: FlashDials; at: number } => r.dials !== null)

  // Finished: the tries up to the one that found the level, then those after
  const foundAt = run.mode === 'everyday' && run.foundAt ? Date.parse(run.foundAt) : Number.NaN
  const ended = Number.isNaN(foundAt) ? read.length : read.filter((r) => r.at <= foundAt).length
  const finding = finished ? read.slice(0, ended) : read
  const after = finished ? read[ended] : undefined

  const marks = finding.map((r) => ({
    right: flashVerdictOf({
      isCorrect: r.t.isCorrect,
      gaveUp: (r.t.payload as { gaveUp?: unknown } | undefined)?.gaveUp === true,
    }).right,
  }))
  const first = finding[0]?.at
  const last = finding[finding.length - 1]?.at
  const spanMs =
    first !== undefined && last !== undefined && !Number.isNaN(first) && !Number.isNaN(last)
      ? Math.max(0, last - first)
      : 0

  const level: FlashDials =
    run.mode === 'everyday' ? (after?.dials ?? run.dials) : (run.lastRight ?? run.dials)

  const noteOf = (id: FlashDialId): FlashDialNote => {
    if (run.mode === 'finding' && !run.found[id]) return null
    const harder = stepDial(level, id, 1, run.bounds)
    if (harder) {
      const missed = finding.some((r, i) => !marks[i].right && r.dials[id] === harder[id])
      return missed ? { kind: 'missed-at', label: flashDialLabel(id, harder[id]) } : null
    }
    const steps = FLASH_DIALS[id] as readonly number[]
    if (level[id] === steps[steps.length - 1]) return { kind: 'top' }
    return { kind: 'skills' }
  }

  return {
    finished,
    marks,
    spanMs,
    dials: FLASH_DIAL_ORDER.map((id) => ({
      id,
      label: FLASH_DIAL_ROW_LABELS[id],
      value: level[id],
      valueLabel: flashDialLabel(id, level[id]),
      note: noteOf(id),
    })),
    reason,
  }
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
export function flashReasonLine(reason: FlashReason): string {
  switch (reason) {
    case 'first':
      return "It looked because this was <Name>'s first Flash."
    case 'hand':
      return 'It looked because the level was changed by hand.'
    case 'gap':
      // The part stores no date of the Flash before it: the rule's three weeks
      return "It looked because it had been 3 weeks or more since <Name>'s last Flash."
    case 'gave-up':
      return 'It looked because <Name> stopped answering last time.'
    case 'unfinished':
      return 'It looked because it was still finding the level.'
    case 'switch':
      return 'It looked because you turned it on.'
    case 'new-dials':
      return "It looked because Flash's level is now three parts."
  }
}

/** A dial's note in words, with `<Name>`; "so far" while still finding a dial with none */
export function flashNoteLine(note: FlashDialNote, finished: boolean): string | null {
  if (!note) return finished ? null : 'so far'
  if (note.kind === 'missed-at') return `missed at ${note.label}`
  if (note.kind === 'top') return 'went to the top'
  return "as far as <Name>'s skills go"
}
