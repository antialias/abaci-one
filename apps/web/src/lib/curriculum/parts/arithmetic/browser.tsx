'use client'

/**
 * Arithmetic's browser half (practice-kinds plan §1.3, K9; §4 K5a-3b): its
 * optimistic check (amendment A11), the same comparison the server's `judge`
 * makes and the screen has always shown at once, and what the session shell
 * reads of it through `parts/browser-registry.ts`: the try items, the views
 * (`ItemView`, `ObserverView`, `TryCard`, `Interlude`) and the wire it writes
 * (the record bodies, the do-over write, the observer broadcast). The check is
 * display only.
 */

import { RetryTransitionScreen } from '@/components/practice/session/RetryTransitionScreen'
import type {
  InterludeProps,
  ObserverViewProps,
  SessionKind,
} from '@/components/practice/session/sessionKind'
import type {
  ActiveRedo,
  BroadcastComplexity,
  BroadcastState,
  RecordRedoParams,
} from '@/components/practice/session/types'
import { sameProblem } from '@/db/schema/session-plan-helpers'
import type { GeneratedProblem, ProblemSlot, SlotResult } from '@/db/schema/session-plans'
import type { BrowserKind } from '../browser-kind'
import { ArithmeticItemCard } from './browser/ItemCard'
import {
  ArithmeticItemView,
  type ArithmeticItemViewProps,
  answeredProblemIdentity,
} from './browser/ItemView'
import { ArithmeticObserverView } from './browser/ObserverView'
import { extractTargetSkillName } from './browser/PurposeBadge'
import { ArithmeticTryCard } from './browser/TryCard'
import {
  type AttemptInput,
  arithmeticTryItems,
  type DigitEntryPhase,
  type FlashShown,
  type InitialProblemData,
  type OutgoingAttempt,
} from './browser/useDigitEntry'
import { FlashFindingCard } from './presentations/flash-anzan/browser/FlashFindingCard'
import { FlashItemView } from './presentations/flash-anzan/browser/FlashItemView'
import { FlashObserverView } from './presentations/flash-anzan/browser/FlashObserverView'
import { FLASH_ANZAN, isFlashGiveUp, isFlashPart } from './presentations/flash-anzan/presentation'
import { flashFindingSummariesOf } from './presentations/flash-anzan/summary'
import { ListeningItemView } from './presentations/listening/browser/ListeningItemView'
import { ListeningObserverView } from './presentations/listening/browser/ListeningObserverView'
import { isListeningPart, LISTENING } from './presentations/listening/presentation'
import { isPacedPart } from './presentations/paced/parts'
import {
  arithmeticRetryRoundSize,
  arithmeticSlotAt,
  arithmeticSlotOf,
  arithmeticSlotOfProblem,
} from './session-view'
import { type ArithmeticItem, arithmeticRoundsOf } from './state'

/** What the check reads of an item: its problem (an item on the plan, or an attempt at one). */
type Checked = { problem?: Pick<GeneratedProblem, 'answer'> }

/** A paced card (Flash K8, Listening K10) before its first term, and once its terms are done (K8 review F5) */
const FLASH_LEAD_IN: FlashShown = { term: null, done: false, replays: 0 }
const FLASH_DONE: FlashShown = { term: null, done: true, replays: 0 }

const check = (item: Checked, answer: number) =>
  item.problem !== undefined && answer === item.problem.answer

export const arithmeticBrowserKind: BrowserKind<Checked, number> = {
  id: 'arithmetic',
  check,
}

/**
 * The do-over write for a tapped item: the result names the item
 * (`slotId = itemId`) and `redoContext.itemId` names it to a server from Phase
 * 5a on; the item's slot index rides beside it for servers before that (the
 * indices must agree with the id).
 */
export function doOverWriteOf({
  playerId,
  planId,
  redo,
  slotIndex,
  result,
  originalWasCorrect,
}: {
  playerId: string
  planId: string
  redo: Pick<ActiveRedo, 'partIndex' | 'itemId'>
  /** The item's slot index, read off the item */
  slotIndex: number
  result: Omit<SlotResult, 'timestamp' | 'partNumber'> & { tryId: string }
  originalWasCorrect: boolean
}): RecordRedoParams {
  return {
    playerId,
    planId,
    result: { ...result, slotId: redo.itemId, slotIndex, originalSlotIndex: slotIndex },
    redoContext: {
      itemId: redo.itemId,
      originalPartIndex: redo.partIndex,
      originalSlotIndex: slotIndex,
      // For servers from before Phase 1; a current server derives it
      originalWasCorrect,
    },
  }
}

/** Complexity data of a slot, for the observer's tooltip. */
function complexityOf(slot: ProblemSlot | undefined): BroadcastComplexity | undefined {
  if (!slot) return undefined

  const bounds = slot.complexityBounds
  const trace = slot.problem?.generationTrace
  const hasBounds = bounds && (bounds.min !== undefined || bounds.max !== undefined)
  const hasCost = trace?.totalComplexityCost !== undefined

  if (!hasBounds && !hasCost) return undefined

  return {
    bounds: hasBounds ? { min: bounds?.min, max: bounds?.max } : undefined,
    totalCost: trace?.totalComplexityCost,
    stepCount: trace?.steps?.length,
    targetSkillName: extractTargetSkillName(slot) ?? undefined,
  }
}

const PURPOSES = new Set(['focus', 'reinforce', 'review', 'challenge'])
const PHASES = new Set(['problem', 'feedback', 'tutorial'])

/**
 * Arithmetic's broadcast body as an observer received it (K5b): the
 * `KindBroadcast`'s `display`, which is `broadcastOf`'s `BroadcastState`, or
 * the top-level fields an older kid screen sends, which are the same fields.
 * Null when the problem cannot be drawn from it.
 */
export function observedStateOf(display: unknown): BroadcastState | null {
  if (!display || typeof display !== 'object') return null
  const d = display as Record<string, unknown>
  const problem = d.currentProblem as { terms?: unknown; answer?: unknown } | undefined
  if (
    !problem ||
    !Array.isArray(problem.terms) ||
    !problem.terms.every((t) => typeof t === 'number') ||
    typeof problem.answer !== 'number'
  ) {
    return null
  }
  const item = d.item as BroadcastState['item'] | undefined
  return {
    currentProblem: { terms: problem.terms as number[], answer: problem.answer },
    slotId: typeof d.slotId === 'string' ? d.slotId : '',
    phase: PHASES.has(d.phase as string) ? (d.phase as BroadcastState['phase']) : 'problem',
    studentAnswer: typeof d.studentAnswer === 'string' ? d.studentAnswer : '',
    isCorrect: typeof d.isCorrect === 'boolean' ? d.isCorrect : null,
    startedAt: typeof d.startedAt === 'number' ? d.startedAt : 0,
    purpose: PURPOSES.has(d.purpose as string) ? (d.purpose as BroadcastState['purpose']) : 'focus',
    complexity: (d.complexity as BroadcastComplexity | undefined) ?? undefined,
    item: item ?? { partIndex: 0, itemId: '', doOver: false, round: 0 },
    ...(d.presentationState !== undefined ? { presentationState: d.presentationState } : {}),
  }
}

/**
 * The item view of the part on screen (the attempt's, a do-over's, else the
 * plan's): Flash's own (K8), Listening's (K10), else arithmetic's. Another view at a part
 * boundary remounts, as another kind's does.
 */
function ArithmeticPartItemView(props: ArithmeticItemViewProps) {
  const { plan, lifecycle, redo } = props
  const partIndex =
    lifecycle.attempt?.partIndex ?? (redo?.isActive ? redo.partIndex : plan.currentPartIndex)
  const part = plan.parts[partIndex]
  return isFlashPart(part) ? (
    <FlashItemView {...props} />
  ) : isListeningPart(part) ? (
    <ListeningItemView {...props} />
  ) : (
    <ArithmeticItemView {...props} />
  )
}

/** The live view of the presentation watched: Flash's own (K8), Listening's (K10), else arithmetic's */
function ArithmeticPartObserverView(props: ObserverViewProps) {
  return props.presentation === FLASH_ANZAN ? (
    <FlashObserverView {...props} />
  ) : props.presentation === LISTENING ? (
    <ListeningObserverView {...props} />
  ) : (
    <ArithmeticObserverView {...props} />
  )
}

/** The round interlude: the retry round's transition screen. */
function ArithmeticInterlude({ isVisible, round, itemCount, student, onComplete }: InterludeProps) {
  return (
    <RetryTransitionScreen
      isVisible={isVisible}
      epochNumber={round}
      problemCount={itemCount}
      student={student}
      onComplete={onComplete}
    />
  )
}

export const arithmeticSessionKind: SessionKind<
  InitialProblemData,
  AttemptInput,
  OutgoingAttempt,
  DigitEntryPhase,
  number,
  Checked
> = {
  id: 'arithmetic',
  check,
  roundsOf: arithmeticRoundsOf,
  // A Flash give-up (A48), read by Flash's own reader: "Gave up" on the grown-up's pages
  gaveUpOf: isFlashGiveUp,
  tryItems: arithmeticTryItems,

  tryItemOf({ partIndex, item }, { doOver }) {
    const shown = item as ArithmeticItem
    if (!shown.problem) return null
    // A do-over is shown as its slot, with no round (the record sends 0)
    return doOver
      ? { problem: shown.problem, slotIndex: shown.originalSlotIndex, partIndex }
      : {
          problem: shown.problem,
          slotIndex: shown.originalSlotIndex,
          partIndex,
          epochNumber: shown.epochNumber,
        }
  },

  positionOf(parts, attempt) {
    const identity = answeredProblemIdentity(parts, attempt)
    return {
      partIndex: identity.partIndex,
      itemId: identity.slotId,
      round: identity.epochNumber,
    }
  },

  doOverWriteOf({ plan, redo, ...rest }) {
    const found = arithmeticSlotOf(plan.parts[redo.partIndex], redo.itemId)
    return found ? doOverWriteOf({ ...rest, redo, slotIndex: found.slotIndex }) : null
  },

  roundSizeOf: arithmeticRetryRoundSize,

  broadcastPhaseOf: (phase) => (phase === 'helpMode' ? 'tutorial' : null),

  broadcastOf(parts, attempt, { phase, isCorrect, startedAt, item }) {
    // The slot of the problem on screen (its own part and slot: a retry's
    // original slot, a do-over's slot), not the plan's cursor
    const slot = arithmeticSlotAt(parts, attempt.partIndex, attempt.slotIndex)
    return {
      currentProblem: {
        terms: attempt.problem.terms,
        answer: attempt.problem.answer,
      },
      slotId: slot?.slotId ?? '',
      phase,
      studentAnswer: attempt.userAnswer,
      isCorrect,
      startedAt,
      purpose: slot?.purpose ?? 'focus',
      complexity: complexityOf(slot),
      item,
      // Flash's or Listening's card, for a live view that draws it in step
      // (K8, K10): from an item's first broadcast, before the kid's card
      // writes it (review F5)
      ...(isPacedPart(parts[attempt.partIndex])
        ? { presentationState: attempt.flash ?? FLASH_LEAD_IN }
        : {}),
    }
  },

  outgoingBroadcastOf(parts, outgoing, last, { doOver, startedAt }) {
    // During transitioning the observer sees the outgoing (answered) problem:
    // the item last broadcast as on screen, with its own round and do-over
    // flag (the redo state may already be cleared by then)
    const outgoingItem =
      last &&
      last.item.partIndex === outgoing.partIndex &&
      sameProblem(last.attempt.problem, outgoing.problem)
        ? last.item
        : null
    const outgoingSlot = outgoingItem
      ? arithmeticSlotOf(parts[outgoingItem.partIndex], outgoingItem.itemId)?.slot
      : arithmeticSlotOfProblem(parts, outgoing.partIndex, outgoing.problem)
    return {
      currentProblem: {
        terms: outgoing.problem.terms,
        answer: outgoing.problem.answer,
      },
      slotId: outgoingSlot?.slotId ?? '',
      phase: 'feedback',
      studentAnswer: outgoing.userAnswer,
      isCorrect: outgoing.result === 'correct',
      startedAt,
      purpose: outgoingSlot?.purpose ?? 'focus',
      complexity: complexityOf(outgoingSlot),
      // An answered Flash or Listening item: its card is done
      ...(isPacedPart(parts[outgoing.partIndex]) ? { presentationState: FLASH_DONE } : {}),
      item: outgoingItem ?? {
        partIndex: outgoing.partIndex,
        itemId: outgoingSlot?.slotId ?? '',
        doOver,
        round: 0,
      },
    }
  },

  observedStateOf: observedStateOf,

  // The mirror has a column per digit of the answer (as the kid's dock)
  mirrorColumnsOf: (state) => String(Math.abs(state.currentProblem.answer)).length,

  // Flash's card for each of its parts that looked for the kid's level (A47, picture 3)
  // (a completed session only: `flashFindingSummariesOf`)
  summaryCards(plan, kid) {
    return flashFindingSummariesOf(plan).map(({ partIndex, summary }) => (
      <FlashFindingCard key={`flash-finding-${partIndex}`} summary={summary} name={kid.name} />
    ))
  },

  ItemView: ArithmeticPartItemView,
  ObserverView: ArithmeticPartObserverView,
  TryCard: ArithmeticTryCard,
  ItemCard: ArithmeticItemCard,
  Interlude: ArithmeticInterlude,
}
