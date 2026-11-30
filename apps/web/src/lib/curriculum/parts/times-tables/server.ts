/**
 * Times tables, the server's kind (multiply-divide §2, §7.1, §10–§12): a
 * kuku line answered with its product, one or two digits. Pure: the
 * recorder judges with it and builds every stored try's payload from it
 * (`snapshotOf`), whatever the client sent; the screen's `replays` is kept
 * only when well formed.
 *
 * Its cursor is the shared one (two retry rounds, redemption, do-overs). A
 * try whose clock ran out (levels 6 and 7) is outcome `timeout`, judged
 * wrong by the recorder. Its tries are recorded and not counted
 * (`evidenceOf` is null, D10): no reader of arithmetic's evidence or the
 * skill model sees them.
 */

import { MalformedTrySubmissionError } from '../../malformed-try-error'
import { retryRoundsCursor } from '../cursor/retry-rounds'
import type { PartKind } from '../kind'
import {
  TIMES_TABLES_KIND,
  TIMES_TABLES_PRESENTATION,
  type TimesTablesContent,
  type TimesTablesItem,
  type TimesTablesPart,
  type TimesTablesPayload,
  timesTablesAnswerOf,
  timesTablesContentOf,
  timesTablesLine,
  timesTablesPayloadItem,
} from './content'
import { timesTablesLevel } from './levels'
import { timesTablesQuickfire } from './presentations'

const cursor = retryRoundsCursor((content: TimesTablesContent) => content.items)

type State = ReturnType<typeof cursor.initialState>
type ShownItem = NonNullable<ReturnType<typeof cursor.expectedItem>>

/** The most restarts of one item's clock a payload may claim */
const MAX_REPLAYS = 100

function itemIn(content: TimesTablesContent, itemId: string): TimesTablesItem | undefined {
  return content.items.find((i) => i.itemId === itemId)
}

/** What the keypad can type: one or two digits, an integer 0 to 99 */
const isTyped = (v: unknown): v is number =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 99

/** The screen's count of clock restarts, when it is a small non-negative integer */
function replaysOf(payload: unknown): number | undefined {
  const r = (payload as { replays?: unknown } | null | undefined)?.replays
  return Number.isInteger(r) && (r as number) >= 0 && (r as number) <= MAX_REPLAYS
    ? (r as number)
    : undefined
}

export const timesTablesKind: PartKind<TimesTablesContent, State, ShownItem, TimesTablesPart> = {
  id: TIMES_TABLES_KIND,
  presentations: new Map([[timesTablesQuickfire.id, timesTablesQuickfire]]),

  contentOf: (part) => timesTablesContentOf(part),
  isPlayable: (content) => content.items.length > 0,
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
    const item = itemIn(content, itemId)
    return item !== undefined && answer === timesTablesAnswerOf(item)
  },

  // Recorded, not counted (D10): no skill-model row, no arithmetic reader
  evidenceOf: () => null,

  describe(_part, t) {
    const item = timesTablesPayloadItem(t.payload)
    if (!item) return 'times tables'
    if (t.outcome === 'timeout') return `ran out of time on ${timesTablesLine(item)}`
    if (t.outcome !== 'answered') return `skipped ${timesTablesLine(item)}`
    const said = t.result.studentAnswer
    return said === timesTablesAnswerOf(item) || typeof said !== 'number'
      ? timesTablesLine(item, timesTablesAnswerOf(item))
      : `${timesTablesLine(item)} as ${said}`
  },

  storyOf(_part, t) {
    const item = timesTablesPayloadItem(t.payload)
    if (!item) return null
    return {
      answer: timesTablesAnswerOf(item),
      kidAnswer: t.result.studentAnswer,
      itemSkills: [],
      strategySteps: [],
      helpTags: [],
    }
  },

  itemFacts: (content) =>
    content.items.map((i) => ({
      operands: [i.a, i.b],
      answer: timesTablesAnswerOf(i),
      operator: '×' as const,
    })),

  // The snapshot lives in the payload (§3.1); the stored row is the payload
  payloadOf: (row) => row.payload ?? { kind: TIMES_TABLES_KIND },

  presentationOf: () => timesTablesQuickfire,

  snapshotOf(content, itemId, t) {
    const itemIndex = content.items.findIndex((i) => i.itemId === itemId)
    if (itemIndex < 0) return null
    const { a, b } = content.items[itemIndex]
    const answered = t.outcome === 'answered'
    // The answer is the number typed; anything else is refused as the
    // recorder refuses any other malformed envelope (as Friends')
    if (answered && !isTyped(t.answer)) throw new MalformedTrySubmissionError('answer')
    const limitMs = timesTablesLevel(content.level).limitMs ?? null
    // Only levels with a clock can run out of time
    if (t.outcome === 'timeout' && limitMs === null) {
      throw new MalformedTrySubmissionError('outcome')
    }
    const replays = replaysOf(t.payload)
    const payload: TimesTablesPayload = {
      kind: TIMES_TABLES_KIND,
      presentation: TIMES_TABLES_PRESENTATION,
      item: { a, b },
      level: content.level,
      limitMs,
      ...(replays !== undefined ? { replays } : {}),
    }
    return {
      fields: {
        slotId: itemId,
        slotIndex: itemIndex,
        // A timeout typed nothing: 0, which is never a product of the
        // tables; a skip records the answer shown, as arithmetic's does
        studentAnswer: answered
          ? (t.answer as number)
          : t.outcome === 'skipped'
            ? timesTablesAnswerOf({ a, b })
            : 0,
        skillsExercised: [],
        usedOnScreenAbacus: false,
        ...(t.outcome === 'skipped' ? { hadHelp: true, helpTrigger: 'manual' as const } : {}),
      },
      payload,
    }
  },
}
