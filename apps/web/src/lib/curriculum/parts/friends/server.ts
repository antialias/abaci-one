/**
 * Friends of 5 and 10, the server's kind (A34.1, K9): a number sentence with
 * a gap, filled by one digit. Pure: the recorder judges with it and builds
 * every stored try's payload from it (`snapshotOf`), whatever the client
 * sent; the screen's `replays` is kept only when well formed.
 *
 * Its cursor is the shared one (two retry rounds, redemption, do-overs). A
 * try whose clock ran out is outcome `timeout`, judged wrong by the
 * recorder (only an answered try is judged). Its tries are recorded and not
 * counted (`evidenceOf` is null): no reader of arithmetic's evidence or the
 * skill model sees them.
 */

import { MalformedTrySubmissionError } from '../../malformed-try-error'
import { retryRoundsCursor } from '../cursor/retry-rounds'
import type { PartKind } from '../kind'
import {
  FRIENDS_KIND,
  FRIENDS_PRESENTATION,
  type FriendsContent,
  type FriendsItem,
  type FriendsPart,
  type FriendsPayload,
  friendsAnswerOf,
  friendsContentOf,
  friendsPayloadItem,
  friendsSentence,
} from './content'
import { friendsLevel } from './levels'
import { friendsQuickfire } from './presentations'

const cursor = retryRoundsCursor((content: FriendsContent) => content.items)

type State = ReturnType<typeof cursor.initialState>
type ShownItem = NonNullable<ReturnType<typeof cursor.expectedItem>>

/** The most restarts of one item's clock a payload may claim */
const MAX_REPLAYS = 100

function itemIn(content: FriendsContent, itemId: string): FriendsItem | undefined {
  return content.items.find((i) => i.itemId === itemId)
}

/** A digit, as the one key the kid pressed: an integer 0 to 9 */
const isDigit = (v: unknown): v is number =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 9

/** The screen's count of clock restarts, when it is a small non-negative integer */
function replaysOf(payload: unknown): number | undefined {
  const r = (payload as { replays?: unknown } | null | undefined)?.replays
  return Number.isInteger(r) && (r as number) >= 0 && (r as number) <= MAX_REPLAYS
    ? (r as number)
    : undefined
}

export const friendsKind: PartKind<FriendsContent, State, ShownItem, FriendsPart> = {
  id: FRIENDS_KIND,
  presentations: new Map([[friendsQuickfire.id, friendsQuickfire]]),

  contentOf: (part) => friendsContentOf(part),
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
    return item !== undefined && answer === friendsAnswerOf(item)
  },

  // Recorded, not counted (A34.1): no skill-model row, no arithmetic reader
  evidenceOf: () => null,

  describe(_part, t) {
    const item = friendsPayloadItem(t.payload)
    if (!item) return 'friends of 5 and 10'
    if (t.outcome === 'timeout') return `ran out of time on ${friendsSentence(item)}`
    if (t.outcome !== 'answered') return `skipped ${friendsSentence(item)}`
    const said = t.result.studentAnswer
    return said === friendsAnswerOf(item) || typeof said !== 'number'
      ? friendsSentence(item, friendsAnswerOf(item))
      : `${friendsSentence(item)} as ${said}`
  },

  // The snapshot lives in the payload (§3.1); the stored row is the payload
  payloadOf: (row) => row.payload ?? { kind: FRIENDS_KIND },

  presentationOf: () => friendsQuickfire,

  snapshotOf(content, itemId, t) {
    const itemIndex = content.items.findIndex((i) => i.itemId === itemId)
    if (itemIndex < 0) return null
    const { target, shown } = content.items[itemIndex]
    const answered = t.outcome === 'answered'
    // The answer is the one digit typed; anything else is refused as the
    // recorder refuses any other malformed envelope (as K7's)
    if (answered && !isDigit(t.answer)) throw new MalformedTrySubmissionError('answer')
    const replays = replaysOf(t.payload)
    const payload: FriendsPayload = {
      kind: FRIENDS_KIND,
      presentation: FRIENDS_PRESENTATION,
      item: { target, shown },
      level: content.level,
      limitMs: friendsLevel(content.level).limitMs ?? null,
      ...(replays !== undefined ? { replays } : {}),
    }
    return {
      fields: {
        slotId: itemId,
        slotIndex: itemIndex,
        // A timeout typed nothing: 0, which is never a friend's answer; a
        // skip records the answer shown, as arithmetic's does
        studentAnswer: answered
          ? (t.answer as number)
          : t.outcome === 'skipped'
            ? friendsAnswerOf({ target, shown })
            : 0,
        skillsExercised: [],
        usedOnScreenAbacus: false,
        ...(t.outcome === 'skipped' ? { hadHelp: true, helpTrigger: 'manual' as const } : {}),
      },
      payload,
    }
  },
}
