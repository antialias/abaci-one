/**
 * Counting by's chain, pure (counting by CB2): every expected value, every
 * "is this value on the chain", every slip diagnosis follows from the part's
 * content alone. Each takes the item's run (`runOf`): a part's runs
 * are separate chains, each from its own start. The server's judge and re-judgement of timed check-ins and
 * the browser's optimistic check are these functions. Client-safe.
 */

import type { ChainRun, CountingItem, Diagnosis, Placement } from './content'

/** How far past the cue a value still reads as "too many" (CB2) */
export const PAST_CUE = 3

const signOf = (run: ChainRun): 1 | -1 => (run.direction === 'down' ? -1 : 1)

/** The n-th number added (1-based): the step, or n; negative counting down */
export function termAt(run: ChainRun, n: number): number {
  const size = run.chain.shape === 'same' ? run.chain.step : n
  return signOf(run) * size
}

/** The value after n additions: start + Σ_{i≤n} termAt(i); valueAt(0) = start */
export function valueAt(run: ChainRun, n: number): number {
  const total = run.chain.shape === 'same' ? run.chain.step * n : (n * (n + 1)) / 2
  return run.start + signOf(run) * total
}

/** The value the item's check-in asks for */
export function expectedOf(run: ChainRun, item: CountingItem): number {
  return valueAt(run, item.count)
}

/** The numbers the stretch adds: termAt(from + 1 … count) */
export function termsOf(run: ChainRun, item: CountingItem): number[] {
  return Array.from({ length: Math.max(0, item.count - item.from) }, (_, i) =>
    termAt(run, item.from + 1 + i)
  )
}

/**
 * Where a typed value sits on the chain: on it at an index between the
 * stretch's start and three additions past its cue, or not on it. A value
 * from far up the chain reads as off it (a bead astray).
 */
export function placeOnChain(run: ChainRun, item: CountingItem, value: number): Placement {
  const last = item.count + PAST_CUE
  if (run.chain.shape === 'same') {
    const signed = signOf(run) * run.chain.step
    if (signed === 0) return { on: false }
    const index = (value - run.start) / signed
    return Number.isInteger(index) && index >= item.from && index <= last
      ? { on: true, index }
      : { on: false }
  }
  for (let index = item.from; index <= last; index++) {
    if (valueAt(run, index) === value) return { on: true, index }
  }
  return { on: false }
}

/**
 * What a check-in's value says (CB3): right; too many additions (`by` how
 * many); too few (`by` how many short); or a bead astray: off the chain, or
 * at the stretch's start itself (never moved).
 */
export function diagnose(run: ChainRun, item: CountingItem, value: number): Diagnosis {
  if (value === expectedOf(run, item)) return { slip: 'right' }
  const placed = placeOnChain(run, item, value)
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
export function cueHolds(run: ChainRun, item: CountingItem): boolean {
  if (!Number.isInteger(item.count) || !Number.isInteger(item.from)) return false
  if (item.from < 0 || item.count <= item.from) return false
  if (item.cue.cue === 'count') return item.cue.n === item.count
  const before = valueAt(run, item.count - 1)
  const at = valueAt(run, item.count)
  const { target } = item.cue
  return run.direction === 'down'
    ? at < target && target <= before
    : before <= target && target < at
}

/**
 * The chain value closest to a typed value within the stretch (its start to
 * its cue), and its index: where a kid whose timed check-in is off the chain
 * should be (C79). A tie goes to the lower value.
 */
export function nearest(
  run: ChainRun,
  item: CountingItem,
  value: number
): { index: number; value: number } {
  let best = { index: item.from, value: valueAt(run, item.from) }
  for (let index = item.from + 1; index <= item.count; index++) {
    const at = valueAt(run, index)
    const gap = Math.abs(at - value)
    const bestGap = Math.abs(best.value - value)
    if (gap < bestGap || (gap === bestGap && at < best.value)) best = { index, value: at }
  }
  return best
}

/** The stretch after this one in its run: the item that starts where it ends; none at a run's end */
export function nextInRun(
  items: readonly CountingItem[],
  item: Pick<CountingItem, 'run' | 'count'>
): CountingItem | undefined {
  return items.find((i) => i.run === item.run && i.from === item.count)
}

/**
 * Whether a typed value finishes the stretch, and how many hops past its
 * end it lies (A39 as the review amended it; sketch 3: "one hop too many
 * is the same: the trail goes on from there"): 0 for the end's value; 1 to
 * `PAST_CUE` for a value on the chain that far past the end and, when the
 * run has a next stretch (`next`), short of that stretch's end; null for
 * anything else (a wrong try). The server's judge and the screen's check
 * are this function.
 */
export function landingOf(
  run: ChainRun,
  item: CountingItem,
  next: Pick<CountingItem, 'count'> | undefined,
  value: number
): number | null {
  if (value === expectedOf(run, item)) return 0
  const placed = placeOnChain(run, item, value)
  if (!placed.on || placed.index <= item.count) return null
  if (next && placed.index >= next.count) return null
  return placed.index - item.count
}
