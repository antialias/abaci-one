/**
 * What the trail needs of a stretch beyond its terms (A39): the value at
 * each of its stops, its run's pips, the rods of its pictures, and the
 * stretch before it. Pure: the kid's screen and the wire read them.
 */

import { landingOf, termAt, termsOf, valueAt } from '../chain'
import type { ChainRun, CountingContent, CountingItem } from '../content'
import { runOf } from '../content'
import type { Beyond, TrailState } from './Trail'

/** The value at each offset of the stretch: its start … its end */
export function valuesOf(run: ChainRun, item: CountingItem): number[] {
  return Array.from({ length: item.count - item.from + 1 }, (_, i) => valueAt(run, item.from + i))
}

/** The stretch's terms and start, as the trail takes them */
export function trailOf(run: ChainRun, item: CountingItem) {
  return {
    terms: termsOf(run, item),
    running: run.chain.shape === 'running',
    values: valuesOf(run, item),
  }
}

/** The items of the stretch's run in the part, in order */
function runItems(content: CountingContent, item: CountingItem): CountingItem[] {
  return content.items.filter((i) => i.run === item.run)
}

/**
 * The run's pips (D4): each stretch's last term, unsigned, and this one's
 * place; only for a running sum with more than one stretch in the part
 */
export function pipsOf(
  content: CountingContent,
  item: CountingItem
): { labels: number[]; at: number } | undefined {
  const run = runOf(content, item)
  if (!run || run.chain.shape !== 'running') return undefined
  const items = runItems(content, item)
  if (items.length < 2) return undefined
  return {
    labels: items.map((i) => Math.abs(termAt(run, i.count))),
    at: items.findIndex((i) => i.itemId === item.itemId),
  }
}

/** The pictures' rods (D12): the digits of the widest value of the run in this part, at least 2 */
export function columnsOf(content: CountingContent, item: CountingItem): number {
  const run = runOf(content, item)
  if (!run) return 2
  const items = runItems(content, item)
  const from = Math.min(...items.map((i) => i.from))
  const to = Math.max(...items.map((i) => i.count))
  const widest = Math.max(Math.abs(valueAt(run, from)), Math.abs(valueAt(run, to)))
  return Math.max(2, String(widest).length)
}

/** The stretch before this one in the part; undefined for the part's first */
export function previousItemOf(
  content: CountingContent,
  item: Pick<CountingItem, 'itemId'>
): CountingItem | undefined {
  const index = content.items.findIndex((i) => i.itemId === item.itemId)
  return index > 0 ? content.items[index - 1] : undefined
}

/** The stretch before this one in its run (it ends where this one starts); none for a run's first */
export function previousInRunOf(
  content: CountingContent,
  item: Pick<CountingItem, 'run' | 'from'>
): CountingItem | undefined {
  if (item.from === 0) return undefined
  return content.items.find((i) => i.run === item.run && i.count === item.from)
}

/** The stretch as the kid counts it: from `startAt` (where a right try past the last end left her) */
export function shiftedOf(item: CountingItem, startAt: number | undefined): CountingItem {
  return startAt === undefined || startAt === item.from ? item : { ...item, from: startAt }
}

/** A right try's trail: green, and the hops past the end when she went a hop or few on */
export function rightOf(
  run: ChainRun,
  item: CountingItem,
  next: Pick<CountingItem, 'count'> | undefined,
  typed: string
): TrailState {
  const past = typed.length > 0 ? landingOf(run, item, next, Number(typed)) : null
  return past ? { state: 'right', beyond: beyondOf(run, item, past) } : { state: 'right' }
}

/** The hops past a stretch's end: their terms and the value after each */
export function beyondOf(run: ChainRun, item: CountingItem, past: number): Beyond {
  const offsets = Array.from({ length: past }, (_, k) => item.count + 1 + k)
  return { terms: offsets.map((n) => termAt(run, n)), values: offsets.map((n) => valueAt(run, n)) }
}
