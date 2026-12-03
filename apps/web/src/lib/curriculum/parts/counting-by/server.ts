/**
 * Counting by, the server's kind (counting by CB1–CB3, CB5.4, CB7, A39): one
 * or more runs, each a chain of additions on the real abacus from its own
 * start, one try per stretch: the value typed at the trail's end. Pure: the
 * recorder judges with the chain and builds every stored try's payload from
 * the part (`snapshotOf`), whatever the client sent. The screen's check-ins
 * on the way (values on the trail before its end, which are not tries; on
 * the wire as `payload.timed`) are kept only when well formed, and each is
 * placed here: the stored placement is the server's. A check-in on the way
 * never changes the try's verdict.
 *
 * Its cursor is the shared one with no retry rounds: a wrong try shows the
 * right value and the chain carries on from it. Its tries are recorded and
 * not counted (`evidenceOf` is null).
 */

import { MalformedTrySubmissionError } from '../../malformed-try-error'
import { retryRoundsCursor } from '../cursor/retry-rounds'
import type { ItemFacts, PartKind, TryStory } from '../kind'
import {
  cueHolds,
  diagnose,
  expectedOf,
  landingOf,
  nextInRun,
  placeOnChain,
  termsOf,
  valueAt,
} from './chain'
import {
  COUNTING_KIND,
  COUNTING_PRESENTATION,
  type CountingContent,
  type CountingItem,
  type CountingPart,
  type CountingPayload,
  type CountingPayloadItem,
  type CountingRun,
  countingContentOf,
  countingPayloadItem,
  countingPayloadOnTheWay,
  type CheckInOnTheWay,
  type Diagnosis,
  runOf,
} from './content'
import { countingChain } from './presentations'

const cursor = retryRoundsCursor((content: CountingContent) => content.items, { maxRounds: 0 })

type State = ReturnType<typeof cursor.initialState>
type ShownItem = NonNullable<ReturnType<typeof cursor.expectedItem>>

/** The most check-ins on the way one stretch may carry (A39; 3 before, which an old tab still sends at most) */
export const MAX_ON_THE_WAY = 12
const MAX_AT_MS = 3_600_000
const MAX_ON_THE_WAY_VALUE = 99_999

/** An item and its run, when the content holds both */
function itemIn(
  content: CountingContent,
  itemId: string
): { item: CountingItem; run: CountingRun } | undefined {
  const item = content.items.find((i) => i.itemId === itemId)
  const run = item ? runOf(content, item) : undefined
  return item && run ? { item, run } : undefined
}

/**
 * Every item's run is one of the part's, the runs come in order and none is
 * empty, and each stretch starts where the last one in its run ended (0 for
 * a run's first)
 */
function runsHold(content: CountingContent): boolean {
  if (content.runs.length === 0) return false
  let run = -1
  let from = 0
  for (const item of content.items) {
    if (item.run === run + 1) {
      run = item.run
      from = 0
    } else if (item.run !== run) {
      return false
    }
    if (item.from !== from) return false
    from = item.count
  }
  return run === content.runs.length - 1
}

/** A check-in's value: a whole number, not below 0 */
const isValue = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0

const isIntIn = (v: unknown, hi: number): v is number =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) <= hi

/**
 * The screen's check-ins on the way (`payload.timed`), when well formed (an
 * array of at most twelve, each `atMs` 0 to an hour and `value` 0 to
 * 99,999, all integers), each placed on the chain by the server; undefined
 * otherwise. Never a refusal: the try itself stands.
 */
function onTheWayOf(
  run: CountingRun,
  item: CountingItem,
  payload: unknown
): CheckInOnTheWay[] | undefined {
  const sent = (payload as { timed?: unknown } | null | undefined)?.timed
  if (!Array.isArray(sent) || sent.length === 0 || sent.length > MAX_ON_THE_WAY) return undefined
  const kept: CheckInOnTheWay[] = []
  for (const entry of sent) {
    if (typeof entry !== 'object' || entry === null) return undefined
    const { atMs, value } = entry as { atMs?: unknown; value?: unknown }
    if (!isIntIn(atMs, MAX_AT_MS) || !isIntIn(value, MAX_ON_THE_WAY_VALUE)) return undefined
    kept.push({ atMs, value, placement: placeOnChain(run, item, value) })
  }
  return kept
}

function payloadItemOf(run: CountingRun, item: CountingItem): CountingPayloadItem {
  return {
    run: item.run,
    chain: run.chain,
    direction: run.direction,
    start: run.start,
    from: item.from,
    count: item.count,
    cue: item.cue,
    startValue: valueAt(run, item.from),
    expected: expectedOf(run, item),
    terms: termsOf(run, item),
  }
}

/**
 * The stretch in words (C100, A39), from a stored try's item and its
 * `expected`, never its cue (the kid never sees a target), so a row stored
 * before A39 reads the same way: `counted by 3 from 12 to 21`, `counted
 * down by 4 from 47 to 31`, or as a skip or a timeout names it, `counting by
 * 3 from 12 to 21`. The running sum's: `added 1 to 10 from 0`
 */
function stretchWords(item: CountingPayloadItem, skipped = false): string {
  const first = item.terms[0] ?? 0
  const down = first < 0
  if (item.chain.shape === 'running') {
    const verb = down ? (skipped ? 'taking away' : 'took away') : skipped ? 'adding' : 'added'
    return `${verb} ${item.from + 1} to ${item.count} from ${item.startValue}`
  }
  const step = Math.abs(first)
  const verb = skipped ? 'counting' : 'counted'
  return `${verb}${down ? ' down' : ''} by ${step} from ${item.startValue} to ${item.expected}`
}

/** The task as one line (the song's strategy step, C100): `Count by 3 from 12 to 21` */
function stretchTask(item: CountingPayloadItem): string {
  const first = item.terms[0] ?? 0
  if (item.chain.shape === 'running') {
    return first < 0
      ? `Take away ${item.from + 1} to ${item.count} from ${item.startValue}`
      : `Add ${item.from + 1} to ${item.count} from ${item.startValue}`
  }
  const step = Math.abs(first)
  return `Count${first < 0 ? ' down' : ''} by ${step} from ${item.startValue} to ${item.expected}`
}

function slipWords(slip: Diagnosis): string {
  switch (slip.slip) {
    case 'too-many':
      return slip.by === 1 ? 'one hop too many' : `${slip.by} hops too many`
    case 'too-few':
      return 'not there yet'
    case 'bead-astray':
      return 'a bead went astray'
    default:
      return 'right'
  }
}

/** `; checked in 2 times`, and `, 1 off the way` only where a stored row (before A39) has one */
function onTheWayWords(checkIns: readonly CheckInOnTheWay[]): string {
  if (checkIns.length === 0) return ''
  const off = checkIns.filter((t) => !t.placement.on).length
  const times = checkIns.length === 1 ? '1 time' : `${checkIns.length} times`
  return `; checked in ${times}${off > 0 ? `, ${off} off the way` : ''}`
}

export const countingKind: PartKind<CountingContent, State, ShownItem, CountingPart> = {
  id: COUNTING_KIND,
  presentations: new Map([[countingChain.id, countingChain]]),

  contentOf: (part) => countingContentOf(part),
  isPlayable: (content) =>
    content.items.length > 0 &&
    runsHold(content) &&
    content.items.every((item) => {
      const run = runOf(content, item)
      return run !== undefined && cueHolds(run, item)
    }),
  items: (content) => content.items.map((i) => ({ itemId: i.itemId })),

  itemOf(content, itemId) {
    const itemIndex = content.items.findIndex((i) => i.itemId === itemId)
    if (itemIndex < 0) return null
    return { ...content.items[itemIndex], itemIndex, round: 0, retryIndex: null, queued: null }
  },

  initialState: cursor.initialState,
  expectedItem: cursor.expectedItem,
  answerShown: cursor.answerShown,
  acceptsDoOver: cursor.acceptsDoOver,
  whyNotDoOver: cursor.whyNotDoOver,
  applyTry: cursor.applyTry,
  applyTryAside: cursor.applyTryAside,
  isDone: cursor.isDone,
  progress: cursor.progress,
  roundsRemaining: cursor.roundsRemaining,
  itemPositionOf: cursor.itemPositionOf,

  judge: (content, itemId, answer) => {
    const found = itemIn(content, itemId)
    // Right: the end's value, or a hop or few past it while the run's next
    // stretch is still ahead (A39 as amended): the chain's one rule
    return (
      found !== undefined &&
      typeof answer === 'number' &&
      landingOf(found.run, found.item, nextInRun(content.items, found.item), answer) !== null
    )
  },

  // Recorded, not counted (CB0 5): no skill-model row, no arithmetic reader
  evidenceOf: () => null,

  describe(_part, t) {
    const item = countingPayloadItem(t.payload)
    if (!item) return 'counting by'
    const way = onTheWayWords(countingPayloadOnTheWay(t.payload))
    if (t.outcome === 'timeout') return `timed out ${stretchWords(item, true)}${way}`
    if (t.outcome !== 'answered') return `skipped ${stretchWords(item, true)}${way}`
    const words = stretchWords(item)
    const said = t.result.studentAnswer
    if (said === item.expected || typeof said !== 'number') {
      return `${words}: ${item.expected}${way}`
    }
    const slip = (t.payload as Partial<CountingPayload>).slip
    return `${words}: said ${said}${slip ? `, ${slipWords(slip)}` : ''}${way}`
  },

  // The snapshot lives in the payload (§3.1); the stored row is the payload
  payloadOf: (row) => row.payload ?? { kind: COUNTING_KIND },

  presentationOf: () => countingChain,

  snapshotOf(content, itemId, t) {
    const itemIndex = content.items.findIndex((i) => i.itemId === itemId)
    if (itemIndex < 0) return null
    const item = content.items[itemIndex]
    const run = runOf(content, item)
    if (!run) return null
    const answered = t.outcome === 'answered'
    // The answer is the whole value on the abacus; anything else is refused
    // as the recorder refuses any other malformed envelope (as K7's)
    if (answered && !isValue(t.answer)) throw new MalformedTrySubmissionError('answer')
    const onTheWay = onTheWayOf(run, item, t.payload)
    const expected = expectedOf(run, item)
    const payload: CountingPayload = {
      kind: COUNTING_KIND,
      presentation: COUNTING_PRESENTATION,
      level: content.level,
      item: payloadItemOf(run, item),
      ...(answered ? { slip: diagnose(run, item, t.answer as number) } : {}),
      ...(onTheWay !== undefined ? { timed: onTheWay } : {}),
      secondsPerAddition: content.secondsPerAddition,
    }
    return {
      fields: {
        slotId: itemId,
        slotIndex: itemIndex,
        // A skip or a timeout records the value shown, as Friends' skip does
        // (not 0: 0 is a real answer here)
        studentAnswer: answered ? (t.answer as number) : expected,
        skillsExercised: [],
        usedOnScreenAbacus: false,
        ...(t.outcome === 'skipped' ? { hadHelp: true, helpTrigger: 'manual' as const } : {}),
      },
      payload,
    }
  },

  storyOf(part, t): TryStory | null {
    const item = countingPayloadItem(t.payload)
    if (!item) return null
    return {
      answer: item.expected,
      kidAnswer: t.result.studentAnswer,
      itemSkills: [...(countingContentOf(part).runs[item.run]?.skills ?? [])],
      strategySteps: [stretchTask(item)],
      helpTags: [],
    }
  },

  itemFacts(content): Array<ItemFacts | null> {
    return content.items.map((item) => {
      const run = runOf(content, item)
      return run
        ? {
            operands: [valueAt(run, item.from), ...termsOf(run, item)],
            answer: expectedOf(run, item),
            // No purpose, as Friends and Read the abacus: a watcher's results
            // panel on an older bundle reads only the four it knows
          }
        : null
    })
  },
}
