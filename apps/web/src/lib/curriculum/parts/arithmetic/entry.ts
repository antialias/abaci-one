/**
 * What the answer pad saw of a try's digits (practice-kinds A51): each digit
 * it refused, with what was already typed, and how many times the kid erased
 * one. Captured on the screen, stored on the try's payload (`payload.entry`),
 * read by nothing yet. Tab-reported evidence, never a verdict: no credit,
 * retry, level or skill reads it.
 *
 * Present means recorded: a screen that answered through the digit keys
 * sends it on every try, empty too. A row without it was not recorded (an
 * older tab, an older row, an answer set on the beads).
 *
 * Pure and client-safe: the screen builds it, the server keeps it only when
 * it is well formed (`tryEntryOf`).
 */

/**
 * One digit the pad refused: where in the sum the kid was (`step`), what was
 * already typed in the box, and the digit turned away.
 *
 * `step` is how many running totals the box had already accepted in this try
 * when the digit was refused: 0 = none yet (nothing in the box and `step` 0
 * means the kid was at the start of the sum); k = the kid had got as far as
 * the k-th running total (the sum of the first k terms) and was on the way to
 * the next. A jump straight to a later running total gives that total's
 * position, not a count of matches. In help, `step` is the term help is on
 * (help on term k starts from the k-th running total), and help's target
 * reached counts as reaching the next one. The box is cleared each time a
 * running total is accepted, so `after` alone cannot tell where the kid was:
 * 12 + 34, the kid types 1, 2 (the running total 12, accepted, the box
 * cleared), then 7 (refused), then 46: stored `{ step: 1, after: '', digit:
 * '7' }`, where a 7 refused as the first key would be `{ step: 0, after: '',
 * digit: '7' }`.
 */
export interface RefusedDigit {
  step: number
  after: string
  digit: string
}

/** A try's record of its digits (A51) */
export interface TryEntry {
  /** Each digit the pad refused, in order */
  refused: RefusedDigit[]
  /** How many times the kid erased a digit */
  backspaces: number
}

/** The stored payload's field (A51), on any arithmetic payload */
export interface TryEntryPayload {
  entry?: TryEntry
}

/** At most this many refusals a stored try says (the pad refuses three at most) */
export const MAX_REFUSED = 8
/** The furthest running total a refusal can come after */
export const MAX_REFUSED_STEP = 20
/** The longest typed answer a refusal can come after */
export const MAX_REFUSED_AFTER = 12
/** The most erasures a stored try says; more are held to it (A51) */
export const MAX_BACKSPACES = 99

/** A try's record before anything is typed */
export function emptyTryEntry(): TryEntry {
  return { refused: [], backspaces: 0 }
}

const AFTER = new RegExp(`^[0-9]{0,${MAX_REFUSED_AFTER}}$`)
const DIGIT = /^[0-9]$/

function refusedDigitOf(value: unknown): RefusedDigit | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const { step, after, digit } = value as { step?: unknown; after?: unknown; digit?: unknown }
  if (typeof step !== 'number' || !Number.isInteger(step) || step < 0 || step > MAX_REFUSED_STEP) {
    return undefined
  }
  if (typeof after !== 'string' || !AFTER.test(after)) return undefined
  if (typeof digit !== 'string' || !DIGIT.test(digit)) return undefined
  return { step, after, digit }
}

/**
 * The record a tab sent, when it is well formed; anything else is none (the
 * try is kept without it, never refused for it). Built anew from the fields
 * it names, so nothing else the tab put there is stored.
 */
export function tryEntryOf(value: unknown): TryEntry | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const { refused, backspaces } = value as { refused?: unknown; backspaces?: unknown }
  if (!Array.isArray(refused) || refused.length > MAX_REFUSED) return undefined
  // Too many erasures are held to the most, never a reason to drop the
  // refusals: the most-coached tries matter most
  if (typeof backspaces !== 'number' || !Number.isInteger(backspaces) || backspaces < 0) {
    return undefined
  }
  const kept: RefusedDigit[] = []
  for (const r of refused) {
    const one = refusedDigitOf(r)
    if (!one) return undefined
    kept.push(one)
  }
  return { refused: kept, backspaces: Math.min(backspaces, MAX_BACKSPACES) }
}
