/**
 * Counting by's words on screen (counting by CB8, amended A39): since A39 a
 * kid reads none. The trail says the task with numerals, signs and drawn
 * abacuses; what is left in words is one small line for a grown-up at the
 * top of the card (C93–C98), the accessible names of the answer box and the
 * two buttons, and the cards a grown-up reads in the summary and browse.
 * One place, tested row by row; the views only place them. Pure,
 * client-safe.
 */

import { expectedOf, valueAt } from '../chain'
import type { ChainRun, CountingItem, Diagnosis } from '../content'

/** C68: the answer box's accessible name */
export const WHAT_DOES_IT_SHOW = 'What does your abacus show?'
/** C74: the tick's accessible name, after a wrong stretch */
export const ITS_SET = "It's set"
/** The ✓ button's accessible name, with no keypad on screen */
export const SUBMIT = 'Submit'

const isDown = (run: ChainRun) => run.direction === 'down'

/** The stretch's step (a same-step chain's), unsigned */
const stepOf = (run: ChainRun): number => (run.chain.shape === 'same' ? run.chain.step : 1)

/**
 * The running sum's first numbers: "1, then 2, then 3…" for a run's first
 * stretch, "31, then 32…" for a later one (the sketches' lines)
 */
function firstNumbers(item: CountingItem): string {
  const a = item.from + 1
  return item.from === 0 ? `${a}, then ${a + 1}, then ${a + 2}…` : `${a}, then ${a + 1}…`
}

const TYPE_IT = 'Type what your abacus shows.'

/**
 * C93–C96: the grown-up's line over a stretch: `Add 3 each hop. Type what
 * your abacus shows.`, `Take away 4 each hop. …`, `Add 1, then 2, then 3…
 * up to 10. …`, `Add 31, then 32… up to 40. …`
 */
export function grownLineWords(run: ChainRun, item: CountingItem): string {
  if (run.chain.shape === 'running') {
    return `${isDown(run) ? 'Take away' : 'Add'} ${firstNumbers(item)} up to ${item.count}. ${TYPE_IT}`
  }
  return `${isDown(run) ? 'Take away' : 'Add'} ${stepOf(run)} each hop. ${TYPE_IT}`
}

/**
 * C97–C98: the grown-up's line over a wrong stretch held until the tick:
 * `Counting by 3 from 12 gets to 21. Set 21 and carry on.`, `Taking away 4
 * from 47 gets to 31. …`, `Adding 31 to 40 from 465 gets to 820. …`; at a
 * run's end (`carryOn` false), the first sentence alone
 */
export function heldLineWords(run: ChainRun, item: CountingItem, carryOn = true): string {
  const expected = expectedOf(run, item)
  const start = valueAt(run, item.from)
  // A run's last stretch: the next run starts from its own start, nothing to set
  const way = carryOn ? ` Set ${expected} and carry on.` : ''
  if (run.chain.shape === 'running') {
    const verb = isDown(run) ? 'Taking away' : 'Adding'
    return `${verb} ${item.from + 1} to ${item.count} from ${start} gets to ${expected}.${way}`
  }
  return isDown(run)
    ? `Taking away ${stepOf(run)} from ${start} gets to ${expected}.${way}`
    : `Counting by ${stepOf(run)} from ${start} gets to ${expected}.${way}`
}

/** C82: a summary row's mark for the check-ins on the way */
export function onTheWayMarkWords(checkIns: number, offTheWay: number): string {
  if (offTheWay === 1) return 'one check-in off the way'
  if (offTheWay > 1) return `${offTheWay} check-ins off the way`
  return checkIns === 1 ? 'checked in once' : `checked in ${checkIns} times`
}

/** A term as the cards write it: +3, −3 */
const signed = (t: number) => (t < 0 ? `−${Math.abs(t)}` : `+${t}`)

/** The stretch as a line (CB7 cards): `12 → +3 +3 +3 → 21` */
export function stretchLineWords(
  startValue: number,
  terms: readonly number[],
  end: number
): string {
  return `${startValue} → ${terms.map(signed).join(' ')} → ${end}`
}

/**
 * The stretch small (CB7 `ItemCard` compact): the step and where it ends,
 * `+3 → 21`; the running sum's numbers, `+1…+10`
 */
export function stretchShortWords(terms: readonly number[], end: number, running: boolean): string {
  const first = terms[0] ?? 0
  if (running) return `${signed(first)}…${signed(terms[terms.length - 1] ?? first)}`
  return `${signed(first)} → ${end}`
}

/** A slip in a card's tag (C70–C72, small): what a wrong stretch was */
export function slipTagWords(slip: Diagnosis): string {
  switch (slip.slip) {
    case 'too-many':
      return (slip.by ?? 1) <= 1 ? 'one hop too many' : `${slip.by} hops too many`
    case 'too-few':
      return 'not there yet'
    case 'bead-astray':
      return 'a bead went astray'
    default:
      return ''
  }
}
