/**
 * Multiply, the server's kind (multiply-divide §7.2, §9, §10, §11): a
 * product worked on the real abacus and typed. Pure: the recorder judges
 * with it and builds every stored try's payload from it (`snapshotOf`),
 * whatever the client sent: the item and its step skills, the level and
 * rods, the slip a wrong answer names (the server's, never the client's),
 * and whether Show me was opened (the client's `help`, kept only when true).
 *
 * Its cursor is the shared one (two retry rounds, redemption, do-overs). Its
 * tries are recorded and not counted (`evidenceOf` is null, D10): no reader
 * of arithmetic's evidence or the skill model sees them.
 */

import { MalformedTrySubmissionError } from '../../malformed-try-error'
import { retryRoundsCursor } from '../cursor/retry-rounds'
import type { ItemFacts, PartKind, TryStory } from '../kind'
import { multiplySlipOf } from '../soroban/slips'
import { multiplySteps, rodsOf, type Worked } from '../soroban/steps'
import {
  isWholeAnswer,
  MULTIPLY_KIND,
  MULTIPLY_PRESENTATION,
  type MultiplyContent,
  type MultiplyFact,
  type MultiplyItem,
  type MultiplyPart,
  type MultiplyPayload,
  multiplyAnswerOf,
  multiplyContentOf,
  multiplyLine,
  multiplyPayloadItem,
} from './content'
import { multiplyAbacus } from './presentations'

const cursor = retryRoundsCursor((content: MultiplyContent) => content.items)

type State = ReturnType<typeof cursor.initialState>
type ShownItem = NonNullable<ReturnType<typeof cursor.expectedItem>>

function itemIn(content: MultiplyContent, itemId: string): MultiplyItem | undefined {
  return content.items.find((i) => i.itemId === itemId)
}

/**
 * The item worked on its own rods (the help's steps and their skills); null
 * for numbers the engine does not take (a malformed stored item)
 */
export function workedOf(fact: MultiplyFact, rods?: number): Worked | null {
  try {
    const needed = rodsOf({ op: 'multiply', multiplicand: fact.a, multiplier: fact.b })
    return multiplySteps(fact.a, fact.b, Math.max(needed, rods ?? needed))
  } catch {
    return null
  }
}

/** The bead skills of the item's steps, once each, in step order (I6, as K7 keeps tags) */
function stepSkillsOf(worked: Worked | null): string[] {
  return worked ? [...new Set(worked.steps.flatMap((s) => s.skills))] : []
}

/** The payload's Show me flag, when the screen sent it as true */
const helpOf = (payload: unknown): boolean =>
  (payload as { help?: unknown } | null | undefined)?.help === true

export const multiplyKind: PartKind<MultiplyContent, State, ShownItem, MultiplyPart> = {
  id: MULTIPLY_KIND,
  presentations: new Map([[multiplyAbacus.id, multiplyAbacus]]),

  contentOf: (part) => multiplyContentOf(part),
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
    return item !== undefined && answer === multiplyAnswerOf(item)
  },

  // Recorded, not counted (D10): no skill-model row, no arithmetic reader
  evidenceOf: () => null,

  describe(_part, t) {
    const item = multiplyPayloadItem(t.payload)
    if (!item) return 'a multiplication'
    if (t.outcome !== 'answered') return `skipped ${multiplyLine(item)}`
    const said = t.result.studentAnswer
    return said === multiplyAnswerOf(item) || typeof said !== 'number'
      ? multiplyLine(item, multiplyAnswerOf(item))
      : `${multiplyLine(item)} as ${said}`
  },

  // The snapshot lives in the payload (§3.1); the stored row is the payload
  payloadOf: (row) => row.payload ?? { kind: MULTIPLY_KIND },

  presentationOf: () => multiplyAbacus,

  snapshotOf(content, itemId, t) {
    const itemIndex = content.items.findIndex((i) => i.itemId === itemId)
    if (itemIndex < 0) return null
    const { a, b } = content.items[itemIndex]
    const answered = t.outcome === 'answered'
    // The answer is the product typed: a whole number; anything else is
    // refused as the recorder refuses any other malformed envelope (as K7's)
    if (answered && !isWholeAnswer(t.answer)) throw new MalformedTrySubmissionError('answer')
    const typed = answered ? (t.answer as number) : null
    const slip = typed !== null && typed !== a * b ? multiplySlipOf(a, b, typed) : null
    const help = helpOf(t.payload)
    const payload: MultiplyPayload = {
      kind: MULTIPLY_KIND,
      presentation: MULTIPLY_PRESENTATION,
      level: content.level,
      rods: content.rods,
      item: { a, b, skills: stepSkillsOf(workedOf({ a, b }, content.rods)) },
      ...(slip ? { slip } : {}),
      ...(help ? { help: true } : {}),
    }
    return {
      fields: {
        slotId: itemId,
        slotIndex: itemIndex,
        // A skip records the answer shown, as arithmetic's does
        studentAnswer: typed ?? (t.outcome === 'skipped' ? a * b : 0),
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
    const item = multiplyPayloadItem(t.payload)
    if (!item) return null
    const worked = workedOf(item)
    const skills = (t.payload as { item?: { skills?: unknown } }).item?.skills
    return {
      answer: multiplyAnswerOf(item),
      kidAnswer: t.result.studentAnswer,
      itemSkills: Array.isArray(skills)
        ? skills.filter((s): s is string => typeof s === 'string')
        : stepSkillsOf(worked),
      strategySteps: worked ? worked.steps.map((s) => s.say) : [],
      complexity: worked?.steps.length,
      helpTags: helpOf(t.payload) ? ['step-help'] : [],
    }
  },

  itemFacts(content): Array<ItemFacts | null> {
    return content.items.map((i) => ({
      operands: [i.a, i.b],
      answer: multiplyAnswerOf(i),
      operator: '×',
    }))
  },
}
