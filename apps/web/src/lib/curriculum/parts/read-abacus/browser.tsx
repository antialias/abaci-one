'use client'

/**
 * Read the abacus's browser half (practice-kinds §1.3, §5.2): the optimistic
 * check (display only; the server judges), the try items, the views, and
 * the wire it writes (the record body, the do-over write, the observer
 * broadcast). The broadcast is the shared `BroadcastState`: the number read
 * rides as `currentProblem.answer`, with no terms.
 */

import { RetryTransitionScreen } from '@/components/practice/session/RetryTransitionScreen'
import type { InterludeProps, SessionKind } from '@/components/practice/session/sessionKind'
import type { BroadcastState } from '@/components/practice/session/types'
import { startTryClock, type TryResult } from '@/components/practice/session/useTryLifecycle'
import { partStateOf } from '@/db/schema/session-plan-normalize'
import type { BrowserKind } from '../browser-kind'
import type { RetryRoundItem, RetryRoundsState } from '../cursor/retry-rounds'
import { ReadAbacusItemCard } from './browser/ItemCard'
import { ReadAbacusItemView } from './browser/ItemView'
import { ReadAbacusObserverView, readColumnsOf } from './browser/ObserverView'
import { ReadAbacusTryCard } from './browser/TryCard'
import type { ReadAttempt, ReadOutgoing, ReadTryItem } from './browser/types'
import { READ_ABACUS_KIND, type ReadAbacusItem, readAbacusContentOf } from './content'

/** Rounds a wrong try can be retried in (the server's cursor: two) */
const MAX_ROUNDS = 2

/** What the check reads: an attempt's item */
type Checked = { item?: Pick<ReadAbacusItem, 'value'> }

const check = (at: Checked, answer: number) => at.item !== undefined && answer === at.item.value

export const readAbacusBrowserKind: BrowserKind<Checked, number> = {
  id: READ_ABACUS_KIND,
  check,
}

const PHASES = new Set(['problem', 'feedback', 'tutorial'])

/** The broadcast body as an observer received it; null when no number can be drawn from it. */
export function readObservedStateOf(display: unknown): BroadcastState | null {
  if (!display || typeof display !== 'object') return null
  const d = display as Record<string, unknown>
  const problem = d.currentProblem as { answer?: unknown } | undefined
  if (!problem || typeof problem.answer !== 'number' || !Number.isFinite(problem.answer)) {
    return null
  }
  const item = d.item as BroadcastState['item'] | undefined
  return {
    currentProblem: { terms: [], answer: problem.answer },
    slotId: typeof d.slotId === 'string' ? d.slotId : '',
    phase: PHASES.has(d.phase as string) ? (d.phase as BroadcastState['phase']) : 'problem',
    studentAnswer: typeof d.studentAnswer === 'string' ? d.studentAnswer : '',
    isCorrect: typeof d.isCorrect === 'boolean' ? d.isCorrect : null,
    startedAt: typeof d.startedAt === 'number' ? d.startedAt : 0,
    purpose: 'focus',
    item: item ?? { partIndex: 0, itemId: '', doOver: false, round: 0 },
  }
}

function ReadAbacusInterlude({ isVisible, round, itemCount, student, onComplete }: InterludeProps) {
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

export const readAbacusSessionKind: SessionKind<
  ReadTryItem,
  ReadAttempt,
  ReadOutgoing,
  never,
  number,
  Checked
> = {
  id: READ_ABACUS_KIND,
  check,
  roundsOf: () => MAX_ROUNDS,
  tryItems: {
    attemptOf: (item) => ({ ...item, ...startTryClock(), userAnswer: '' }),
    outgoingOf: (attempt: ReadAttempt, result: TryResult) => ({
      key: `${attempt.partIndex}-${attempt.itemId}-${attempt.round}`,
      attempt,
      result,
    }),
    settleOutgoing: (outgoing, result) => ({ ...outgoing, result }),
  },

  tryItemOf({ partIndex, itemId, round, item }, { doOver }) {
    const shown = item as RetryRoundItem<ReadAbacusItem> | null
    if (!shown || typeof shown.value !== 'number') return null
    return {
      partIndex,
      itemId,
      itemIndex: shown.itemIndex,
      // A do-over is shown with no round (the record sends 0)
      round: doOver ? 0 : round,
      item: {
        columns: shown.columns,
        beads: shown.beads,
        value: shown.value,
        skills: shown.skills,
      },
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
    const slotIndex = readAbacusContentOf(part).items.findIndex((i) => i.itemId === redo.itemId)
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
    currentProblem: { terms: [], answer: attempt.item.value },
    slotId: attempt.itemId,
    phase,
    studentAnswer: attempt.userAnswer,
    isCorrect,
    startedAt,
    purpose: 'focus',
    item,
  }),

  outgoingBroadcastOf(_parts, outgoing, last, { doOver, startedAt }) {
    const at = outgoing.attempt
    const same =
      last && last.item.partIndex === at.partIndex && last.item.itemId === at.itemId
        ? last.item
        : null
    return {
      currentProblem: { terms: [], answer: at.item.value },
      slotId: at.itemId,
      phase: 'feedback',
      studentAnswer: at.userAnswer,
      isCorrect: outgoing.result === 'correct',
      startedAt,
      purpose: 'focus',
      item: same ?? { partIndex: at.partIndex, itemId: at.itemId, doOver, round: at.round },
    }
  },

  observedStateOf: readObservedStateOf,

  // The watcher's mirror: a column per digit of the number read
  mirrorColumnsOf: (state) => readColumnsOf(state.currentProblem.answer),

  ItemView: ReadAbacusItemView,
  ObserverView: ReadAbacusObserverView,
  TryCard: ReadAbacusTryCard,
  ItemCard: ReadAbacusItemCard,
  Interlude: ReadAbacusInterlude,
}
