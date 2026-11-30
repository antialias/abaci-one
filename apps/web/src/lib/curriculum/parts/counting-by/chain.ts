/**
 * Counting by's chain, pure (counting by CB2): every expected value, every
 * "is this value on the chain", every slip diagnosis follows from the part's
 * content alone. The server's judge and re-judgement of timed check-ins and
 * the browser's optimistic check are these functions. Client-safe.
 */

import type { CountingContent, CountingItem, Diagnosis, Placement } from './content'

/** How far past the cue a value still reads as "too many" (CB2) */
export const PAST_CUE = 3

const signOf = (content: CountingContent): 1 | -1 => (content.direction === 'down' ? -1 : 1)

/** The n-th number added (1-based): the step, or n; negative counting down */
export function termAt(content: CountingContent, n: number): number {
  const size = content.chain.shape === 'same' ? content.chain.step : n
  return signOf(content) * size
}

/** The value after n additions: start + Σ_{i≤n} termAt(i); valueAt(0) = start */
export function valueAt(content: CountingContent, n: number): number {
  const total = content.chain.shape === 'same' ? content.chain.step * n : (n * (n + 1)) / 2
  return content.start + signOf(content) * total
}

/** The value the item's check-in asks for */
export function expectedOf(content: CountingContent, item: CountingItem): number {
  return valueAt(content, item.count)
}

/** The numbers the stretch adds: termAt(from + 1 … count) */
export function termsOf(content: CountingContent, item: CountingItem): number[] {
  return Array.from({ length: Math.max(0, item.count - item.from) }, (_, i) =>
    termAt(content, item.from + 1 + i)
  )
}

/**
 * Where a typed value sits on the chain: on it at an index between the
 * stretch's start and three additions past its cue, or not on it. A value
 * from far up the chain reads as off it (a bead astray).
 */
export function placeOnChain(
  content: CountingContent,
  item: CountingItem,
  value: number
): Placement {
  const last = item.count + PAST_CUE
  if (content.chain.shape === 'same') {
    const signed = signOf(content) * content.chain.step
    if (signed === 0) return { on: false }
    const index = (value - content.start) / signed
    return Number.isInteger(index) && index >= item.from && index <= last
      ? { on: true, index }
      : { on: false }
  }
  for (let index = item.from; index <= last; index++) {
    if (valueAt(content, index) === value) return { on: true, index }
  }
  return { on: false }
}

/**
 * What a check-in's value says (CB3): right; too many additions (`by` how
 * many); too few (`by` how many short); or a bead astray: off the chain, or
 * at the stretch's start itself (never moved).
 */
export function diagnose(content: CountingContent, item: CountingItem, value: number): Diagnosis {
  if (value === expectedOf(content, item)) return { slip: 'right' }
  const placed = placeOnChain(content, item, value)
  if (placed.on && placed.index > item.count) {
    return { slip: 'too-many', by: placed.index - item.count }
  }
  if (placed.on && placed.index > item.from && placed.index < item.count) {
    return { slip: 'too-few', by: item.count - placed.index }
  }
  return { slip: 'bead-astray' }
}

/**
 * Whether the item's cue is met by its expected value and by nothing before
 * it in the stretch: a `pass` cue's target lies at or past the value one
 * addition earlier and short of the expected value (mirrored counting down);
 * a `count` cue names the item's count.
 */
export function cueHolds(content: CountingContent, item: CountingItem): boolean {
  if (!Number.isInteger(item.count) || !Number.isInteger(item.from)) return false
  if (item.from < 0 || item.count <= item.from) return false
  if (item.cue.cue === 'count') return item.cue.n === item.count
  const before = valueAt(content, item.count - 1)
  const at = valueAt(content, item.count)
  const { target } = item.cue
  return content.direction === 'down'
    ? at < target && target <= before
    : before <= target && target < at
}
