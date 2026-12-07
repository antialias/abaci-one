/**
 * The per-kid report's reading: a kid's stored practice history and an as-of
 * moment in, the report's five lines and the "Next session" focus out, under
 * the owner's rules (numbers in `rules.ts`). Plain counts only: the skill
 * model (BKT) plays no part.
 *
 * Rule 5 (hold) makes a mark depend on the mark before it, so the report is
 * computed by walking the kid's finished sessions in order from the first:
 * after each session the window (its last 20) is read afresh and the held
 * marks, the moves standing out and the focus carried forward. The report as
 * of a moment is the step of the last session finished by then, so it is a
 * pure function of the history up to that moment.
 *
 * Pure: no database, no clock, no randomness.
 */

import {
  type Answer,
  type FlashSetting,
  isFirstFlashSetting,
  isUnreadable,
  type ReadSession,
  readSession,
  type StoredSession,
} from './answers'
import {
  ALWAYS_CLEAN_PRESENTATION,
  BAR_GETTING_THERE,
  BAR_YES,
  EPSILON,
  HALF_SESSIONS,
  HOLD_SECONDS_SHARE_OF_BAR,
  HOLD_SHARE,
  HOLDS_NUMBERS_BAR,
  HOLDS_PRESENTATION,
  KEEPS_STANDING_OUT_GAP,
  MIN_ANSWERS,
  MOVE_MIN_PER_GROUP,
  MOVE_PRESENTATIONS,
  MOVES_MIN_JUDGED,
  OFF_DAY_GAP,
  QUICK_GETTING_THERE_SECONDS,
  QUICK_PRESENTATION,
  QUICK_YES_SECONDS,
  STANDS_OUT_GAP,
  STEADY_MIN_JUDGED_SESSIONS,
  STEADY_MIN_SUMS_PER_SESSION,
  SUM_PRESENTATIONS,
  WINDOW_SESSIONS,
} from './rules'

// ============================================================================
// Shape
// ============================================================================

/** A line's mark, lowest first */
export type Mark = 'not-yet' | 'getting-there' | 'yes'
const MARKS: readonly Mark[] = ['not-yet', 'getting-there', 'yes']

/** What a line says: a mark, or that it has too little to go on, or (Holds numbers) that no bar is set */
export type LineState = Mark | 'not-enough-yet' | 'no-bar-yet'

/** So many right of so many */
export interface Tally {
  right: number
  of: number
}

/** The window's sessions, for "where this comes from" */
export interface Span {
  sessions: number
  /** Seconds since the epoch; null when there are no sessions */
  first: number | null
  last: number | null
}

export interface GetsItRightLine {
  state: LineState
  /** Share right over the sums whose cleanness is known; null with none */
  share: number | null
  tally: Tally
  /** Abacus and Visualize sums left out because the try carries no pad record */
  leftOut: number
  newer: Tally
  older: Tally
}

export interface MoveReading {
  skillId: string
  with: Tally
  without: Tally
  /** Share right without minus share right with */
  gap: number
}

export interface MovesTally {
  judged: number
  standingOut: number
}

export interface KnowsTheMovesLine {
  state: LineState
  /** Moves judged, biggest gap first */
  judged: MoveReading[]
  /** Moves standing out (held, rule 5), biggest gap first */
  standingOut: MoveReading[]
  /** Moves the sums needed fewer than 20 times */
  tooNew: number
  /** Moves needed often enough but missing from fewer than 20 sums: nothing to compare them with */
  inNearlyEverySum: number
  /** Abacus and Visualize sums the line read */
  sums: number
  newer: MovesTally
  older: MovesTally
}

export interface SteadyTally {
  judged: number
  offDays: number
}

export interface SteadyLine {
  state: LineState
  /** Judged sessions that are not off days, over judged sessions; null with none judged */
  share: number | null
  judged: number
  offDays: number
  /** The kid's usual (share right over all sums in the window) the sessions were compared with */
  usual: number | null
  newer: SteadyTally
  older: SteadyTally
}

export interface QuickTally {
  secondsPerNumber: number | null
  timedRight: number
}

export interface QuickLine {
  state: LineState
  /** Median seconds a number over right, timed Abacus answers; null with none */
  secondsPerNumber: number | null
  timedRight: number
  newer: QuickTally
  older: QuickTally
}

export interface FlashSettingTally extends Tally {
  setting: FlashSetting
}

export interface HoldsNumbersLine {
  state: LineState
  /** Whether the kid has ever answered Flash past its first setting (whole history to the as-of moment) */
  everPastFirstSetting: boolean
  /** Flash answers in the kid's whole history up to the as-of moment */
  answersEver: number
  /** Settings seen in the window, most answers first */
  settings: FlashSettingTally[]
  tally: Tally
  newer: Tally
  older: Tally
}

export type LineId = 'getsItRight' | 'knowsTheMoves' | 'steady' | 'quick' | 'holdsNumbers'

export type Focus =
  | { kind: 'move'; move: MoveReading }
  | { kind: 'line'; line: Exclude<LineId, 'knowsTheMoves'>; mark: Mark }
  | { kind: 'nothing-to-fix' }
  | { kind: 'not-enough-yet' }

export interface KidReport {
  /** Seconds since the epoch */
  asOf: number
  window: Span
  newerSpan: Span
  olderSpan: Span
  /** Sessions finished in the kid's whole history up to the as-of moment (with an answer) */
  sessionsEver: number
  /** Every answer in the window, any presentation */
  answers: number
  /** Finished sessions up to the as-of moment that could not be read, left out whole */
  unreadableSessions: number
  /** The kid's own usual: right over all sums in the window */
  usual: Tally
  getsItRight: GetsItRightLine
  knowsTheMoves: KnowsTheMovesLine
  steady: SteadyLine
  quick: QuickLine
  holdsNumbers: HoldsNumbersLine
  focus: Focus
}

// ============================================================================
// Comparisons (with float slack)
// ============================================================================

const atLeast = (a: number, b: number) => a >= b - EPSILON
const atMost = (a: number, b: number) => a <= b + EPSILON
const moreThan = (a: number, b: number) => a > b + EPSILON
const lessThan = (a: number, b: number) => a < b - EPSILON

// ============================================================================
// Marks and the hold (rules 3, 5)
// ============================================================================

export interface Bar {
  at: number
  /** How far past the bar the number must be for the mark to move across it */
  hold: number
}

export interface Ladder {
  /** Higher numbers are better (shares) or lower are (seconds) */
  better: 'higher' | 'lower'
  /** The bar into "getting there", then the bar into "yes" */
  bars: readonly [Bar, Bar]
}

export const SHARE_LADDER: Ladder = {
  better: 'higher',
  bars: [
    { at: BAR_GETTING_THERE, hold: HOLD_SHARE },
    { at: BAR_YES, hold: HOLD_SHARE },
  ],
}

export const QUICK_LADDER: Ladder = {
  better: 'lower',
  bars: [
    {
      at: QUICK_GETTING_THERE_SECONDS,
      hold: QUICK_GETTING_THERE_SECONDS * HOLD_SECONDS_SHARE_OF_BAR,
    },
    { at: QUICK_YES_SECONDS, hold: QUICK_YES_SECONDS * HOLD_SECONDS_SHARE_OF_BAR },
  ],
}

function holdsLadder(): Ladder | null {
  if (!HOLDS_NUMBERS_BAR) return null
  return {
    better: 'higher',
    bars: [
      { at: HOLDS_NUMBERS_BAR.gettingThere, hold: HOLD_SHARE },
      { at: HOLDS_NUMBERS_BAR.yes, hold: HOLD_SHARE },
    ],
  }
}

/** The mark a number earns with no hold */
export function markOf(x: number, ladder: Ladder): Mark {
  let level = 0
  for (const bar of ladder.bars) {
    if (ladder.better === 'higher' ? atLeast(x, bar.at) : atMost(x, bar.at)) level++
  }
  return MARKS[level]
}

/**
 * Rule 5: the mark after `previous`, given the new number. The mark moves up
 * across a bar only when the number is at least the hold past it, and down
 * across one only when the number is at least the hold short of it; else it
 * stays. A line with no mark before takes the plain mark.
 */
export function heldMarkOf(x: number, previous: Mark | null, ladder: Ladder): Mark {
  if (previous === null) return markOf(x, ladder)
  const higher = ladder.better === 'higher'
  let up = 0
  let notClearlyDown = 0
  for (const bar of ladder.bars) {
    if (higher ? atLeast(x, bar.at + bar.hold) : atMost(x, bar.at - bar.hold)) up++
    if (higher ? moreThan(x, bar.at - bar.hold) : lessThan(x, bar.at + bar.hold)) notClearlyDown++
  }
  const prev = MARKS.indexOf(previous)
  if (up > prev) return MARKS[up]
  if (notClearlyDown < prev) return MARKS[notClearlyDown]
  return previous
}

// ============================================================================
// Reading a set of sessions (no hold)
// ============================================================================

const isSum = (a: Answer) => (SUM_PRESENTATIONS as readonly string[]).includes(a.presentation)
const isMoveSum = (a: Answer) => (MOVE_PRESENTATIONS as readonly string[]).includes(a.presentation)
const isCleanKnown = (a: Answer) =>
  a.presentation === ALWAYS_CLEAN_PRESENTATION || (isMoveSum(a) && a.entryRecorded)

function tallyOf(answers: readonly Answer[]): Tally {
  let right = 0
  for (const a of answers) if (a.right) right++
  return { right, of: answers.length }
}

function shareOf(t: Tally): number | null {
  return t.of > 0 ? t.right / t.of : null
}

function median(xs: readonly number[]): number | null {
  if (xs.length === 0) return null
  const s = [...xs].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

function spanOf(sessions: readonly ReadSession[]): Span {
  return {
    sessions: sessions.length,
    first: sessions.length ? sessions[0].completedAt : null,
    last: sessions.length ? sessions[sessions.length - 1].completedAt : null,
  }
}

const answersOf = (sessions: readonly ReadSession[]) => sessions.flatMap((s) => s.answers)

function getsItRightTally(sessions: readonly ReadSession[]): Tally {
  return tallyOf(answersOf(sessions).filter((a) => isSum(a) && isCleanKnown(a)))
}

/** Every move the Abacus and Visualize sums exercised, read */
function readMoves(sessions: readonly ReadSession[]): {
  judged: MoveReading[]
  tooNew: number
  inNearlyEverySum: number
  sums: number
} {
  const sums = answersOf(sessions).filter(isMoveSum)
  const skills = new Set<string>()
  for (const a of sums) for (const s of a.skills) skills.add(s)
  const judged: MoveReading[] = []
  let tooNew = 0
  let inNearlyEverySum = 0
  for (const skillId of [...skills].sort()) {
    const w: Answer[] = []
    const wo: Answer[] = []
    for (const a of sums) (a.skills.includes(skillId) ? w : wo).push(a)
    if (w.length < MOVE_MIN_PER_GROUP) {
      tooNew++
      continue
    }
    if (wo.length < MOVE_MIN_PER_GROUP) {
      inNearlyEverySum++
      continue
    }
    const withT = tallyOf(w)
    const withoutT = tallyOf(wo)
    judged.push({
      skillId,
      with: withT,
      without: withoutT,
      gap: (shareOf(withoutT) as number) - (shareOf(withT) as number),
    })
  }
  judged.sort(byGap)
  return { judged, tooNew, inNearlyEverySum, sums: sums.length }
}

function byGap(a: MoveReading, b: MoveReading): number {
  return b.gap - a.gap || (a.skillId < b.skillId ? -1 : a.skillId > b.skillId ? 1 : 0)
}

/** A move stands out on its gap alone (no hold) */
const standsOutPlain = (m: MoveReading) => moreThan(m.gap, STANDS_OUT_GAP)

function movesTally(sessions: readonly ReadSession[]): MovesTally {
  const { judged } = readMoves(sessions)
  return { judged: judged.length, standingOut: judged.filter(standsOutPlain).length }
}

function steadyTally(sessions: readonly ReadSession[]): SteadyTally & { usual: number | null } {
  const usual = shareOf(tallyOf(answersOf(sessions).filter(isSum)))
  let judged = 0
  let offDays = 0
  for (const s of sessions) {
    const t = tallyOf(s.answers.filter(isSum))
    if (t.of < STEADY_MIN_SUMS_PER_SESSION || usual === null) continue
    judged++
    if (moreThan(usual - (shareOf(t) as number), OFF_DAY_GAP)) offDays++
  }
  return { judged, offDays, usual }
}

function quickTally(sessions: readonly ReadSession[]): QuickTally {
  const times = answersOf(sessions)
    .filter((a) => a.presentation === QUICK_PRESENTATION && a.right && a.secondsPerNumber !== null)
    .map((a) => a.secondsPerNumber as number)
  return { secondsPerNumber: median(times), timedRight: times.length }
}

const flashAnswersOf = (sessions: readonly ReadSession[]) =>
  answersOf(sessions).filter((a) => a.presentation === HOLDS_PRESENTATION)

/** Whether a Flash answer was shown past the first setting */
export function isPastFirstSetting(setting: FlashSetting): boolean {
  return !isFirstFlashSetting(setting)
}

/** A setting's key: one per distinct setting */
function settingKey(setting: FlashSetting): string {
  return 'dials' in setting
    ? `dials:${setting.dials.numbers}:${setting.dials.perTermMs}:${setting.dials.sums}`
    : `level:${setting.level}`
}

function flashSettings(answers: readonly Answer[]): FlashSettingTally[] {
  const by = new Map<string, FlashSettingTally>()
  for (const a of answers) {
    const setting = a.flashSetting as FlashSetting
    const key = settingKey(setting)
    const t = by.get(key) ?? { setting, right: 0, of: 0 }
    t.of++
    if (a.right) t.right++
    by.set(key, t)
  }
  return [...by.values()].sort(
    (a, b) =>
      b.of - a.of ||
      (settingKey(a.setting) < settingKey(b.setting)
        ? -1
        : settingKey(a.setting) > settingKey(b.setting)
          ? 1
          : 0)
  )
}

// ============================================================================
// The walk (rule 5)
// ============================================================================

interface Held {
  getsItRight: Mark | null
  steady: Mark | null
  quick: Mark | null
  holdsNumbers: Mark | null
  standingOut: ReadonlySet<string>
  focusMove: string | null
  everPastFirstSetting: boolean
  flashAnswersEver: number
}

const NOTHING_HELD: Held = {
  getsItRight: null,
  steady: null,
  quick: null,
  holdsNumbers: null,
  standingOut: new Set(),
  focusMove: null,
  everPastFirstSetting: false,
  flashAnswersEver: 0,
}

/** The newer ten sessions of a window and the (at most ten) before them */
function halves(window: readonly ReadSession[]): [ReadSession[], ReadSession[]] {
  const cut = Math.max(0, window.length - HALF_SESSIONS)
  return [window.slice(cut), window.slice(Math.max(0, cut - HALF_SESSIONS), cut)]
}

function lineState(
  speaks: boolean,
  x: number | null,
  previous: Mark | null,
  ladder: Ladder
): { state: LineState; held: Mark | null } {
  // Rule 5: a silent line keeps the mark it last spoke with, and holds from it
  if (!speaks || x === null) return { state: 'not-enough-yet', held: previous }
  const mark = heldMarkOf(x, previous, ladder)
  return { state: mark, held: mark }
}

/** One step: the report after the window's last session, given what was held before it */
function step(
  window: readonly ReadSession[],
  sessionsEver: number,
  unreadableSessions: number,
  asOf: number,
  before: Held
): { report: KidReport; held: Held } {
  const [newer, older] = halves(window)
  const all = answersOf(window)

  // Gets it right
  const right = getsItRightTally(window)
  const rightShare = shareOf(right)
  const rightLine = lineState(right.of >= MIN_ANSWERS, rightShare, before.getsItRight, SHARE_LADDER)
  const leftOut = all.filter((a) => isMoveSum(a) && !a.entryRecorded).length

  // Knows the moves
  const moves = readMoves(window)
  const standingOut = moves.judged.filter(
    (m) =>
      standsOutPlain(m) ||
      (before.standingOut.has(m.skillId) && atLeast(m.gap, KEEPS_STANDING_OUT_GAP))
  )
  // A move that stands out always speaks; "yes" needs enough moves judged
  const movesState: LineState =
    standingOut.length > 0
      ? 'getting-there'
      : moves.judged.length >= MOVES_MIN_JUDGED
        ? 'yes'
        : 'not-enough-yet'

  // Steady day to day
  const steady = steadyTally(window)
  const steadyShare = steady.judged > 0 ? (steady.judged - steady.offDays) / steady.judged : null
  const steadyLine = lineState(
    steady.judged >= STEADY_MIN_JUDGED_SESSIONS,
    steadyShare,
    before.steady,
    SHARE_LADDER
  )

  // Quick
  const quick = quickTally(window)
  const quickLine = lineState(
    quick.timedRight >= MIN_ANSWERS,
    quick.secondsPerNumber,
    before.quick,
    QUICK_LADDER
  )

  // Holds numbers in the head
  const flash = flashAnswersOf(window)
  const lastSession = window[window.length - 1]
  const everPastFirstSetting =
    before.everPastFirstSetting ||
    (lastSession?.answers.some(
      (a) => a.flashSetting !== null && isPastFirstSetting(a.flashSetting)
    ) ??
      false)
  const flashTally = tallyOf(flash)
  const flashAnswersEver =
    before.flashAnswersEver + (lastSession ? flashAnswersOf([lastSession]).length : 0)
  const ladder = holdsLadder()
  let holdsState: LineState
  let holdsHeld: Mark | null = before.holdsNumbers
  if (!everPastFirstSetting || flashTally.of < MIN_ANSWERS) holdsState = 'not-enough-yet'
  else if (!ladder) holdsState = 'no-bar-yet'
  else {
    const l = lineState(true, shareOf(flashTally), before.holdsNumbers, ladder)
    holdsState = l.state
    holdsHeld = l.held
  }

  // Next session
  let focus: Focus
  let focusMove: string | null = null
  if (standingOut.length > 0) {
    const kept = standingOut.find((m) => m.skillId === before.focusMove)
    const move = kept ?? [...standingOut].sort(byGap)[0]
    focus = { kind: 'move', move }
    focusMove = move.skillId
  } else {
    focus = lowestLineFocus(
      [
        ['getsItRight', rightLine.state],
        ['quick', quickLine.state],
        ['steady', steadyLine.state],
        ['holdsNumbers', holdsState],
      ],
      movesState
    )
  }

  const report: KidReport = {
    asOf,
    window: spanOf(window),
    newerSpan: spanOf(newer),
    olderSpan: spanOf(older),
    sessionsEver,
    unreadableSessions,
    answers: all.length,
    usual: tallyOf(all.filter(isSum)),
    getsItRight: {
      state: rightLine.state,
      share: rightShare,
      tally: right,
      leftOut,
      newer: getsItRightTally(newer),
      older: getsItRightTally(older),
    },
    knowsTheMoves: {
      state: movesState,
      judged: moves.judged,
      standingOut: [...standingOut].sort(byGap),
      tooNew: moves.tooNew,
      inNearlyEverySum: moves.inNearlyEverySum,
      sums: moves.sums,
      newer: movesTally(newer),
      older: movesTally(older),
    },
    steady: {
      state: steadyLine.state,
      share: steadyShare,
      judged: steady.judged,
      offDays: steady.offDays,
      usual: steady.usual,
      newer: pickSteady(steadyTally(newer)),
      older: pickSteady(steadyTally(older)),
    },
    quick: {
      state: quickLine.state,
      secondsPerNumber: quick.secondsPerNumber,
      timedRight: quick.timedRight,
      newer: quickTally(newer),
      older: quickTally(older),
    },
    holdsNumbers: {
      state: holdsState,
      everPastFirstSetting,
      answersEver: flashAnswersEver,
      settings: flashSettings(flash),
      tally: flashTally,
      newer: tallyOf(flashAnswersOf(newer)),
      older: tallyOf(flashAnswersOf(older)),
    },
    focus,
  }
  const held: Held = {
    getsItRight: rightLine.held,
    steady: steadyLine.held,
    quick: quickLine.held,
    holdsNumbers: holdsHeld,
    standingOut: new Set(standingOut.map((m) => m.skillId)),
    focusMove,
    everPastFirstSetting,
    flashAnswersEver,
  }
  return { report, held }
}

function pickSteady(t: SteadyTally): SteadyTally {
  return { judged: t.judged, offDays: t.offDays }
}

const isMark = (s: LineState): s is Mark => (MARKS as readonly string[]).includes(s)

/**
 * No move stands out: the lowest line, ties broken in the order given (Gets
 * it right, Quick, Steady, Holds numbers); nothing to fix when every line that
 * speaks says yes; not enough yet when no line speaks
 */
export function lowestLineFocus(
  lines: readonly (readonly [Exclude<LineId, 'knowsTheMoves'>, LineState])[],
  movesState: LineState
): Focus {
  let lowest: { line: Exclude<LineId, 'knowsTheMoves'>; mark: Mark } | null = null
  for (const [line, state] of lines) {
    if (!isMark(state)) continue
    if (!lowest || MARKS.indexOf(state) < MARKS.indexOf(lowest.mark)) lowest = { line, mark: state }
  }
  if (lowest && lowest.mark !== 'yes') return { kind: 'line', ...lowest }
  if (lowest || isMark(movesState)) return { kind: 'nothing-to-fix' }
  return { kind: 'not-enough-yet' }
}

/** A kid's history read: the finished sessions with an answer, in order, and the unreadable ones */
export interface ReadHistory {
  sessions: ReadSession[]
  /** Completion times of finished sessions that could not be read (null when the row has none) */
  unreadable: (number | null)[]
}

/**
 * The finished sessions with at least one answer, finished by `asOf`, in the
 * order they finished (two finished at the same second: by id), and the
 * finished sessions that could not be read
 */
export function readHistory(history: readonly StoredSession[], asOf: number): ReadHistory {
  const sessions: ReadSession[] = []
  const unreadable: (number | null)[] = []
  for (const s of history) {
    const r = readSession(s)
    if (!r) continue
    if (isUnreadable(r)) {
      if (r.completedAt === null || r.completedAt <= asOf) unreadable.push(r.completedAt)
    } else if (r.completedAt <= asOf && r.answers.length > 0) sessions.push(r)
  }
  sessions.sort((a, b) => a.completedAt - b.completedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  return { sessions, unreadable }
}

/** One step of the walk: the session it follows and the report as of that session */
export interface KidReportStep {
  sessionId: string
  report: KidReport
}

/**
 * The report after each finished session up to `asOf`, from the first
 * (rule 5's walk). Each step's `asOf` is its session's completion time.
 */
export function walkKidReport(history: readonly StoredSession[], asOf: number): KidReportStep[] {
  const { sessions, unreadable } = readHistory(history, asOf)
  const steps: KidReportStep[] = []
  let held = NOTHING_HELD
  for (let i = 0; i < sessions.length; i++) {
    const at = sessions[i].completedAt
    const window = sessions.slice(Math.max(0, i + 1 - WINDOW_SESSIONS), i + 1)
    const unread = unreadable.filter((t) => t === null || t <= at).length
    const next = step(window, i + 1, unread, at, held)
    held = next.held
    steps.push({ sessionId: sessions[i].id, report: next.report })
  }
  return steps
}

/** The kid's report as of a moment (seconds since the epoch) */
export function kidReportAsOf(history: readonly StoredSession[], asOf: number): KidReport {
  const steps = walkKidReport(history, asOf)
  const last = steps[steps.length - 1]
  const unreadableSessions = readHistory(history, asOf).unreadable.length
  return last
    ? { ...last.report, asOf, unreadableSessions }
    : { ...step([], 0, unreadableSessions, asOf, NOTHING_HELD).report }
}
