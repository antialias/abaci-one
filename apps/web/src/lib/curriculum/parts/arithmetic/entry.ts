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

/** One digit the pad refused: what was already typed, and the digit turned away */
export interface RefusedDigit {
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
/** The longest typed answer a refusal can come after */
export const MAX_REFUSED_AFTER = 12
/** The most erasures a stored try says */
export const MAX_BACKSPACES = 99

/** A try's record before anything is typed */
export function emptyTryEntry(): TryEntry {
  return { refused: [], backspaces: 0 }
}

const AFTER = new RegExp(`^[0-9]{0,${MAX_REFUSED_AFTER}}$`)
const DIGIT = /^[0-9]$/

function refusedDigitOf(value: unknown): RefusedDigit | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const { after, digit } = value as { after?: unknown; digit?: unknown }
  if (typeof after !== 'string' || !AFTER.test(after)) return undefined
  if (typeof digit !== 'string' || !DIGIT.test(digit)) return undefined
  return { after, digit }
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
  if (
    typeof backspaces !== 'number' ||
    !Number.isInteger(backspaces) ||
    backspaces < 0 ||
    backspaces > MAX_BACKSPACES
  ) {
    return undefined
  }
  const kept: RefusedDigit[] = []
  for (const r of refused) {
    const one = refusedDigitOf(r)
    if (!one) return undefined
    kept.push(one)
  }
  return { refused: kept, backspaces }
}
