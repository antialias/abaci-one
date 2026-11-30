'use client'

/**
 * Divide's browser half (multiply-divide §7): the optimistic check (display
 * only; the server judges), the try items, the views, and the wire it
 * writes (the record body, the do-over write, the observer broadcast). The
 * broadcast is the shared `BroadcastState` (§7.4): the dividend and divisor
 * as `currentProblem.terms`, the quotient as its `answer`, and
 * `presentationState` `{ op: '÷', remainder, showRemainder }`.
 */

import { RetryTransitionScreen } from '@/components/practice/session/RetryTransitionScreen'
import type { InterludeProps, SessionKind } from '@/components/practice/session/sessionKind'
import type { BroadcastState } from '@/components/practice/session/types'
import { startTryClock, type TryResult } from '@/components/practice/session/useTryLifecycle'
import { partStateOf } from '@/db/schema/session-plan-normalize'
import type { SessionPlan } from '@/db/schema/session-plans'
import type { BrowserKind } from '../browser-kind'
import type { DivideSlip } from '../soroban/slips'
import type { RetryRoundItem, RetryRoundsState } from '../cursor/retry-rounds'
import { DivideItemCard } from './browser/ItemCard'
import { DivideItemView } from './browser/ItemView'
import { DivideObserverView, observedProblemOf } from './browser/ObserverView'
import { DivideTryCard } from './browser/TryCard'
import type { DivideAttempt, DivideOutgoing, DivideTryItem } from './browser/types'
import {
  DIVIDE_KIND,
  type DivideAnswer,
  type DivideItem,
  type DivideProblem,
  divideAnswerOf,
  divideContentOf,
  dividePayloadSlip,
  isDivideAnswer,
  sameAnswer,
} from './content'

/** Rounds a wrong try can be retried in (the server's cursor: two) */
const MAX_ROUNDS = 2

/** What the check reads: an attempt's item */
type Checked = { item?: DivideProblem }

const check = (at: Checked, answer: DivideAnswer) =>
  at.item !== undefined && isDivideAnswer(answer) && sameAnswer(answer, divideAnswerOf(at.item))

export const divideBrowserKind: BrowserKind<Checked, DivideAnswer> = {
  id: DIVIDE_KIND,
  check,
}

const PHASES = new Set(['problem', 'feedback', 'tutorial'])

/** The boxes as the watcher reads them: `21 r 6`, or the quotient alone where no remainder shows */
function typedOf(at: DivideAttempt, showRemainder: boolean): string {
  return showRemainder && (at.quotient || at.remainder)
    ? `${at.quotient} r ${at.remainder}`
    : at.quotient
}

function showsRemainder(parts: SessionPlan['parts'], partIndex: number): boolean {
  const part = parts[partIndex]
  return part ? divideContentOf(part).showRemainder : true
}

/**
 * The broadcast's presentation state: the operator, the right remainder,
 * whether the box shows, and once the server stored the try, the slip it
 * named (`stored`: null = none). An older watcher ignores what it does not read.
 */
function presentationStateOf(
  item: DivideProblem,
  showRemainder: boolean,
  stored?: { slip: DivideSlip | null }
) {
  return {
    op: '÷' as const,
    remainder: divideAnswerOf(item).remainder,
    showRemainder,
    ...(stored ? { stored: { slip: stored.slip } } : {}),
  }
}

/** The broadcast body as an observer received it; null when no division can be drawn from it. */
export function divideObservedStateOf(display: unknown): BroadcastState | null {
  if (!display || typeof display !== 'object') return null
  const d = display as Record<string, unknown>
  const problem = d.currentProblem as { terms?: unknown; answer?: unknown } | undefined
  const terms = Array.isArray(problem?.terms) ? problem.terms : []
  const division = observedProblemOf({
    currentProblem: {
      terms: terms.filter((t): t is number => typeof t === 'number'),
      answer: 0,
    },
  })
  if (!division) return null
  const item = d.item as BroadcastState['item'] | undefined
  const ps = d.presentationState as { showRemainder?: unknown; stored?: unknown } | undefined
  const shown = ps?.showRemainder
  const storedSlip = (ps?.stored as { slip?: unknown } | null | undefined)?.slip
  const stored =
    ps?.stored && typeof ps.stored === 'object'
      ? { slip: dividePayloadSlip({ slip: storedSlip }) }
      : undefined
  return {
    currentProblem: {
      terms: [division.dividend, division.divisor],
      answer: divideAnswerOf(division).quotient,
    },
    slotId: typeof d.slotId === 'string' ? d.slotId : '',
    phase: PHASES.has(d.phase as string) ? (d.phase as BroadcastState['phase']) : 'problem',
    studentAnswer: typeof d.studentAnswer === 'string' ? d.studentAnswer : '',
    isCorrect: typeof d.isCorrect === 'boolean' ? d.isCorrect : null,
    startedAt: typeof d.startedAt === 'number' ? d.startedAt : 0,
    purpose: 'focus',
    item: item ?? { partIndex: 0, itemId: '', doOver: false, round: 0 },
    presentationState: presentationStateOf(division, shown !== false, stored),
  }
}

function DivideInterlude({ isVisible, round, itemCount, student, onComplete }: InterludeProps) {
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

export const divideSessionKind: SessionKind<
  DivideTryItem,
  DivideAttempt,
  DivideOutgoing,
  never,
  DivideAnswer,
  Checked
> = {
  id: DIVIDE_KIND,
  check,
  maxRounds: MAX_ROUNDS,
  tryItems: {
    attemptOf: (item) => ({
      ...item,
      ...startTryClock(),
      quotient: '',
      remainder: '',
      focus: 'quotient',
    }),
    outgoingOf: (attempt: DivideAttempt, result: TryResult) => ({
      key: `${attempt.partIndex}-${attempt.itemId}-${attempt.round}`,
      attempt,
      result,
    }),
    settleOutgoing: (outgoing, result) => ({ ...outgoing, result }),
  },

  tryItemOf({ partIndex, itemId, round, item }, { doOver }) {
    const shown = item as RetryRoundItem<DivideItem> | null
    if (
      !shown ||
      !Number.isInteger(shown.dividend) ||
      !Number.isInteger(shown.divisor) ||
      shown.divisor < 1
    )
      return null
    return {
      partIndex,
      itemId,
      itemIndex: shown.itemIndex,
      // A do-over is shown with no round (the record sends 0)
      round: doOver ? 0 : round,
      item: { dividend: shown.dividend, divisor: shown.divisor },
    }
  },

  positionOf: (_parts, attempt) => ({
    partIndex: attempt.partIndex,
    itemId: attempt.itemId,
    round: attempt.round,
  }),

  doOverWriteOf({ playerId, planId, plan, redo, result, originalWasCorrect }) {
    const part = plan.parts[redo.partIndex]
    if (!part) return null
    const slotIndex = divideContentOf(part).items.findIndex((i) => i.itemId === redo.itemId)
    if (slotIndex < 0) return null
    return {
      playerId,
      planId,
      result: { ...result, slotId: redo.itemId, slotIndex, originalSlotIndex: slotIndex },
      redoContext: {
        itemId: redo.itemId,
        originalPartIndex: redo.partIndex,
        originalSlotIndex: slotIndex,
        originalWasCorrect,
      },
    }
  },

  roundSizeOf(plan, partIndex) {
    if (!plan.parts[partIndex]) return 0
    const state = partStateOf(plan, partIndex) as RetryRoundsState | undefined
    return state?.retry?.currentEpochItems?.length ?? 0
  },

  broadcastPhaseOf: () => null,

  broadcastOf: (parts, attempt, { phase, isCorrect, startedAt, item }) => {
    const shows = showsRemainder(parts, attempt.partIndex)
    return {
      currentProblem: {
        terms: [attempt.item.dividend, attempt.item.divisor],
        answer: divideAnswerOf(attempt.item).quotient,
      },
      slotId: attempt.itemId,
      phase,
      studentAnswer: typedOf(attempt, shows),
      isCorrect,
      startedAt,
      purpose: 'focus',
      item,
      presentationState: presentationStateOf(attempt.item, shows, attempt.stored),
    }
  },

  outgoingBroadcastOf(parts, outgoing, last, { doOver, startedAt }) {
    const at = outgoing.attempt
    const shows = showsRemainder(parts, at.partIndex)
    const same =
      last && last.item.partIndex === at.partIndex && last.item.itemId === at.itemId
        ? last.item
        : null
    return {
      currentProblem: {
        terms: [at.item.dividend, at.item.divisor],
        answer: divideAnswerOf(at.item).quotient,
      },
      slotId: at.itemId,
      phase: 'feedback',
      studentAnswer: typedOf(at, shows),
      isCorrect: outgoing.result === 'correct',
      startedAt,
      purpose: 'focus',
      item: same ?? { partIndex: at.partIndex, itemId: at.itemId, doOver, round: at.round },
      presentationState: presentationStateOf(at.item, shows, at.stored),
    }
  },

  observedStateOf: divideObservedStateOf,

  // The watcher's mirror: the dividend's rods and the two the quotient takes
  mirrorColumnsOf: (state) => String(state.currentProblem.terms[0] ?? 0).length + 2,

  ItemView: DivideItemView,
  ObserverView: DivideObserverView,
  TryCard: DivideTryCard,
  ItemCard: DivideItemCard,
  Interlude: DivideInterlude,
}
