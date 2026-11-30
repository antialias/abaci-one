/**
 * Times tables' items (multiply-divide §6.4): passes over the level's lines,
 * as Friends' are, a line never twice in a row. A pass deals every line of
 * the level once, and a line the kid's history shows shaky three times, in a
 * random order: each draw takes one of the pass's cards left at random,
 * never the line just shown. When a pass has only cards of the line just
 * shown left, they wait in the next pass's deck. Pure but for the random
 * draws and the ids. Never throws.
 */

import type { TimesTablesFact, TimesTablesItem } from './content'
import { timesTablesLevel } from './levels'

/** A line's id, `'3x4'` (3 fours), as `KidFacts.tableFacts` keys it (`kukuLineId` in `parts/soroban`) */
export const lineIdOf = (fact: TimesTablesFact): string => `${fact.a}x${fact.b}`

/** The lines a level draws: each of its tables times 2 to 9, in both orders, each line once */
export function timesTablesLinesOf(level: number): TimesTablesFact[] {
  const { tables } = timesTablesLevel(level)
  const lines = new Map<string, TimesTablesFact>()
  for (const t of tables) {
    for (let n = 2; n <= 9; n++) {
      for (const fact of [
        { a: t, b: n },
        { a: n, b: t },
      ]) {
        lines.set(lineIdOf(fact), fact)
      }
    }
  }
  return [...lines.values()].sort((x, y) => x.a - y.a || x.b - y.b)
}

/** Copies of a shaky line in one pass (§6.4) */
const SHAKY_COPIES = 3

/** `count` items at `level`; `shaky` = the line ids the kid's history shows shaky */
export function timesTablesItems(
  level: number,
  count: number,
  shaky: ReadonlySet<string> = new Set(),
  random: () => number = Math.random,
  newId: () => string = () => crypto.randomUUID()
): TimesTablesItem[] {
  const lines = timesTablesLinesOf(level)
  const pass = lines.flatMap((line) =>
    Array<TimesTablesFact>(shaky.has(lineIdOf(line)) ? SHAKY_COPIES : 1).fill(line)
  )
  const items: TimesTablesItem[] = []
  const deck: TimesTablesFact[] = []
  let previous: string | null = null
  while (items.length < count) {
    let open = deck.flatMap((line, i) => (lineIdOf(line) === previous ? [] : [i]))
    if (open.length === 0) {
      deck.push(...pass)
      open = deck.flatMap((line, i) => (lineIdOf(line) === previous ? [] : [i]))
    }
    const at = open[Math.min(open.length - 1, Math.floor(random() * open.length))]
    const [line] = deck.splice(at, 1)
    items.push({ itemId: newId(), a: line.a, b: line.b })
    previous = lineIdOf(line)
  }
  return items
}
