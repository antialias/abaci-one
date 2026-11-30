/**
 * Divide, the server's kind (multiply-divide §2, §9–§12): a division set on
 * the abacus, answered as a quotient and a remainder. Pure: the recorder
 * judges with it and builds every stored try's payload from it
 * (`snapshotOf`), whatever the client sent; the slip is named here, never
 * by the screen (§9).
 *
 * The answer on the wire is `{ quotient, remainder }` (I9), anything else
 * a 400; the row's `studentAnswer` is the quotient and `payload.said` the
 * pair. Its cursor is the shared one (two retry rounds, redemption,
 * do-overs). Its tries are recorded and not counted (`evidenceOf` is null,
 * §10): no reader of arithmetic's evidence or the skill model sees them.
 */

import { MalformedTrySubmissionError } from '../../malformed-try-error'
import { retryRoundsCursor } from '../cursor/retry-rounds'
import type { ItemFacts, PartKind, TryStory } from '../kind'
import { divideSlipOf } from '../soroban/slips'
import {
  DIVIDE_KIND,
  DIVIDE_PRESENTATION,
  type DivideContent,
  type DivideItem,
  type DividePart,
  type DividePayload,
  answerText,
  divideAnswerOf,
  divideContentOf,
  divideLine,
  dividePayloadItem,
  dividePayloadSaid,
  divideSkillsOf,
  divideWorkedOf,
  isDivideAnswer,
  sameAnswer,
} from './content'
import { divideAbacus } from './presentations'

const cursor = retryRoundsCursor((content: DivideContent) => content.items)

type State = ReturnType<typeof cursor.initialState>
type ShownItem = NonNullable<ReturnType<typeof cursor.expectedItem>>

function itemIn(content: DivideContent, itemId: string): DivideItem | undefined {
  return content.items.find((i) => i.itemId === itemId)
}

/** The level a stored try's payload names (1 when it names none) */
const levelOf = (payload: unknown): number => {
  const level = (payload as { level?: unknown } | null | undefined)?.level
  return typeof level === 'number' ? level : 1
}

export const divideKind: PartKind<DivideContent, State, ShownItem, DividePart> = {
  id: DIVIDE_KIND,
  presentations: new Map([[divideAbacus.id, divideAbacus]]),

  contentOf: (part) => divideContentOf(part),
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

  // Both boxes right (level 1 sends remainder 0; its problems leave none)
  judge: (content, itemId, answer) => {
    const item = itemIn(content, itemId)
    return item !== undefined && isDivideAnswer(answer) && sameAnswer(answer, divideAnswerOf(item))
  },

  // Recorded, not counted (§10): no skill-model row, no arithmetic reader
  evidenceOf: () => null,

  describe(_part, t) {
    const item = dividePayloadItem(t.payload)
    if (!item) return 'division on the abacus'
    const shows = (t.payload as { level?: number }).level !== 1
    if (t.outcome === 'timeout') return `ran out of time on ${divideLine(item)}`
    if (t.outcome !== 'answered') return `skipped ${divideLine(item)}`
    const right = divideAnswerOf(item)
    const said = dividePayloadSaid(t.payload)
    return !said || sameAnswer(said, right)
      ? divideLine(item, right, shows)
      : `${divideLine(item)} as ${answerText(said, shows)}`
  },

  // The boxes as typed, from the stored `said` ("21 r 6"): the row's number is the quotient alone
  answerTextOf(t) {
    const said = dividePayloadSaid(t.payload)
    if (!said) return null
    return answerText(said, (t.payload as { level?: number }).level !== 1)
  },

  // The right answer as the kid's screen writes it: `19 r 0` where the remainder box shows
  rightAnswerTextOf(t) {
    const item = dividePayloadItem(t.payload)
    if (!item) return null
    return answerText(divideAnswerOf(item), (t.payload as { level?: number }).level !== 1)
  },

  // The snapshot lives in the payload (§10); the stored row is the payload
  payloadOf: (row) => row.payload ?? { kind: DIVIDE_KIND },

  presentationOf: () => divideAbacus,

  snapshotOf(content, itemId, t) {
    const itemIndex = content.items.findIndex((i) => i.itemId === itemId)
    if (itemIndex < 0) return null
    const { dividend, divisor } = content.items[itemIndex]
    const answered = t.outcome === 'answered'
    // Two whole numbers, and nothing else (T12): refused as the recorder
    // refuses any other malformed envelope
    if (answered && !isDivideAnswer(t.answer)) throw new MalformedTrySubmissionError('answer')
    const said = answered ? (t.answer as { quotient: number; remainder: number }) : null
    const slip = said ? divideSlipOf(dividend, divisor, said) : null
    const right = divideAnswerOf({ dividend, divisor })
    // Show me opens only on an item that came back: a first try had no help
    const help =
      t.tryKind !== 'first' && (t.payload as { help?: unknown } | null | undefined)?.help === true
    const payload: DividePayload = {
      kind: DIVIDE_KIND,
      presentation: DIVIDE_PRESENTATION,
      level: content.level,
      rods: content.rods,
      item: {
        dividend,
        divisor,
        skills: divideSkillsOf(divideWorkedOf({ dividend, divisor }, content.level)),
      },
      ...(said ? { said: { quotient: said.quotient, remainder: said.remainder } } : {}),
      ...(slip ? { slip } : {}),
      ...(help ? { help } : {}),
    }
    return {
      fields: {
        slotId: itemId,
        slotIndex: itemIndex,
        // The quotient (T12); a skip records the answer shown, a timeout 0
        studentAnswer: said ? said.quotient : t.outcome === 'skipped' ? right.quotient : 0,
        skillsExercised: [],
        usedOnScreenAbacus: false,
        ...(help || t.outcome === 'skipped'
          ? { hadHelp: true, helpTrigger: 'manual' as const }
          : {}),
      },
      payload,
    }
  },

  storyOf(_part, t): TryStory | null {
    const item = dividePayloadItem(t.payload)
    if (!item) return null
    const worked = divideWorkedOf(item, levelOf(t.payload))
    const opened = (t.payload as { help?: unknown }).help === true
    return {
      answer: divideAnswerOf(item).quotient,
      kidAnswer: t.result.studentAnswer,
      itemSkills: worked ? worked.steps.flatMap((s) => s.skills) : [],
      strategySteps: worked ? worked.steps.map((s) => s.say) : [],
      ...(worked ? { complexity: worked.steps.length } : {}),
      helpTags: opened ? ['step-help'] : [],
    }
  },

  itemFacts(content): Array<ItemFacts | null> {
    return content.items.map((item) => {
      const { quotient, remainder } = divideAnswerOf(item)
      return {
        operands: [item.dividend, item.divisor],
        answer: quotient,
        operator: '÷' as const,
        remainder,
      }
    })
  },
}
