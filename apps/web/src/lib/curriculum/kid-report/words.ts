/**
 * The per-kid report in the words a grown-up reads: one sentence about the
 * kid, the five lines with one sentence each, the "Next session" card, and
 * each line's "where this comes from". Plain words, no percentages ("7 in
 * 10"), and nothing the numbers in the report do not hold: what was counted,
 * never a cause, a trend or a claim about the kid. Days are the reader's
 * days, in the time zone given.
 *
 * Pure: the words of a `KidReport`, nothing else read.
 */

import { getSkillTutorialConfig } from '../skill-tutorial-config'
import { type MoveCard, moveCard } from './cards'
import type { Focus, KidReport, LineId, LineState, Span, Tally } from './reading'
import {
  MIN_ANSWERS,
  MOVE_MIN_PER_GROUP,
  MOVES_MIN_JUDGED,
  QUICK_GETTING_THERE_SECONDS,
  QUICK_MAX_TRY_SECONDS,
  QUICK_MIN_TRY_SECONDS,
  QUICK_YES_SECONDS,
  STEADY_MIN_JUDGED_SESSIONS,
  STEADY_MIN_SUMS_PER_SESSION,
  WINDOW_SESSIONS,
} from './rules'

/** How the words are written: the reader's time zone (an IANA name) */
export interface WordsOptions {
  timeZone: string
}

const UTC: WordsOptions = { timeZone: 'UTC' }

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
 * A move's name: its card's plain name (A56). A skill with no card falls back
 * to its tutorial's title, never a raw id; with neither, "a move with no
 * name yet".
 */
export function moveName(skillId: string): string {
  return (
    moveCard(skillId)?.name ?? getSkillTutorialConfig(skillId)?.title ?? 'a move with no name yet'
  )
}

/**
 * What to do next session when no move stands out, per lowest line, and why
 * that and not more (the owner's approved words, A56)
 */
export const LINE_ADVICE: Readonly<
  Record<Exclude<LineId, 'knowsTheMoves'>, { say: string; why: string }>
> = {
  getsItRight: {
    say: "Sit with them for the first five sums. Ask them to say each number as they set it. Don't correct; just see where the answer goes wrong.",
    why: "The report can't see why a sum went wrong, only that it did. Five watched sums usually show it.",
  },
  quick: {
    say: 'Leave speed alone this week. Speed comes when the moves stop needing thought.',
    why: 'Asking a kid to hurry makes more wrong answers, not faster right ones.',
  },
  steady: {
    say: 'Look at when the off days were: late in the day, after something else, a long session?',
    why: 'The report knows the day went badly, not what was going on that day.',
  },
  holdsNumbers: {
    say: 'Play one round of Flash together and ask what they pictured.',
    why: 'Shown only once Flash has moved the kid off its first setting.',
  },
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** A moment's day in a time zone, as numbers */
export function dayIn(seconds: number, timeZone: string): { y: number; m: number; d: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(new Date(seconds * 1000))
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value)
  return { y: n('year'), m: n('month'), d: n('day') }
}

/** A moment's day in plain words, in the reader's time zone: "6 Dec 2026" */
export function dayWords(seconds: number, options: WordsOptions = UTC): string {
  const { y, m, d } = dayIn(seconds, options.timeZone)
  return `${d} ${MONTHS[m - 1]} ${y}`
}

/** A moment's time of day in the reader's time zone: "7:42 pm" */
export function clockWords(seconds: number, options: WordsOptions = UTC): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: options.timeZone,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
    .format(new Date(seconds * 1000))
    .replace(/\u202f|\s/g, ' ')
    .replace(/ (AM|PM)$/, (_, ap: string) => ` ${ap.toLowerCase()}`)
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

/** "1 sum", "3 sums" */
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
/** "3 of 4" */
const of = (t: Tally) => `${t.right} of ${t.of}`
/** A half's tally: "3 of 4 right", or "none yet" */
const tallyWords = (t: Tally) => (t.of === 0 ? 'none yet' : `${of(t)} right`)

function spanWords(span: Span, o: WordsOptions): string {
  if (span.first === null || span.last === null) return 'no sessions'
  const first = dayWords(span.first, o)
  const last = dayWords(span.last, o)
  return `${count(span.sessions, 'session', 'sessions')}, ${first === last ? first : `${first} to ${last}`}`
}

/** "Newer 10 sessions, …: …; older …: …", or what there is of them */
function newerOlder(r: KidReport, o: WordsOptions, newer: string, older: string): string {
  if (r.newerSpan.sessions === 0) return 'No sessions to split into newer and older.'
  const newerPart = `Newer ${spanWords(r.newerSpan, o)}: ${newer}`
  if (r.olderSpan.sessions === 0) return `${newerPart}; no older sessions in the window.`
  return `${newerPart}; older ${spanWords(r.olderSpan, o)}: ${older}.`
}

// ============================================================================
// The kid, the lines, the card
// ============================================================================

function aboutTheKid(r: KidReport, o: WordsOptions): string {
  if (r.window.sessions === 0 || r.window.last === null) {
    return `No finished practice with answers up to ${dayWords(r.asOf, o)}, so there is nothing to say yet.`
  }
  const daysSince = Math.floor((r.asOf - r.window.last) / 86400)
  const sums =
    r.usual.of > 0
      ? `; ${of(r.usual)} ${r.usual.of === 1 ? 'sum was' : 'sums were'} marked right (${inTen(r.usual)})`
      : '; none of them were sums'
  const gap = daysSince >= 7 ? `; the last session was ${daysSince} days before this report` : ''
  return `Read from this kid's last ${spanWords(r.window, o)}: ${count(r.answers, 'answer', 'answers')}${sums}${gap}.`
}

function getsItRight(r: KidReport, o: WordsOptions): [string, string] {
  const l = r.getsItRight
  const say =
    l.state !== 'not-enough-yet'
      ? `${of(l.tally)} sums we can check came out right with no help (${inTen(l.tally)}).`
      : l.tally.of === 0
        ? `No sums we can check yet; this line needs ${MIN_ANSWERS}.`
        : `Only ${count(l.tally.of, 'sum', 'sums')} we can check so far; this line needs ${MIN_ANSWERS}.`
  const leftOut =
    l.leftOut > 0
      ? `${count(l.leftOut, 'Abacus or Visualize sum', 'Abacus and Visualize sums')} without that record ${l.leftOut === 1 ? 'is' : 'are'} left out. `
      : ''
  const from =
    'Counts Linear sums, and Abacus and Visualize sums only where the app kept a record of every key pressed; ' +
    'a sum where the app turned a key away does not count as right. ' +
    leftOut +
    newerOlder(r, o, tallyWords(l.newer), tallyWords(l.older))
  return [say, from]
}

/** A move's plain name inside a sentence, in curly quotes: “Adding 6 when there's no room” */
export function quotedMoveName(skillId: string): string {
  return `“${moveName(skillId)}”`
}

/** Quoted names as a list: “A”, “B” and “C”; past three, “A”, “B”, “C” and 2 more */
export function listMoves(names: readonly string[]): string {
  const q = names.map((n) => `“${n}”`)
  if (q.length <= 1) return q.join('')
  if (q.length <= 3) return `${q.slice(0, -1).join(', ')} and ${q[q.length - 1]}`
  return `${q.slice(0, 3).join(', ')} and ${q.length - 3} more`
}

function knowsTheMoves(r: KidReport, o: WordsOptions): [string, string] {
  const l = r.knowsTheMoves
  const j = l.judged.length
  const compared = `${count(j, 'move', 'moves')} compared`
  let say: string
  if (l.standingOut.length === 1) {
    say = `Sums that need ${quotedMoveName(l.standingOut[0].skillId)} came out wrong much more often than this kid's other sums (${compared}).`
  } else if (l.standingOut.length > 1) {
    const names = listMoves(l.standingOut.map((m) => moveName(m.skillId)))
    say = `For ${l.standingOut.length} moves, sums that need the move came out wrong much more often than this kid's other sums: ${names} (${compared}).`
  } else if (l.state === 'yes') {
    say = `No one move's sums came out wrong much more often than this kid's other sums (${compared}).`
  } else {
    say =
      j === 0
        ? `No move has enough sums with it and without it to compare yet; this line needs ${MOVES_MIN_JUDGED}.`
        : `Only ${count(j, 'move has', 'moves have')} enough sums with and without it to compare; this line needs ${MOVES_MIN_JUDGED}.`
  }
  if (l.tooNew > 0) {
    say += ` ${count(l.tooNew, 'move has', 'moves have')} too few sums to compare.`
  }
  const biggest = l.judged
    .filter((m) => m.gap > 0)
    .slice(0, 3)
    .map(
      (m) => `${quotedMoveName(m.skillId)}: ${of(m.with)} right with it, ${of(m.without)} without`
    )
    .join('; ')
  const half = (t: { judged: number; standingOut: number }) =>
    t.judged === 0 ? 'none compared' : `${t.judged} compared, ${t.standingOut} far behind`
  const from =
    (l.sums > 0
      ? `From ${count(l.sums, 'Abacus or Visualize sum', 'Abacus and Visualize sums')}. `
      : 'No Abacus or Visualize sums in these sessions. ') +
    `A move is compared when ${MOVE_MIN_PER_GROUP} or more sums needed it and ${MOVE_MIN_PER_GROUP} or more did not. ` +
    (l.inNearlyEverySum > 0
      ? `${count(l.inNearlyEverySum, 'move is', 'moves are')} in nearly every sum, so there is nothing to compare ${l.inNearlyEverySum === 1 ? 'it' : 'them'} with. `
      : '') +
    (biggest ? `The biggest gaps: ${biggest}. ` : '') +
    newerOlder(r, o, half(l.newer), half(l.older))
  return [say, from]
}

function steady(r: KidReport, o: WordsOptions): [string, string] {
  const l = r.steady
  let say: string
  if (l.state === 'not-enough-yet') {
    say =
      l.judged === 0
        ? `No session had ${STEADY_MIN_SUMS_PER_SESSION} or more sums yet; this line needs ${STEADY_MIN_JUDGED_SESSIONS}.`
        : `Only ${count(l.judged, 'session', 'sessions')} had ${STEADY_MIN_SUMS_PER_SESSION} or more sums; this line needs ${STEADY_MIN_JUDGED_SESSIONS}.`
  } else if (l.offDays === 0) {
    say = `None of the ${l.judged} sessions we can judge was an off day, much worse than this kid's usual.`
  } else {
    say = `${l.offDays} of the ${l.judged} sessions we can judge ${l.offDays === 1 ? 'was an off day' : 'were off days'}, much worse than this kid's usual.`
  }
  const usual =
    r.usual.of > 0
      ? `${of(r.usual)} ${r.usual.of === 1 ? 'sum' : 'sums'} marked right (${inTen(r.usual)})`
      : 'no sums'
  const half = (t: { judged: number; offDays: number }) =>
    t.judged === 0 ? 'none judged' : `${t.judged} judged, ${t.offDays} off`
  const when =
    l.offDaysAt.length > 0
      ? `The off ${l.offDaysAt.length === 1 ? 'day' : 'days'}: ${l.offDaysAt
          .map((t) => `${dayWords(t, o)} (finished ${clockWords(t, o)})`)
          .join(', ')}. `
      : ''
  const from =
    `The usual: ${usual}. A session is judged when it has ${STEADY_MIN_SUMS_PER_SESSION} or more sums; ` +
    'an off day is one whose share right is more than 2 in 10 below the usual. ' +
    when +
    newerOlder(r, o, half(l.newer), half(l.older))
  return [say, from]
}

function quick(r: KidReport, o: WordsOptions): [string, string] {
  const l = r.quick
  const say =
    l.state !== 'not-enough-yet' && l.secondsPerNumber !== null
      ? `On right Abacus sums this kid took about ${secondsWords(l.secondsPerNumber)} a number (the middle of ${l.timedRight} timed sums).`
      : l.timedRight === 0
        ? `No right Abacus sums with a usable time yet; this line needs ${MIN_ANSWERS}.`
        : `Only ${count(l.timedRight, 'right Abacus sum', 'right Abacus sums')} with a usable time so far; this line needs ${MIN_ANSWERS}.`
  const half = (q: { secondsPerNumber: number | null; timedRight: number }) =>
    q.secondsPerNumber === null
      ? 'no timed sums'
      : `${secondsWords(q.secondsPerNumber)} a number over ${q.timedRight}`
  const from =
    'Time to answer divided by how many numbers the sum has; ' +
    `times under ${secondsWords(QUICK_MIN_TRY_SECONDS)} or over ${secondsWords(QUICK_MAX_TRY_SECONDS)}, and times the app cut short as idle, are left out (a time a grown-up corrected is read as corrected). ` +
    `Yes at ${secondsWords(QUICK_YES_SECONDS)} a number or less, getting there at ${secondsWords(QUICK_GETTING_THERE_SECONDS)} or less. ` +
    newerOlder(r, o, half(l.newer), half(l.older))
  return [say, from]
}

function holdsNumbers(r: KidReport, o: WordsOptions): [string, string] {
  const l = r.holdsNumbers
  const seen = l.settings.map((s) => `${s.setting.words}: ${of(s)} right`).join('; ')
  let say: string
  if (l.tally.of === 0) {
    say = l.answersEver === 0 ? 'No Flash answers yet.' : 'No Flash answers in these sessions.'
  } else if (!l.everPastFirstSetting) {
    say = `No mark until Flash moves past where it starts. In these sessions: ${seen}.`
  } else if (l.state === 'no-bar-yet') {
    say = `No mark is set for this line yet. In these sessions: ${seen}.`
  } else if (l.state === 'not-enough-yet') {
    say = `Only ${count(l.tally.of, 'Flash answer', 'Flash answers')} in these sessions: ${seen}; this line needs ${MIN_ANSWERS}.`
  } else {
    say = `${of(l.tally)} Flash answers right (${inTen(l.tally)}): ${seen}.`
  }
  const from = `Flash answers in the window: ${tallyWords(l.tally)}. ${newerOlder(r, o, tallyWords(l.newer), tallyWords(l.older))}`
  return [say, from]
}

/** The "Next session" card */
export function focusWords(focus: Focus): string {
  switch (focus.kind) {
    case 'move': {
      const m = focus.move
      const card = moveCard(m.skillId)
      const teach = card
        ? `Teach it: ${card.name}. ${card.sum}: "${card.say}"`
        : `Teach it: ${moveName(m.skillId)}.`
      return `${teach} Sums that need it came out right ${of(m.with)} times; this kid's other sums ${of(m.without)}.`
    }
    case 'line':
      return `The lowest line is ${LINE_NAMES[focus.line]} (${STATE_WORDS[focus.mark]}). ${LINE_ADVICE[focus.line].say}`
    case 'nothing-to-fix':
      return 'Nothing to fix: every line with enough to go on says yes.'
    case 'not-enough-yet':
      return 'Not enough practice yet to pick one thing.'
  }
}

/** Why the "Next session" advice is that and not more, or null (only a line's advice has one) */
export function focusWhy(focus: Focus): string | null {
  return focus.kind === 'line' ? LINE_ADVICE[focus.line].why : null
}

/** The focus move's card, or null (no move is the focus, or it has no card) */
export function focusCard(focus: Focus): MoveCard | null {
  return focus.kind === 'move' ? moveCard(focus.move.skillId) : null
}

/** A card in words: name, sum, the steps with their captions, what, say */
export function moveCardWords(card: MoveCard): string {
  const steps = card.values.map((v, i) =>
    i === 0 ? `Start: ${v}` : `Step ${i}: ${card.captions[i]} (the abacus shows ${v})`
  )
  return [
    `${card.name} (${card.family})`,
    `  A sum to try: ${card.sum}`,
    ...steps.map((s) => `  ${s}`),
    `  What is happening: ${card.what}`,
    `  Say: ${card.say}`,
  ].join('\n')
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

/** The first glance: the sentence about the kid, the five lines, the card */
export function kidReportGlance(report: KidReport, options: WordsOptions = UTC): string {
  return kidReportWords(report, options).split('\n\nWhere this comes from')[0]
}

/** The report in words, as a grown-up reads it, days in the reader's time zone */
export function kidReportWords(report: KidReport, options: WordsOptions = UTC): string {
  const o = options
  const lines: [LineId, [string, string]][] = [
    ['getsItRight', getsItRight(report, o)],
    ['knowsTheMoves', knowsTheMoves(report, o)],
    ['steady', steady(report, o)],
    ['quick', quick(report, o)],
    ['holdsNumbers', holdsNumbers(report, o)],
  ]
  const out: string[] = [aboutTheKid(report, o), '']
  for (const [id, [say]] of lines) {
    out.push(`${LINE_NAMES[id]}: ${STATE_WORDS[report[id].state]}. ${say}`)
  }
  out.push('', `Next session: ${focusWords(report.focus)}`)
  const why = focusWhy(report.focus)
  if (why) out.push(`Why this and not more: ${why}`)
  out.push('', 'Where this comes from')
  const unread =
    report.unreadableSessions > 0
      ? ` ${count(report.unreadableSessions, 'session could not be read and is', 'sessions could not be read and are')} left out.`
      : ''
  out.push(
    `  The window: ${spanWords(report.window, o)} (the last ${WINDOW_SESSIONS} finished sessions at most).${unread}`
  )
  for (const [id, [, from]] of lines) out.push(`  ${LINE_NAMES[id]}: ${from}`)
  return out.join('\n')
}
