/**
 * Read the abacus, the server's kind (practice-kinds §5.2, A28.10's K7): a
 * number shown on the abacus, typed back. Pure: the recorder judges with it
 * and builds every stored try's payload from it (`snapshotOf`), whatever the
 * client sent; the screen's count of looks again (`again`, A38) is kept only
 * when well formed.
 *
 * Its cursor is the shared one (two retry rounds, redemption, do-overs). Its
 * tries are recorded and not counted (`evidenceOf` is null): their skills
 * stay in `payload.item.skills`, so the data exists, and no reader of
 * arithmetic's evidence or the skill model sees them (plan of record A32).
 */

import { MalformedTrySubmissionError } from '../../malformed-try-error'
import { retryRoundsCursor } from '../cursor/retry-rounds'
import type { PartKind } from '../kind'
import {
  formatReadValue,
  READ_ABACUS_KIND,
  type ReadAbacusContent,
  type ReadAbacusItem,
  type ReadAbacusPart,
  type ReadAbacusPayload,
  readAbacusAgainOf,
  readAbacusContentOf,
  readAbacusPayloadItem,
} from './content'
import { readAbacusStatic } from './presentations'

const cursor = retryRoundsCursor((content: ReadAbacusContent) => content.items)

type State = ReturnType<typeof cursor.initialState>
type ShownItem = NonNullable<ReturnType<typeof cursor.expectedItem>>

function itemIn(content: ReadAbacusContent, itemId: string): ReadAbacusItem | undefined {
  return content.items.find((i) => i.itemId === itemId)
}

export const readAbacusKind: PartKind<ReadAbacusContent, State, ShownItem, ReadAbacusPart> = {
  id: READ_ABACUS_KIND,
  presentations: new Map([[readAbacusStatic.id, readAbacusStatic]]),

  contentOf: (part) => readAbacusContentOf(part),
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
    return item !== undefined && answer === item.value
  },

  // Recorded, not counted (A32): no skill-model row, no arithmetic reader
  evidenceOf: () => null,

  describe(_part, t) {
    const item = readAbacusPayloadItem(t.payload)
    if (!item) return 'read the abacus'
    const shown = formatReadValue(item.value)
    if (t.outcome !== 'answered') return `skipped ${shown}`
    const said = t.result.studentAnswer
    const read =
      said === item.value || typeof said !== 'number'
        ? `read ${shown}`
        : `read ${shown} as ${formatReadValue(said)}`
    return readAbacusAgainOf(t.payload) !== undefined ? `${read} after looking again` : read
  },

  // The snapshot lives in the payload (§3.1); the stored row is the payload
  payloadOf: (row) => row.payload ?? { kind: READ_ABACUS_KIND },

  presentationOf: () => readAbacusStatic,

  snapshotOf(content, itemId, t) {
    const itemIndex = content.items.findIndex((i) => i.itemId === itemId)
    if (itemIndex < 0) return null
    const { itemId: _id, ...item } = content.items[itemIndex]
    const answered = t.outcome === 'answered'
    // An answer read off the abacus is a number; anything else is refused
    // as the recorder refuses any other malformed envelope (K7 review E3)
    if (answered && !(typeof t.answer === 'number' && Number.isFinite(t.answer))) {
      throw new MalformedTrySubmissionError('answer')
    }
    // The screen's count of looks again is kept only when well formed; a
    // malformed one is dropped, not refused (the answer is still the kid's)
    const again = readAbacusAgainOf(t.payload)
    const payload: ReadAbacusPayload = {
      kind: READ_ABACUS_KIND,
      item,
      level: content.level,
      ...(again !== undefined ? { again } : {}),
    }
    return {
      fields: {
        slotId: itemId,
        slotIndex: itemIndex,
        // A skip records the number shown, as arithmetic's does
        studentAnswer: answered ? (t.answer as number) : item.value,
        skillsExercised: [],
        usedOnScreenAbacus: false,
        ...(answered ? {} : { hadHelp: true, helpTrigger: 'manual' as const }),
      },
      payload,
    }
  },
}
