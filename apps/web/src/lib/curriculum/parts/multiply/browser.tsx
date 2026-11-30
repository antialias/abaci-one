'use client'

/**
 * Multiply's browser half (multiply-divide §7.2, §7.4): the optimistic
 * check (display only; the server judges), the try items, the views, and
 * the wire it writes (the record body, the do-over write, the observer
 * broadcast). The broadcast is the shared `BroadcastState`: the factors
 * ride as `currentProblem.terms` `[a, b]`, the product as its `answer`, and
 * `presentationState` says `{ op: '×' }`.
 */

import { RetryTransitionScreen } from '@/components/practice/session/RetryTransitionScreen'
import type { InterludeProps, SessionKind } from '@/components/practice/session/sessionKind'
import type { BroadcastState } from '@/components/practice/session/types'
import { startTryClock, type TryResult } from '@/components/practice/session/useTryLifecycle'
import { partStateOf } from '@/db/schema/session-plan-normalize'
import type { BrowserKind } from '../browser-kind'
import type { RetryRoundItem, RetryRoundsState } from '../cursor/retry-rounds'
import { rodsOf } from '../soroban/steps'
import { MultiplyItemCard } from './browser/ItemCard'
import { MultiplyItemView } from './browser/ItemView'
import { MultiplyObserverView, observedFactOf } from './browser/ObserverView'
import { MultiplyTryCard } from './browser/TryCard'
import type { MultiplyAttempt, MultiplyOutgoing, MultiplyTryItem } from './browser/types'
import {
  MULTIPLY_KIND,
  type MultiplyFact,
  type MultiplyItem,
  multiplyAnswerOf,
  multiplyContentOf,
} from './content'

/** Rounds a wrong try can be retried in (the server's cursor: two) */
const MAX_ROUNDS = 2

/** What the check reads: an attempt's item */
type Checked = { item?: MultiplyFact }

const check = (at: Checked, answer: number) =>
  at.item !== undefined && answer === multiplyAnswerOf(at.item)

export const multiplyBrowserKind: BrowserKind<Checked, number> = {
  id: MULTIPLY_KIND,
  check,
}

const PHASES = new Set(['problem', 'feedback', 'tutorial'])

/** The broadcast's `presentationState`: the operator, for a watcher that draws it */
const PRESENTATION_STATE = { op: '×' } as const

const problemOf = (fact: MultiplyFact) => ({
  terms: [fact.a, fact.b],
  answer: multiplyAnswerOf(fact),
})

/** The broadcast body as an observer received it; null when no problem can be drawn from it. */
export function multiplyObservedStateOf(display: unknown): BroadcastState | null {
  if (!display || typeof display !== 'object') return null
  const d = display as Record<string, unknown>
  const problem = d.currentProblem as { terms?: unknown; answer?: unknown } | undefined
  const terms = Array.isArray(problem?.terms) ? problem.terms : []
  const fact = observedFactOf({
    currentProblem: {
      terms: terms.filter((t): t is number => typeof t === 'number'),
      answer: typeof problem?.answer === 'number' ? problem.answer : Number.NaN,
    },
  })
  if (!fact) return null
  const item = d.item as BroadcastState['item'] | undefined
  return {
    currentProblem: problemOf(fact),
    slotId: typeof d.slotId === 'string' ? d.slotId : '',
    phase: PHASES.has(d.phase as string) ? (d.phase as BroadcastState['phase']) : 'problem',
    studentAnswer: typeof d.studentAnswer === 'string' ? d.studentAnswer : '',
    isCorrect: typeof d.isCorrect === 'boolean' ? d.isCorrect : null,
    startedAt: typeof d.startedAt === 'number' ? d.startedAt : 0,
    purpose: 'focus',
    item: item ?? { partIndex: 0, itemId: '', doOver: false, round: 0 },
    presentationState: PRESENTATION_STATE,
  }
}

function MultiplyInterlude({ isVisible, round, itemCount, student, onComplete }: InterludeProps) {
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

export const multiplySessionKind: SessionKind<
  MultiplyTryItem,
  MultiplyAttempt,
  MultiplyOutgoing,
  never,
  number,
  Checked
> = {
  id: MULTIPLY_KIND,
  check,
  maxRounds: MAX_ROUNDS,
  tryItems: {
    attemptOf: (item) => ({ ...item, ...startTryClock(), userAnswer: '' }),
    outgoingOf: (attempt: MultiplyAttempt, result: TryResult) => ({
      key: `${attempt.partIndex}-${attempt.itemId}-${attempt.round}`,
      attempt,
      result,
    }),
    settleOutgoing: (outgoing, result) => ({ ...outgoing, result }),
  },

  tryItemOf({ partIndex, itemId, round, item }, { doOver }) {
    const shown = item as RetryRoundItem<MultiplyItem> | null
    if (!shown || !Number.isInteger(shown.a) || !Number.isInteger(shown.b)) return null
    return {
      partIndex,
      itemId,
      itemIndex: shown.itemIndex,
      // A do-over is shown with no round (the record sends 0)
      round: doOver ? 0 : round,
      item: { a: shown.a, b: shown.b },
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
    const slotIndex = multiplyContentOf(part).items.findIndex((i) => i.itemId === redo.itemId)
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

  broadcastOf: (_parts, attempt, { phase, isCorrect, startedAt, item }) => ({
    currentProblem: problemOf(attempt.item),
    slotId: attempt.itemId,
    phase,
    studentAnswer: attempt.userAnswer,
    isCorrect,
    startedAt,
    purpose: 'focus',
    item,
    presentationState: PRESENTATION_STATE,
  }),

  outgoingBroadcastOf(_parts, outgoing, last, { doOver, startedAt }) {
    const at = outgoing.attempt
    const same =
      last && last.item.partIndex === at.partIndex && last.item.itemId === at.itemId
        ? last.item
        : null
    return {
      currentProblem: problemOf(at.item),
      slotId: at.itemId,
      phase: 'feedback',
      studentAnswer: at.userAnswer,
      isCorrect: outgoing.result === 'correct',
      startedAt,
      purpose: 'focus',
      item: same ?? { partIndex: at.partIndex, itemId: at.itemId, doOver, round: at.round },
      presentationState: PRESENTATION_STATE,
    }
  },

  observedStateOf: multiplyObservedStateOf,

  // The watcher's mirror: the rods the problem uses (m + n + 1)
  mirrorColumnsOf: (state) => {
    const [a, b] = state.currentProblem.terms
    return Number.isInteger(a) && Number.isInteger(b)
      ? rodsOf({ op: 'multiply', multiplicand: a, multiplier: b })
      : 4
  },

  ItemView: MultiplyItemView,
  ObserverView: MultiplyObserverView,
  TryCard: MultiplyTryCard,
  ItemCard: MultiplyItemCard,
  Interlude: MultiplyInterlude,
}
