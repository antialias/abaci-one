/**
 * Counting by's words on screen (counting by CB8, the copy lock C65–C82):
 * every string the kid or the grown-up reads, filled from the stretch. One
 * place, tested row by row; the views only place them. Pure, client-safe.
 */

import { expectedOf, valueAt } from '../chain'
import type { ChainRun, CountingItem, Diagnosis } from '../content'

/** C68: the answer box's label */
export const WHAT_DOES_IT_SHOW = 'What does your abacus show?'
/** C69: a right check-in */
export const ON_TRACK = 'On track, keep going.'
/** C74: the set gate's button, and the one under C79 */
export const ITS_SET = "It's set"
/** C75: the timed check-in's title */
export const WHERE_ARE_YOU = 'Where are you now?'
/** C76: the timed check-in's line */
export const TYPE_WHAT_IT_SHOWS = 'Type what your abacus shows.'

const isDown = (run: ChainRun) => run.direction === 'down'

/** The stretch's step (a same-step chain's), unsigned */
const stepOf = (run: ChainRun): number => (run.chain.shape === 'same' ? run.chain.step : 1)

/** C80: the set gate */
export function setGateWords(value: number): string {
  return `Set your abacus to ${value}.`
}

/** C65: the prompt's first line */
export function youreOnWords(startValue: number): string {
  return `You're on ${startValue}.`
}

/**
 * The running sum's "1, then 2, then 3": the stretch's own first three
 * numbers, so a stretch from the 10th addition reads "11, then 12, then 13"
 */
function firstThree(item: CountingItem): string {
  const a = item.from + 1
  return `${a}, then ${a + 1}, then ${a + 2}…`
}

/** C66 / C66d / C67 / C67d: the prompt's second line, the cue */
export function cueWords(run: ChainRun, item: CountingItem): string {
  if (item.cue.cue === 'count') {
    return isDown(run)
      ? `Take away ${firstThree(item)} up to ${item.cue.n}.`
      : `Add ${firstThree(item)} up to ${item.cue.n}.`
  }
  return isDown(run)
    ? `Keep taking away ${stepOf(run)} until you go below ${item.cue.target}.`
    : `Keep adding ${stepOf(run)} until you pass ${item.cue.target}.`
}

/** C66 / C66d / C67 / C67d: the prompt's one button */
export function cueButtonWords(run: ChainRun, item: CountingItem): string {
  if (item.cue.cue === 'count') return isDown(run) ? 'I took them all away' : 'I added them all'
  return isDown(run) ? "I'm below it" : 'I passed it'
}

/** C73: the way on after a slip */
export function carryOnWords(value: number): string {
  return `Set ${value} and carry on.`
}

/** A card's three lines: the title, the line under it, and the way on */
export interface CardWords {
  title: string
  line: string
  way: string
}

/** The running sum's stretch in words: "Adding 1 to 10 from 0" / "Taking away 1 to 10 from 55" */
function runningStretch(run: ChainRun, item: CountingItem): string {
  const verb = isDown(run) ? 'Taking away' : 'Adding'
  return `${verb} ${item.from + 1} to ${item.count} from ${valueAt(run, item.from)}`
}

/**
 * C70–C73 (and C70d–C72d counting down, and the running sum's swap): what a
 * wrong check-in's card says, from the slip the chain names (CB3)
 */
export function slipWords(
  run: ChainRun,
  item: CountingItem,
  value: number,
  diagnosis: Diagnosis
): CardWords {
  const expected = expectedOf(run, item)
  const startValue = valueAt(run, item.from)
  const way = carryOnWords(expected)
  const title =
    diagnosis.slip === 'too-many'
      ? (diagnosis.by ?? 1) <= 1
        ? 'One too many.'
        : `${diagnosis.by} too many.`
      : diagnosis.slip === 'too-few'
        ? 'Not there yet.'
        : 'A bead went astray.'
  if (item.cue.cue === 'count') {
    const gets = `${runningStretch(run, item)} gets to ${expected}`
    return {
      title,
      line: diagnosis.slip === 'bead-astray' ? `${gets}, not ${value}.` : `${gets}.`,
      way,
    }
  }
  const { target } = item.cue
  const down = isDown(run)
  switch (diagnosis.slip) {
    case 'too-many':
      return {
        title,
        line: down
          ? `You went below ${target} at ${expected}.`
          : `You passed ${target} at ${expected}.`,
        way,
      }
    case 'too-few':
      return {
        title,
        line: down ? `${value} isn't below ${target}.` : `${value} isn't past ${target}.`,
        way,
      }
    default:
      return {
        title,
        line: down
          ? `Taking away ${stepOf(run)} from ${startValue} gets to ${expected}, not ${value}.`
          : `Counting by ${stepOf(run)} from ${startValue} gets to ${expected}, not ${value}.`,
        way,
      }
  }
}

/** C78: a timed check-in on the chain */
export function timedOnWords(run: ChainRun, item: CountingItem): string {
  if (item.cue.cue === 'count') {
    return isDown(run)
      ? `On track. Keep going until you've taken away ${item.cue.n}.`
      : `On track. Keep going until you've added ${item.cue.n}.`
  }
  return isDown(run)
    ? `On track. Keep going until you go below ${item.cue.target}.`
    : `On track. Keep going until you pass ${item.cue.target}.`
}

/** C79 then C73: a timed check-in off the chain */
export function timedOffWords(value: number, nearestValue: number): CardWords {
  return {
    title: `${value} isn't on the way.`,
    line: `You should be on ${nearestValue}.`,
    way: carryOnWords(nearestValue),
  }
}

/** C82: a summary row's timed mark */
export function timedMarkWords(checkIns: number, offTheWay: number): string {
  if (offTheWay === 1) return 'one check-in off the way'
  if (offTheWay > 1) return `${offTheWay} check-ins off the way`
  return checkIns === 1 ? 'checked in 1 time' : `checked in ${checkIns} times`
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

/** The stretch small (CB7 `ItemCard` compact): the step and the target, `+3 → 20`; the running sum's numbers, `+1…+10` */
export function stretchShortWords(terms: readonly number[], cue: CountingItem['cue']): string {
  const first = terms[0] ?? 0
  if (cue.cue === 'count') return `${signed(first)}…${signed(terms[terms.length - 1] ?? first)}`
  return `${signed(first)} → ${cue.target}`
}

/** A slip in a card's tag: what C70–C72 say, small */
export function slipTagWords(slip: Diagnosis): string {
  switch (slip.slip) {
    case 'too-many':
      return (slip.by ?? 1) <= 1 ? 'one too many' : `${slip.by} too many`
    case 'too-few':
      return 'not there yet'
    case 'bead-astray':
      return 'a bead went astray'
    default:
      return ''
  }
}
