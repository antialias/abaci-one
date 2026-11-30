'use client'

/**
 * Times tables' browser half (multiply-divide §7.1, §7.4): the optimistic
 * check (display only; the server judges), the try items, the views, and
 * the wire it writes (the record body, the do-over write, the observer
 * broadcast). The broadcast is the shared `BroadcastState`: the line rides
 * as `currentProblem.terms = [a, b]`, the product as its `answer`, and
 * `presentationState: { op: '×' }` (an older watcher draws the two numbers
 * with a plus until it reloads, A29 (28)).
 */

import { RetryTransitionScreen } from '@/components/practice/session/RetryTransitionScreen'
import type { InterludeProps, SessionKind } from '@/components/practice/session/sessionKind'
import type { BroadcastState } from '@/components/practice/session/types'
import { startTryClock, type TryResult } from '@/components/practice/session/useTryLifecycle'
import { partStateOf } from '@/db/schema/session-plan-normalize'
import type { BrowserKind } from '../browser-kind'
import type { RetryRoundItem, RetryRoundsState } from '../cursor/retry-rounds'
import { TimesTablesItemCard } from './browser/ItemCard'
import { TimesTablesItemView } from './browser/ItemView'
import { observedLineOf, TimesTablesObserverView } from './browser/ObserverView'
import { TimesTablesTryCard } from './browser/TryCard'
import type { TimesTablesAttempt, TimesTablesOutgoing, TimesTablesTryItem } from './browser/types'
import {
  TIMES_TABLES_KIND,
  type TimesTablesFact,
  type TimesTablesItem,
  timesTablesAnswerOf,
  timesTablesContentOf,
} from './content'

/** Rounds a wrong try can be retried in (the server's cursor: two) */
const MAX_ROUNDS = 2

/** The broadcast's own field: the operator between the two terms */
const MULTIPLY_STATE = { op: '×' } as const

/** What the check reads: an attempt's item */
type Checked = { item?: TimesTablesFact }

const check = (at: Checked, answer: number) =>
  at.item !== undefined && answer === timesTablesAnswerOf(at.item)

export const timesTablesBrowserKind: BrowserKind<Checked, number> = {
  id: TIMES_TABLES_KIND,
  check,
}

const PHASES = new Set(['problem', 'feedback', 'tutorial'])

/** The broadcast body as an observer received it; null when no line can be drawn from it. */
export function timesTablesObservedStateOf(display: unknown): BroadcastState | null {
  if (!display || typeof display !== 'object') return null
  const d = display as Record<string, unknown>
  const problem = d.currentProblem as { terms?: unknown; answer?: unknown } | undefined
  const terms = Array.isArray(problem?.terms) ? problem.terms : []
  const line = observedLineOf({
    currentProblem: {
      terms: terms.filter((t): t is number => typeof t === 'number').slice(0, 2),
      answer: typeof problem?.answer === 'number' ? problem.answer : Number.NaN,
    },
  })
  if (!line) return null
  const item = d.item as BroadcastState['item'] | undefined
  return {
    currentProblem: { terms: [line.a, line.b], answer: timesTablesAnswerOf(line) },
    slotId: typeof d.slotId === 'string' ? d.slotId : '',
    phase: PHASES.has(d.phase as string) ? (d.phase as BroadcastState['phase']) : 'problem',
    studentAnswer: typeof d.studentAnswer === 'string' ? d.studentAnswer : '',
    isCorrect: typeof d.isCorrect === 'boolean' ? d.isCorrect : null,
    startedAt: typeof d.startedAt === 'number' ? d.startedAt : 0,
    purpose: 'focus',
    item: item ?? { partIndex: 0, itemId: '', doOver: false, round: 0 },
    presentationState: MULTIPLY_STATE,
  }
}

function TimesTablesInterlude({
  isVisible,
  round,
  itemCount,
  student,
  onComplete,
}: InterludeProps) {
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

export const timesTablesSessionKind: SessionKind<
  TimesTablesTryItem,
  TimesTablesAttempt,
  TimesTablesOutgoing,
  never,
  number,
  Checked
> = {
  id: TIMES_TABLES_KIND,
  check,
  maxRounds: MAX_ROUNDS,
  tryItems: {
    attemptOf: (item) => ({ ...item, ...startTryClock(), userAnswer: '' }),
    outgoingOf: (attempt: TimesTablesAttempt, result: TryResult) => ({
      key: `${attempt.partIndex}-${attempt.itemId}-${attempt.round}`,
      attempt,
      result,
    }),
    settleOutgoing: (outgoing, result) => ({ ...outgoing, result }),
  },

  tryItemOf({ partIndex, itemId, round, item }, { doOver }) {
    const shown = item as RetryRoundItem<TimesTablesItem> | null
    if (!shown || typeof shown.a !== 'number' || typeof shown.b !== 'number') return null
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
    const slotIndex = timesTablesContentOf(part).items.findIndex((i) => i.itemId === redo.itemId)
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
    currentProblem: {
      terms: [attempt.item.a, attempt.item.b],
      answer: timesTablesAnswerOf(attempt.item),
    },
    slotId: attempt.itemId,
    phase,
    studentAnswer: attempt.userAnswer,
    isCorrect,
    startedAt,
    purpose: 'focus',
    item,
    presentationState: MULTIPLY_STATE,
  }),

  outgoingBroadcastOf(_parts, outgoing, last, { doOver, startedAt }) {
    const at = outgoing.attempt
    const same =
      last && last.item.partIndex === at.partIndex && last.item.itemId === at.itemId
        ? last.item
        : null
    return {
      currentProblem: { terms: [at.item.a, at.item.b], answer: timesTablesAnswerOf(at.item) },
      slotId: at.itemId,
      phase: 'feedback',
      studentAnswer: at.userAnswer,
      isCorrect: outgoing.result === 'correct',
      startedAt,
      purpose: 'focus',
      item: same ?? { partIndex: at.partIndex, itemId: at.itemId, doOver, round: at.round },
      presentationState: MULTIPLY_STATE,
    }
  },

  observedStateOf: timesTablesObservedStateOf,

  // The watcher's mirror: a column for a one-digit product, two for two
  mirrorColumnsOf: (state) => (state.currentProblem.answer >= 10 ? 2 : 1),

  ItemView: TimesTablesItemView,
  ObserverView: TimesTablesObserverView,
  TryCard: TimesTablesTryCard,
  ItemCard: TimesTablesItemCard,
  Interlude: TimesTablesInterlude,
}
