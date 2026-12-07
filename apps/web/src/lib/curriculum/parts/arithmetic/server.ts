/**
 * The arithmetic part kind: slots, retry rounds and do-overs behind the
 * `PartKind` contract (session architecture §1.2, Phase 2).
 *
 * `Content` = the part's slots, `State` = the cursor and its retry round
 * (`{ slotIndex, retry }`, the part's `part_states` entry, see `state.ts`),
 * `Item` = the slot or retry-round item shown next.
 *
 * Pure (no database, no server-only imports), so the registry can be read on
 * either side; the name follows the plan's module layout.
 */

import type {
  ProblemSlot,
  SessionPart,
  SlotResult,
  TryEvidence,
  TryPayload,
} from '@/db/schema/session-plans'
import type { KindTry, KindTryRecord, PartKind, Presentation } from '../kind'
import {
  arithmeticItemFacts,
  arithmeticItemPurposes,
  arithmeticTryStory,
  formatProblemExpression,
} from './describe'
import { type TryEntryPayload, tryEntryOf } from './entry'
import { type HelpedTermsPayload, helpedTermsOf } from './helped'
import { arithmeticPresentationOf, arithmeticPresentations } from './presentations'
import { FLASH_ANZAN, flashAgainOf, isFlashPart } from './presentations/flash-anzan/presentation'
import { flashAfterTry, flashPayloadOf } from './presentations/flash-anzan/server'
import { isListeningPart } from './presentations/listening/presentation'
import { listeningPayloadOf } from './presentations/listening/server'
import { isPacedPart } from './presentations/paced/parts'
import {
  type ArithmeticContent,
  type ArithmeticItem,
  type ArithmeticState,
  arithmeticContentOf,
  arithmeticCursor,
  expectedArithmeticItem,
  MAX_RETRY_EPOCHS,
} from './state'
import { arithmeticTryReadingOf } from './try-reading'

/**
 * A do-over's effect without settling: a correct do-over of an item whose
 * latest counted try was wrong redeems it; anything else (practice-only,
 * wrong, a part with no retry state) returns `state` itself.
 *
 * The kind's `applyTryAside`: a do-over outside the part being practiced
 * (another part, or a break) redeems without settling (§10 P2-3). The shared
 * cursor's `redeem` since K3.
 */
export function redeemByDoOver(
  slots: ArithmeticContent,
  state: ArithmeticState,
  t: KindTry
): ArithmeticState {
  return arithmeticCursor.redeem(slots, state, t)
}

/**
 * A part's presentation (§1.3 `presentationOf`): the registered one, with the
 * ledger's `abacusAvailable` as the part decides it (a linear part on the
 * ramp keeps the working abacus, `useAbacus`), which is what the axes read
 * before K3. An id this image does not register (a newer image's
 * presentation, read after a rollback) is its own: labelled by its id, its
 * own mastery mode (§3.1), the abacus as the part says.
 */
export function arithmeticPartPresentation(part: SessionPart): Presentation<SessionPart> {
  const id = arithmeticPresentationOf(part)
  const registered = arithmeticPresentations.get(id)
  const presentation: Presentation<SessionPart> = registered ?? {
    id,
    label: id,
    emoji: '⭐',
    family: 'abacus',
    sentence: '',
    startingMinutes: 5,
    masteryMode: id,
    axes: { layer: id, modality: 'visual', abacusAvailable: false, input: 'keypad' },
    needsPhysicalAbacus: (p) => p.useAbacus === true,
    autoPause: true,
  }
  if (typeof part.useAbacus !== 'boolean') return presentation
  if (presentation.axes.abacusAvailable === part.useAbacus) return presentation
  return { ...presentation, axes: { ...presentation.axes, abacusAvailable: part.useAbacus } }
}

/**
 * What an arithmetic try is evidence of: the skills the row says it exercised
 * and its part's presentation. `skillsExercised` is today's evidence, the
 * list every BKT reader and the skill-attempt bump read; it is not always the
 * problem's `skillsRequired` (seeded rows store every skill a problem used,
 * the journey simulator the skills it challenged). A row without a
 * `skillsExercised` array is not evidence, as every reader skips it today
 * (`session-planner.ts` history, `evidence-query.ts` `toBktEvidence`).
 */
export function arithmeticEvidenceOf(
  part: { type?: unknown } | undefined,
  row: Pick<SlotResult, 'skillsExercised'>
): TryEvidence | null {
  const skills: unknown = row.skillsExercised
  if (!Array.isArray(skills)) return null
  return { skills: skills as string[], presentation: arithmeticPresentationOf(part) }
}

/**
 * A try's stored payload on an Abacus, Visualize or Linear part: `{ kind }`,
 * and for a stretch slot (number size N2) `size: { level, digits }`, the
 * part's level and the slot's width, which the size ladder reads back
 */
export function stretchPayloadOf(
  part: Pick<SessionPart, 'size'> | undefined,
  slot: Pick<ProblemSlot, 'stretch'> | undefined
): { kind: 'arithmetic'; size?: { level: number; digits: number } } {
  const digits = slot?.stretch?.digits
  if (typeof digits !== 'number') return { kind: 'arithmetic' }
  const level = part?.size?.level
  return { kind: 'arithmetic', size: { level: typeof level === 'number' ? level : 1, digits } }
}

/**
 * The pad's record of a try's digits (A51) as the row keeps it: the tab's
 * `entry` when well formed, else nothing (never zeros: a row without it was
 * not recorded). Never refuses the try.
 */
export function entryFieldOf(sent: TryPayload): TryEntryPayload {
  const entry = tryEntryOf(sent.entry)
  return entry ? { entry } : {}
}

/**
 * Which numbers in the sum help was used on (A52) as the row keeps it: the
 * tab's `helpedTerms` when well formed and each under the slot's own number
 * of terms, else nothing (never an empty default). Never refuses the try.
 */
export function helpedTermsFieldOf(sent: TryPayload, termCount: number): HelpedTermsPayload {
  const helpedTerms = helpedTermsOf(sent.helpedTerms, termCount)
  return helpedTerms ? { helpedTerms } : {}
}

export const arithmeticKind: PartKind<
  ArithmeticContent,
  ArithmeticState,
  ArithmeticItem,
  SessionPart
> = {
  id: 'arithmetic',

  // The slots, saying the part's rounds when they are not the default (A50)
  contentOf: arithmeticContentOf,

  // Sessions from before problem pre-generation have slots without problems
  isPlayable: (slots) => slots.every((slot) => !!slot.problem),

  // The cursor is the shared one (K3, decision K4): slots in order, two retry
  // rounds, redemption, do-overs. A do-over is refused for an item the part
  // does not have, one with no try, or one whose answer was divulged (a wrong
  // try of the last retry round, which shows the answer; the dots' copy reads
  // the same, `SessionProgressIndicator`): moved here from `recordRedoResult`
  // in K2, where it was a plain Error (500); refused here it is the
  // recorder's quiet 409 `SLOT_MISMATCH` (R14).
  initialState: arithmeticCursor.initialState,
  answerShown: arithmeticCursor.answerShown,
  acceptsDoOver: arithmeticCursor.acceptsDoOver,
  whyNotDoOver: arithmeticCursor.whyNotDoOver,
  applyTry: arithmeticCursor.applyTry,
  applyTryAside: arithmeticCursor.applyTryAside,
  // A47: a Flash part with a run moves its dials after each counted first
  // try and makes its next problem anew at them; every other part: unchanged
  afterTry: (part, state, _tries, t) => (isFlashPart(part) ? flashAfterTry(part, state, t) : null),
  isDone: arithmeticCursor.isDone,
  progress: arithmeticCursor.progress,
  // The cursor counts in the kind's most rounds; a part with fewer (A50:
  // Flash, none) has that many fewer left at every item
  roundsRemaining: (slots, state, itemId) =>
    Math.max(
      0,
      arithmeticCursor.roundsRemaining(slots, state, itemId) -
        (MAX_RETRY_EPOCHS - (slots.rounds ?? MAX_RETRY_EPOCHS))
    ),

  // What the student is shown, as this kind has always shown it (`slotId`,
  // `epochNumber`, a retry's problem from the queue)
  expectedItem: expectedArithmeticItem,

  presentations: arithmeticPresentations,

  items: (slots) => slots.map((slot) => ({ itemId: slot.slotId })),

  itemOf(slots, itemId) {
    const index = slots.findIndex((s) => s.slotId === itemId)
    if (index < 0) return null
    const slot = slots[index]
    return {
      slotId: slot.slotId,
      originalSlotIndex: index,
      epochNumber: 0,
      retryIndex: null,
      problem: slot.problem,
      purpose: slot.purpose,
    }
  },

  judge(slots, itemId, answer) {
    const problem = slots.find((s) => s.slotId === itemId)?.problem
    return problem !== undefined && answer === problem.answer
  },

  // A Flash or Listening try is recorded, not counted (K8 A33, K10 A36): its
  // skills stay on the stored problem, and no reader of arithmetic's
  // evidence sees it
  evidenceOf: (part, t: KindTryRecord) =>
    isPacedPart(part) ? null : arithmeticEvidenceOf(part, t.result),

  describe(_part, t) {
    const problem = t.payload.problem as SlotResult['problem'] | undefined
    if (!problem || !Array.isArray(problem.terms)) return 'a problem'
    const line = formatProblemExpression(problem.terms, problem.answer)
    // A Flash try that used Watch again says so, and how often (A43.1)
    const again = t.payload.presentation === FLASH_ANZAN ? flashAgainOf(t.payload) : undefined
    if (again === undefined) return line
    return again === 1
      ? `${line} after watching again`
      : `${line} after watching again ${again} times`
  },

  // The song's story of a try (K5b): the problem the row answered, the kid's
  // stored answer, the on-screen abacus as a help tag
  storyOf: (_part, t) =>
    arithmeticTryStory(
      t.payload.problem as SlotResult['problem'] | undefined,
      t.result,
      t.payload.usedOnScreenAbacus
    ),

  // The share card's and the observer's facts per slot (K5b)
  itemFacts: arithmeticItemFacts,
  itemPurposes: arithmeticItemPurposes,

  // The stored payload is `{ kind: 'arithmetic' }`: the snapshot stays at top
  // level (K6, K14), and the in-memory payload lifts it
  payloadOf: (row) => ({
    ...(row.payload ?? { kind: 'arithmetic' }),
    problem: row.problem,
    usedOnScreenAbacus: row.usedOnScreenAbacus,
  }),

  // The part's presentation; its `axes` are what the ledger adapter copies
  // (L/ledger/adapters/problem-result.ts), as `presentationOf` answered
  // before K3. The mastery mode is the presentation's (`bktMode` is retired).
  presentationOf: arithmeticPartPresentation,

  // A retry item shares its slot's id; its round is the retry round
  itemPositionOf: (item) => ({ itemId: item.slotId, round: item.epochNumber }),

  // A `record_try` row keeps the top-level snapshot every older reader reads
  // (K6, K14); a skip or timeout in today's frozen projection (§3.1, S4)
  snapshotOf(slots, itemId, t, part) {
    const slotIndex = slots.findIndex((s) => s.slotId === itemId)
    const problem = slots[slotIndex]?.problem
    if (!problem) return null
    const answered = t.outcome === 'answered'
    return {
      fields: {
        slotId: itemId,
        slotIndex,
        problem,
        studentAnswer: answered ? (t.answer as number) : problem.answer,
        skillsExercised: problem.skillsRequired,
        usedOnScreenAbacus: t.payload.usedOnScreenAbacus === true,
        ...(answered ? {} : { hadHelp: true, helpTrigger: 'manual' as const }),
      },
      // Flash's payload carries the answered slot's dials (A47; an old part's level and
      // pacing, K8) and a give-up on a try with no answer (A48), Listening's its level
      // and pacing from the part (K10);
      // a stretch slot's carries the part's size level and its width (number size N2),
      // from the stored slot and part, never from what the tab sent.
      // Every one keeps the pad's record of the try's digits when the tab sent
      // it well formed (A51), and Abacus, Visualize and Linear which numbers
      // help was used on (A52; the paced cards have no help on a number):
      // evidence only, read by nothing that judges
      payload: {
        ...(part && isFlashPart(part)
          ? flashPayloadOf(part, t.payload, slots[slotIndex], t.outcome)
          : part && isListeningPart(part)
            ? listeningPayloadOf(part, t.payload)
            : {
                ...stretchPayloadOf(part, slots[slotIndex]),
                ...helpedTermsFieldOf(t.payload, problem.terms.length),
              }),
        ...entryFieldOf(t.payload),
      },
    }
  },

  // The per-kid report's reading of a try (A53), in its own file
  tryReadingOf: arithmeticTryReadingOf,
}
