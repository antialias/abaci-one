/**
 * Read the abacus's items (practice-kinds §5.2, A28.8): numbers with exactly
 * the level's columns, no number twice in a row. Pure but for the random
 * draws and the ids.
 */

import { PLACE_SKILLS, type ReadAbacusItem } from './content'
import { readAbacusLevel } from './levels'

function draw(columns: number, random: () => number): number {
  const min = columns === 1 ? 1 : 10 ** (columns - 1)
  const max = 10 ** columns - 1
  return min + Math.floor(random() * (max - min + 1))
}

/** One item: its value, its columns' digits (leftmost first), its place tags (ones first) */
export function readAbacusItemOf(itemId: string, value: number, columns: number): ReadAbacusItem {
  const beads = String(value).padStart(columns, '0').split('').map(Number)
  return { itemId, columns, beads, value, skills: PLACE_SKILLS.slice(0, columns) }
}

/** `count` items at `level` */
export function readAbacusItems(
  level: number,
  count: number,
  random: () => number = Math.random,
  newId: () => string = () => crypto.randomUUID()
): ReadAbacusItem[] {
  const { columns } = readAbacusLevel(level)
  const items: ReadAbacusItem[] = []
  let previous: number | null = null
  for (let i = 0; i < count; i++) {
    let value = draw(columns, random)
    // One column has nine numbers: a repeat is redrawn a few times, then kept
    for (let tries = 0; value === previous && tries < 8; tries++) value = draw(columns, random)
    items.push(readAbacusItemOf(newId(), value, columns))
    previous = value
  }
  return items
}
