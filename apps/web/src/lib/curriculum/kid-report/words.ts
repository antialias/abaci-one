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

/** One half of the window on the page: "Newer 10 sessions" | "12 Oct 2026 to 5 Dec 2026: …" */
export interface HalfWords {
  label: string
  value: string
}

function halfWords(
  span: Span,
  o: WordsOptions,
  which: 'Newer' | 'Older',
  tally: string
): HalfWords {
  const first = span.first === null ? '' : dayWords(span.first, o)
  const last = span.last === null ? '' : dayWords(span.last, o)
  return {
    label: `${which} ${count(span.sessions, 'session', 'sessions')}`,
    value: `${first === last ? first : `${first} to ${last}`}: ${tally}`,
  }
}

/** A gap the moves line counted, for its table */
export interface GapWords {
  skillId: string
  name: string
  with: Tally
  without: Tally
  /** The move stands out (rule 5) */
  standsOut: boolean
}

/** A line's words, in pieces a page can lay out */
interface LineParts {
  say: string
  /** "Where this comes from": the rule and what was counted */
  lead: string
  /** What follows the lead in the text (the biggest gaps, the off days), '' with none */
  middle: string
  /** The newer and older halves, as one sentence */
  halvesText: string
  /** The halves on the page; empty with no sessions */
  halves: HalfWords[]
  /** Said when there is no half, or no older half */
  halvesNote: string | null
  /** The moves line's biggest gaps (at most three) */
  gaps?: GapWords[]
  /** Steady's off days, each "1 Sep 2026 (finished 5:31 pm)" */
  offDays?: string[]
}

function parts(
  r: KidReport,
  o: WordsOptions,
  say: string,
  lead: string,
  middle: string,
  newer: string,
  older: string
): LineParts {
  const halves: HalfWords[] = []
  let halvesNote: string | null = null
  if (r.newerSpan.sessions === 0) halvesNote = 'No sessions to split into newer and older.'
  else {
    halves.push(halfWords(r.newerSpan, o, 'Newer', newer))
    if (r.olderSpan.sessions === 0) halvesNote = 'No older sessions in the window.'
    else halves.push(halfWords(r.olderSpan, o, 'Older', older))
  }
  return {
    say,
    lead,
    middle,
    halvesText: newerOlder(r, o, newer, older),
    halves,
    halvesNote,
  }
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

function getsItRight(r: KidReport, o: WordsOptions): LineParts {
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
  const lead =
    'Counts Linear sums, and Abacus and Visualize sums only where the app kept a record of every key pressed; ' +
    'a sum where the app turned a key away does not count as right. ' +
    leftOut
  return parts(r, o, say, lead, '', tallyWords(l.newer), tallyWords(l.older))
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

function knowsTheMoves(r: KidReport, o: WordsOptions): LineParts {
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
  const biggestMoves = l.judged.filter((m) => m.gap > 0).slice(0, 3)
  const biggest = biggestMoves
    .map(
      (m) => `${quotedMoveName(m.skillId)}: ${of(m.with)} right with it, ${of(m.without)} without`
    )
    .join('; ')
  const half = (t: { judged: number; standingOut: number }) =>
    t.judged === 0 ? 'none compared' : `${t.judged} compared, ${t.standingOut} far behind`
  const lead =
    (l.sums > 0
      ? `From ${count(l.sums, 'Abacus or Visualize sum', 'Abacus and Visualize sums')}. `
      : 'No Abacus or Visualize sums in these sessions. ') +
    `A move is compared when ${MOVE_MIN_PER_GROUP} or more sums needed it and ${MOVE_MIN_PER_GROUP} or more did not. ` +
    (l.inNearlyEverySum > 0
      ? `${count(l.inNearlyEverySum, 'move is', 'moves are')} in nearly every sum, so there is nothing to compare ${l.inNearlyEverySum === 1 ? 'it' : 'them'} with. `
      : '')
  const standing = new Set(l.standingOut.map((m) => m.skillId))
  return {
    ...parts(
      r,
      o,
      say,
      lead,
      biggest ? `The biggest gaps: ${biggest}. ` : '',
      half(l.newer),
      half(l.older)
    ),
    gaps: biggestMoves.map((m) => ({
      skillId: m.skillId,
      name: moveName(m.skillId),
      with: m.with,
      without: m.without,
      standsOut: standing.has(m.skillId),
    })),
  }
}

function steady(r: KidReport, o: WordsOptions): LineParts {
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
  const offDays = l.offDaysAt.map((t) => `${dayWords(t, o)} (finished ${clockWords(t, o)})`)
  const when =
    offDays.length > 0
      ? `The off ${offDays.length === 1 ? 'day' : 'days'}: ${offDays.join(', ')}. `
      : ''
  const lead =
    `The usual: ${usual}. A session is judged when it has ${STEADY_MIN_SUMS_PER_SESSION} or more sums; ` +
    'an off day is one whose share right is more than 2 in 10 below the usual. '
  return { ...parts(r, o, say, lead, when, half(l.newer), half(l.older)), offDays }
}

function quick(r: KidReport, o: WordsOptions): LineParts {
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
  const lead =
    'Time to answer divided by how many numbers the sum has; ' +
    `times under ${secondsWords(QUICK_MIN_TRY_SECONDS)} or over ${secondsWords(QUICK_MAX_TRY_SECONDS)}, and times the app cut short as idle, are left out (a time a grown-up corrected is read as corrected). ` +
    `Yes at ${secondsWords(QUICK_YES_SECONDS)} a number or less, getting there at ${secondsWords(QUICK_GETTING_THERE_SECONDS)} or less. `
  return parts(r, o, say, lead, '', half(l.newer), half(l.older))
}

function holdsNumbers(r: KidReport, o: WordsOptions): LineParts {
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
  const lead = `Flash answers in the window: ${tallyWords(l.tally)}. `
  return parts(r, o, say, lead, '', tallyWords(l.newer), tallyWords(l.older))
}

/** The "Next session" card in pieces a page can lay out */
export interface NextSessionWords {
  /** "Practise it: <name>" when a move is the focus, else null */
  title: string | null
  /** The move's card, when it has one (its first and last values are the picture) */
  card: MoveCard | null
  /** A move's counts, or the line's advice, or what to do when nothing is picked */
  body: string
}

/** The "Next session" card's pieces (the owner chose "Practise it", A58) */
export function nextSessionWords(focus: Focus): NextSessionWords {
  switch (focus.kind) {
    case 'move': {
      const m = focus.move
      return {
        title: `Practise it: ${moveName(m.skillId)}`,
        card: moveCard(m.skillId),
        body: `Sums that need it came out right ${of(m.with)} times; this kid's other sums ${of(m.without)}.`,
      }
    }
    case 'line':
      return {
        title: null,
        card: null,
        body: `The lowest line is ${LINE_NAMES[focus.line]} (${STATE_WORDS[focus.mark]}). ${LINE_ADVICE[focus.line].say}`,
      }
    case 'nothing-to-fix':
      return {
        title: null,
        card: null,
        body: 'Nothing to fix: every line with enough to go on says yes.',
      }
    case 'not-enough-yet':
      return { title: null, card: null, body: 'Not enough practice yet to pick one thing.' }
  }
}

/** The "Next session" card */
export function focusWords(focus: Focus): string {
  const n = nextSessionWords(focus)
  if (n.title === null) return n.body
  const sum = n.card ? ` ${n.card.sum}: "${n.card.say}"` : ''
  return `${n.title}.${sum} ${n.body}`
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
  const lines: [LineId, LineParts][] = [
    ['getsItRight', getsItRight(report, o)],
    ['knowsTheMoves', knowsTheMoves(report, o)],
    ['steady', steady(report, o)],
    ['quick', quick(report, o)],
    ['holdsNumbers', holdsNumbers(report, o)],
  ]
  const out: string[] = [aboutTheKid(report, o), '']
  for (const [id, { say }] of lines) {
    out.push(`${LINE_NAMES[id]}: ${STATE_WORDS[report[id].state]}. ${say}`)
  }
  out.push('', `Next session: ${focusWords(report.focus)}`)
  const why = focusWhy(report.focus)
  if (why) out.push(`Why: ${why}`)
  out.push('', 'Where this comes from')
  const unread =
    report.unreadableSessions > 0
      ? ` ${count(report.unreadableSessions, 'session could not be read and is', 'sessions could not be read and are')} left out.`
      : ''
  out.push(
    `  The window: ${spanWords(report.window, o)} (the last ${WINDOW_SESSIONS} finished sessions at most).${unread}`
  )
  for (const [id, p] of lines) {
    out.push(`  ${LINE_NAMES[id]}: ${p.lead}${p.middle}${p.halvesText}`)
  }
  return out.join('\n')
}

// ============================================================================
// The report page (A58): the headline, the five marks, the lines in pieces,
// what a "Make it the focus" session did, the start screen's line
// ============================================================================

/** The five marks' short names, in the page's order (the owner's sketch) */
export const MARK_ORDER: readonly LineId[] = [
  'knowsTheMoves',
  'getsItRight',
  'steady',
  'quick',
  'holdsNumbers',
]

export const LINE_SHORT_NAMES: Readonly<Record<LineId, string>> = {
  knowsTheMoves: 'Moves',
  getsItRight: 'Right',
  steady: 'Steady',
  quick: 'Quick',
  holdsNumbers: 'Memory',
}

/**
 * The thing to watch when a line leads the "Next session" card. Gets it
 * right's is the owner's; the other three are drafts for him (A58). Knows
 * the moves never leads: a move leads instead.
 */
export const LINE_TO_WATCH: Readonly<Record<Exclude<LineId, 'knowsTheMoves'>, string>> = {
  getsItRight: 'getting sums right',
  steady: 'having steady days',
  quick: 'answering quickly',
  holdsNumbers: 'holding numbers in the head',
}

/** "once", "twice", "3 times" */
function times(n: number): string {
  return n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`
}

/** The report's one sentence about the kid, by name (A58) */
export function headlineWords(report: KidReport, name: string): string {
  const f = report.focus
  switch (f.kind) {
    case 'move':
      return `${name} is stuck on one move.`
    case 'line':
      return `${name}: one thing to watch, ${LINE_TO_WATCH[f.line]}.`
    case 'nothing-to-fix':
      return `${name} is on track. Nothing to change.`
    case 'not-enough-yet':
      return report.sessionsEver === 0
        ? `Too soon to say. ${name} has not practised yet.`
        : `Too soon to say. ${name} has practised ${times(report.sessionsEver)}.`
  }
}

/** One line on the page: its mark, its sentence, and where it comes from */
export interface LineWords {
  id: LineId
  name: string
  short: string
  state: LineState
  stateWord: string
  say: string
  /** "Where this comes from": the rule and what was counted, without the halves */
  from: string
  halves: HalfWords[]
  halvesNote: string | null
  gaps: GapWords[]
  offDays: string[]
}

/** The page's words: the headline, the "Read from…" sentence, the five lines in the marks' order, the card */
export interface ReportPageWords {
  headline: string
  about: string
  lines: LineWords[]
  next: NextSessionWords
  why: string | null
}

export function reportPageWords(
  report: KidReport,
  name: string,
  options: WordsOptions = UTC
): ReportPageWords {
  const o = options
  const of: Record<LineId, (r: KidReport, o: WordsOptions) => LineParts> = {
    getsItRight,
    knowsTheMoves,
    steady,
    quick,
    holdsNumbers,
  }
  return {
    headline: headlineWords(report, name),
    about: aboutTheKid(report, o),
    lines: MARK_ORDER.map((id) => {
      const p = of[id](report, o)
      return {
        id,
        name: LINE_NAMES[id],
        short: LINE_SHORT_NAMES[id],
        state: report[id].state,
        stateWord: STATE_WORDS[report[id].state],
        say: p.say,
        from: p.lead.trim(),
        halves: p.halves,
        halvesNote: p.halvesNote,
        gaps: p.gaps ?? [],
        offDays: p.offDays ?? [],
      }
    }),
    next: nextSessionWords(report.focus),
    why: focusWhy(report.focus),
  }
}

/** The presentations a "Make it the focus" session can lean in, by their names */
const SUM_PART_NAMES: Readonly<Record<string, string>> = {
  abacus: 'Abacus',
  visualization: 'Visualize',
  linear: 'Linear',
}

/** "A", "A and B", "A, B and C" (or "or") */
function joinNames(names: readonly string[], word: 'and' | 'or'): string {
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} ${word} ${names[names.length - 1]}`
}

/** What a session with a "Make it the focus" request held, as the report says it */
export interface LeanWords {
  leaned: boolean
  /** "Last session leaned on it" / "Last session could not lean on it" */
  heading: string
  moveName: string
  /** The sentences under the move's name */
  lines: string[]
}

/**
 * A lean in plain words (A58): which sum parts leaned, how many of their
 * answered sums needed the move and how many of those came out right; or,
 * when nothing leaned, why, in the planner's reasons. Parts that can never
 * lean (Flash, Read the abacus, …) are not named.
 */
export function leanWords(lean: {
  skillId: string
  leaned: boolean
  parts: readonly { type: string; leaned: boolean; reason?: string }[]
  tries: { answered: number; neededMove: number; neededMoveRight: number } | null
}): LeanWords {
  const sumParts = lean.parts.filter((p) => SUM_PART_NAMES[p.type])
  const named = (ps: readonly { type: string }[]) => ps.map((p) => SUM_PART_NAMES[p.type])
  const leaning = sumParts.filter((p) => p.leaned)
  const notOpen = sumParts.filter((p) => !p.leaned && p.reason === 'not-open')
  const noSlots = sumParts.filter((p) => !p.leaned && p.reason === 'no-focus-slots')
  const lines: string[] = []

  if (lean.leaned) {
    const t = lean.tries
    const kinds = joinNames(named(leaning), 'and')
    if (!t) lines.push("The session's answers could not be read.")
    else if (t.answered === 0) lines.push(`The session had no answered ${kinds} sums.`)
    else {
      lines.push(
        `${t.neededMove} of ${t.answered} ${kinds} ${t.answered === 1 ? 'sum' : 'sums'} needed the move.` +
          (t.neededMove > 0 ? ` ${t.neededMoveRight} of those ${t.neededMove} came out right.` : '')
      )
    }
    if (notOpen.length > 0) {
      lines.push(
        `${joinNames(named(notOpen), 'and')} did not lean: this move is not open there yet.`
      )
    }
    if (noSlots.length > 0) {
      lines.push(
        `${joinNames(named(noSlots), 'and')} did not lean: no sums there could be aimed at the move.`
      )
    }
  } else if (sumParts.length === 0) {
    lines.push('The session had no Abacus, Visualize or Linear sums.')
  } else {
    if (notOpen.length > 0) {
      lines.push(`This move is not open in ${joinNames(named(notOpen), 'or')} yet.`)
    }
    if (noSlots.length > 0) {
      lines.push(`${joinNames(named(noSlots), 'and')} had no sums that could be aimed at the move.`)
    }
  }

  return {
    leaned: lean.leaned,
    heading: lean.leaned ? 'Last session leaned on it' : 'Last session could not lean on it',
    moveName: moveName(lean.skillId),
    lines,
  }
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/**
 * When a request was asked for, as the start screen says it, in the reader's
 * time zone: "today", "yesterday", a weekday within the week, else the date
 */
export function askedDayWords(at: number, now: number, options: WordsOptions = UTC): string {
  const a = dayIn(at, options.timeZone)
  const n = dayIn(now, options.timeZone)
  const days = Math.round(
    (Date.UTC(n.y, n.m - 1, n.d) - Date.UTC(a.y, a.m - 1, a.d)) / (86400 * 1000)
  )
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 7) return WEEKDAYS[new Date(Date.UTC(a.y, a.m - 1, a.d)).getUTCDay()]
  return dayWords(at, options)
}

/** The start screen's line about a stored request (A58) */
export function focusRequestWords(
  request: { skillId: string; requestedAt: string },
  now: number,
  options: WordsOptions = UTC
): { leansOn: string; moveName: string; asked: string } {
  const at = Math.floor(Date.parse(request.requestedAt) / 1000)
  return {
    leansOn: 'This session leans on',
    moveName: moveName(request.skillId),
    asked: `Asked for on the report, ${askedDayWords(at, now, options)}.`,
  }
}

/** A request stored for another move than the card's, or while a line leads (A58) */
export function storedRequestWords(request: { skillId: string }): string {
  return `The next session leans on ${moveName(request.skillId)}.`
}

/** The focus buttons' words (A58) */
export const FOCUS_WORDS = {
  make: 'Make it the focus',
  again: 'Make it the focus again',
  instead: 'Make this the focus instead',
  pending: 'The next session will lean on this',
  undo: 'Undo',
  takeOff: 'Take it off',
  failed: 'That did not go through. Try again.',
  changed: 'The request was changed somewhere else. This is how it stands now.',
} as const
