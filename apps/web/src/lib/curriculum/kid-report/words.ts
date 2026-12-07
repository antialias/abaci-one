/**
 * The per-kid report in the words a grown-up reads: one sentence about the
 * kid, the five lines with one sentence each, the "Next session" card, and
 * each line's "where this comes from". Plain words, no percentages ("7 in
 * 10"), and nothing the numbers in the report do not say.
 *
 * Pure: the words of a `KidReport`, nothing else read.
 */

import { getSkillTutorialConfig } from '../skill-tutorial-config'
import type { FlashSetting } from './answers'
import type { Focus, KidReport, LineId, LineState, Span, Tally } from './reading'
import {
  FLASH_FIRST_SETTING,
  WINDOW_SESSIONS,
  MIN_ANSWERS,
  MOVE_MIN_PER_GROUP,
  MOVES_MIN_JUDGED,
  QUICK_GETTING_THERE_SECONDS,
  QUICK_MAX_TRY_SECONDS,
  QUICK_MIN_TRY_SECONDS,
  QUICK_YES_SECONDS,
  STEADY_MIN_JUDGED_SESSIONS,
  STEADY_MIN_SUMS_PER_SESSION,
} from './rules'

/** The lines' names (the owner's) */
export const LINE_NAMES: Readonly<Record<LineId, string>> = {
  getsItRight: 'Gets it right',
  knowsTheMoves: 'Knows the moves',
  steady: 'Steady day to day',
  quick: 'Quick',
  holdsNumbers: 'Holds numbers in the head',
}

const STATE_WORDS: Readonly<Record<LineState, string>> = {
  yes: 'yes',
  'getting-there': 'getting there',
  'not-yet': 'not yet',
  'not-enough-yet': 'not enough yet',
  'no-bar-yet': 'no mark yet',
}

/**
 * A move's name. For now its skill id and its tutorial's title; plain names
 * are a later step, and only this function changes then.
 */
export function moveName(skillId: string): string {
  const title = getSkillTutorialConfig(skillId)?.title
  return title ? `${skillId} ("${title}")` : skillId
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** A day (UTC) in plain words: "6 Dec 2026" */
export function dayWords(seconds: number): string {
  const d = new Date(seconds * 1000)
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`
}

/** A share in tenths, never a percentage: "about 7 in 10", "all", "almost none" */
export function inTen(t: Tally): string {
  if (t.of === 0 || t.right === 0) return 'none'
  if (t.right === t.of) return 'all'
  const n = Math.round((10 * t.right) / t.of)
  if (n >= 10) return 'almost all'
  if (n <= 0) return 'almost none'
  return `about ${n} in 10`
}

/** Seconds in plain words: one decimal under 10, whole above */
export function secondsWords(s: number): string {
  const shown = s < 10 ? (Math.round(s * 10) / 10).toString() : Math.round(s).toString()
  return `${shown} ${shown === '1' ? 'second' : 'seconds'}`
}

const of = (t: Tally) => `${t.right} of ${t.of}`
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

function settingWords(s: FlashSetting): string {
  return `${plural(s.numbers, 'number', 'numbers')}, ${secondsWords(s.perTermMs / 1000)} each`
}

function spanWords(span: Span): string {
  if (span.first === null || span.last === null) return 'no sessions'
  const days =
    dayWords(span.first) === dayWords(span.last)
      ? dayWords(span.first)
      : `${dayWords(span.first)} to ${dayWords(span.last)}`
  return `${plural(span.sessions, 'session', 'sessions')}, ${days}`
}

/** "newer 10 sessions: …; older 10: …", or what there is of them */
function newerOlder(report: KidReport, newer: string, older: string): string {
  const n = report.newerSpan.sessions
  const o = report.olderSpan.sessions
  if (n === 0) return 'No sessions to split into newer and older.'
  const newerPart = `Newer ${spanWords(report.newerSpan)}: ${newer}`
  if (o === 0) return `${newerPart}; no older sessions in the window.`
  return `${newerPart}; older ${spanWords(report.olderSpan)}: ${older}.`
}

// ============================================================================
// The kid, the lines, the card
// ============================================================================

function aboutTheKid(r: KidReport): string {
  if (r.window.sessions === 0 || r.window.last === null) {
    return `No finished practice with answers up to ${dayWords(r.asOf)}, so there is nothing to say yet.`
  }
  const daysSince = Math.floor((r.asOf - r.window.last) / 86400)
  const sums =
    r.usual.of > 0
      ? `; ${of(r.usual)} sums were marked right (${inTen(r.usual)})`
      : '; none of them were sums'
  const gap = daysSince >= 7 ? `; the last session was ${daysSince} days before this report` : ''
  return `Read from this kid's last ${spanWords(r.window)}: ${plural(r.answers, 'answer', 'answers')}${sums}${gap}.`
}

function getsItRight(r: KidReport): [string, string] {
  const l = r.getsItRight
  const say =
    l.state === 'not-enough-yet'
      ? `Only ${plural(l.tally.of, 'sum', 'sums')} we can check so far; this line needs ${MIN_ANSWERS}.`
      : `${of(l.tally)} sums we can check came out right with no help (${inTen(l.tally)}).`
  const from =
    'Counts Linear sums, and Abacus and Visualize sums only where the app kept a record of every key pressed; ' +
    'a sum where the app turned a key away does not count as right. ' +
    `${plural(l.leftOut, 'Abacus or Visualize sum', 'Abacus and Visualize sums')} without that record ${l.leftOut === 1 ? 'is' : 'are'} left out. ` +
    newerOlder(r, `${of(l.newer)} right`, `${of(l.older)} right`)
  return [say, from]
}

function listMoves(names: readonly string[]): string {
  if (names.length <= 3) return names.join(', ')
  return `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`
}

function knowsTheMoves(r: KidReport): [string, string] {
  const l = r.knowsTheMoves
  const j = l.judged.length
  const tooNew =
    l.tooNew === 0
      ? 'no move is too new to judge'
      : `${plural(l.tooNew, 'move is', 'moves are')} too new to judge`
  let say: string
  if (l.state === 'not-enough-yet') {
    const some = j === 0 ? 'No move has' : `Only ${plural(j, 'move has', 'moves have')}`
    say = `${some} enough sums with and without it to compare; this line needs ${MOVES_MIN_JUDGED}, and ${tooNew}.`
  } else if (l.standingOut.length === 0) {
    say = `None of the ${j} moves we can compare makes sums go wrong much more often than other sums; ${tooNew}.`
  } else {
    const names = listMoves(l.standingOut.map((m) => moveName(m.skillId)))
    say = `${l.standingOut.length} of the ${j} moves we can compare ${l.standingOut.length === 1 ? 'makes' : 'make'} sums go wrong much more often than other sums: ${names}; ${tooNew}.`
  }
  const biggest = l.judged
    .filter((m) => m.gap > 0)
    .slice(0, 3)
    .map((m) => `${moveName(m.skillId)}: ${of(m.with)} right with it, ${of(m.without)} without`)
    .join('; ')
  const from =
    `From ${plural(l.sums, 'Abacus or Visualize sum', 'Abacus and Visualize sums')}. ` +
    `A move is compared when ${MOVE_MIN_PER_GROUP} or more sums needed it and ${MOVE_MIN_PER_GROUP} or more did not. ` +
    (l.inNearlyEverySum > 0
      ? `${plural(l.inNearlyEverySum, 'move is', 'moves are')} in nearly every sum, so there is nothing to compare ${l.inNearlyEverySum === 1 ? 'it' : 'them'} with. `
      : '') +
    (biggest ? `The biggest gaps: ${biggest}. ` : '') +
    newerOlder(
      r,
      `${l.newer.judged} compared, ${l.newer.standingOut} far behind`,
      `${l.older.judged} compared, ${l.older.standingOut} far behind`
    )
  return [say, from]
}

function steady(r: KidReport): [string, string] {
  const l = r.steady
  const say =
    l.state === 'not-enough-yet'
      ? `Only ${plural(l.judged, 'session', 'sessions')} had ${STEADY_MIN_SUMS_PER_SESSION} or more sums; this line needs ${STEADY_MIN_JUDGED_SESSIONS}.`
      : `${l.offDays} of the ${l.judged} sessions we can judge ${l.offDays === 1 ? 'was an off day' : 'were off days'}, much worse than usual.`
  const usual = r.usual.of > 0 ? `${of(r.usual)} sums marked right (${inTen(r.usual)})` : 'no sums'
  const from =
    `The usual: ${usual}. A session is judged when it has ${STEADY_MIN_SUMS_PER_SESSION} or more sums; ` +
    'an off day is one whose share right is more than 2 in 10 below the usual. ' +
    newerOlder(
      r,
      `${l.newer.judged} judged, ${l.newer.offDays} off`,
      `${l.older.judged} judged, ${l.older.offDays} off`
    )
  return [say, from]
}

function quick(r: KidReport): [string, string] {
  const l = r.quick
  const say =
    l.state === 'not-enough-yet' || l.secondsPerNumber === null
      ? `Only ${plural(l.timedRight, 'right Abacus sum', 'right Abacus sums')} with a usable time so far; this line needs ${MIN_ANSWERS}.`
      : `On right Abacus sums this kid takes about ${secondsWords(l.secondsPerNumber)} a number (the middle of ${l.timedRight} timed sums).`
  const half = (q: { secondsPerNumber: number | null; timedRight: number }) =>
    q.secondsPerNumber === null
      ? 'no timed sums'
      : `${secondsWords(q.secondsPerNumber)} a number over ${q.timedRight}`
  const from =
    'Time to answer divided by how many numbers the sum has; ' +
    `times under ${secondsWords(QUICK_MIN_TRY_SECONDS)} or over ${secondsWords(QUICK_MAX_TRY_SECONDS)}, and times the app cut short as idle, are left out. ` +
    `Yes at ${secondsWords(QUICK_YES_SECONDS)} a number or less, getting there at ${secondsWords(QUICK_GETTING_THERE_SECONDS)} or less. ` +
    newerOlder(r, half(l.newer), half(l.older))
  return [say, from]
}

function holdsNumbers(r: KidReport): [string, string] {
  const l = r.holdsNumbers
  const seen = l.settings.map((s) => `${settingWords(s.setting)}: ${of(s)} right`).join('; ')
  const first = settingWords({
    numbers: FLASH_FIRST_SETTING.numbers,
    perTermMs: FLASH_FIRST_SETTING.perTermMs,
  })
  let say: string
  if (l.tally.of === 0) {
    say = l.everPastFirstSetting
      ? 'No Flash in these sessions.'
      : `No Flash in these sessions, and never past its first setting (${first}).`
  } else if (!l.everPastFirstSetting) {
    say = `Only Flash's first setting so far, which every kid starts on: ${seen}.`
  } else if (l.state === 'no-bar-yet') {
    say = `Flash so far: ${seen}. No mark is set for this line yet.`
  } else if (l.state === 'not-enough-yet') {
    say = `Only ${plural(l.tally.of, 'Flash answer', 'Flash answers')} so far: ${seen}; this line needs ${MIN_ANSWERS}.`
  } else {
    say = `${of(l.tally)} Flash answers right (${inTen(l.tally)}): ${seen}.`
  }
  const from = `Flash answers in the window: ${of(l.tally)} right. ${newerOlder(r, `${of(l.newer)} right`, `${of(l.older)} right`)}`
  return [say, from]
}

/** The "Next session" card */
export function focusWords(focus: Focus): string {
  switch (focus.kind) {
    case 'move': {
      const m = focus.move
      return `Practise the move ${moveName(m.skillId)}. Sums that need it came out right ${of(m.with)} times; other sums ${of(m.without)}.`
    }
    case 'line':
      return `The lowest line is ${LINE_NAMES[focus.line]} (${STATE_WORDS[focus.mark]}); work on that.`
    case 'nothing-to-fix':
      return 'Nothing to fix: every line with enough to go on says yes.'
    case 'not-enough-yet':
      return 'Not enough practice yet to pick one thing.'
  }
}

/** The plain word of a line's state */
export function stateWords(state: LineState): string {
  return STATE_WORDS[state]
}

/** The short name of the focus, for a trace */
export function focusShort(focus: Focus): string {
  switch (focus.kind) {
    case 'move':
      return `move ${focus.move.skillId}`
    case 'line':
      return LINE_NAMES[focus.line]
    case 'nothing-to-fix':
      return 'nothing to fix'
    case 'not-enough-yet':
      return 'not enough yet'
  }
}

/** The report in words, as a grown-up reads it */
export function kidReportWords(report: KidReport): string {
  const lines: [LineId, [string, string]][] = [
    ['getsItRight', getsItRight(report)],
    ['knowsTheMoves', knowsTheMoves(report)],
    ['steady', steady(report)],
    ['quick', quick(report)],
    ['holdsNumbers', holdsNumbers(report)],
  ]
  const out: string[] = [aboutTheKid(report), '']
  for (const [id, [say]] of lines) {
    out.push(`${LINE_NAMES[id]}: ${STATE_WORDS[report[id].state]}. ${say}`)
  }
  out.push('', `Next session: ${focusWords(report.focus)}`, '', 'Where this comes from')
  out.push(
    `  The window: ${spanWords(report.window)} (the last ${WINDOW_SESSIONS} finished sessions at most).`
  )
  for (const [id, [, from]] of lines) out.push(`  ${LINE_NAMES[id]}: ${from}`)
  return out.join('\n')
}
