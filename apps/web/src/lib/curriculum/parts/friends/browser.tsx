'use client'

/**
 * Friends of 5 and 10's browser half (A34.1): the optimistic check (display
 * only; the server judges), the try items, the views, and the wire it
 * writes (the record body, the do-over write, the observer broadcast). The
 * broadcast is the shared `BroadcastState`: the number shown rides as
 * `currentProblem.terms[0]`, the target as its `answer`.
 */

import { RetryTransitionScreen } from '@/components/practice/session/RetryTransitionScreen'
import type { InterludeProps, SessionKind } from '@/components/practice/session/sessionKind'
import type { BroadcastState } from '@/components/practice/session/types'
import { startTryClock, type TryResult } from '@/components/practice/session/useTryLifecycle'
import { partStateOf } from '@/db/schema/session-plan-normalize'
import type { BrowserKind } from '../browser-kind'
import type { RetryRoundItem, RetryRoundsState } from '../cursor/retry-rounds'
import { FriendsItemCard } from './browser/ItemCard'
import { FriendsItemView } from './browser/ItemView'
import { FriendsObserverView, observedFactOf } from './browser/ObserverView'
import { FriendsTryCard } from './browser/TryCard'
import type { FriendsAttempt, FriendsOutgoing, FriendsTryItem } from './browser/types'
import {
  FRIENDS_KIND,
  type FriendsFact,
  type FriendsItem,
  friendsAnswerOf,
  friendsContentOf,
} from './content'

/** Rounds a wrong try can be retried in (the server's cursor: two) */
const MAX_ROUNDS = 2

/** What the check reads: an attempt's item */
type Checked = { item?: FriendsFact }

const check = (at: Checked, answer: number) =>
  at.item !== undefined && answer === friendsAnswerOf(at.item)

export const friendsBrowserKind: BrowserKind<Checked, number> = {
  id: FRIENDS_KIND,
  check,
}

const PHASES = new Set(['problem', 'feedback', 'tutorial'])

/** The broadcast body as an observer received it; null when no sentence can be drawn from it. */
export function friendsObservedStateOf(display: unknown): BroadcastState | null {
  if (!display || typeof display !== 'object') return null
  const d = display as Record<string, unknown>
  const problem = d.currentProblem as { terms?: unknown; answer?: unknown } | undefined
  const terms = Array.isArray(problem?.terms) ? problem.terms : []
  const fact = observedFactOf({
    currentProblem: {
      terms: typeof terms[0] === 'number' ? [terms[0]] : [],
      answer: typeof problem?.answer === 'number' ? problem.answer : Number.NaN,
    },
  })
  if (!fact) return null
  const item = d.item as BroadcastState['item'] | undefined
  return {
    currentProblem: { terms: [fact.shown], answer: fact.target },
    slotId: typeof d.slotId === 'string' ? d.slotId : '',
    phase: PHASES.has(d.phase as string) ? (d.phase as BroadcastState['phase']) : 'problem',
    studentAnswer: typeof d.studentAnswer === 'string' ? d.studentAnswer : '',
    isCorrect: typeof d.isCorrect === 'boolean' ? d.isCorrect : null,
    startedAt: typeof d.startedAt === 'number' ? d.startedAt : 0,
    purpose: 'focus',
    item: item ?? { partIndex: 0, itemId: '', doOver: false, round: 0 },
  }
}

function FriendsInterlude({ isVisible, round, itemCount, student, onComplete }: InterludeProps) {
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

export const friendsSessionKind: SessionKind<
  FriendsTryItem,
  FriendsAttempt,
  FriendsOutgoing,
  never,
  number,
  Checked
> = {
  id: FRIENDS_KIND,
  check,
  roundsOf: () => MAX_ROUNDS,
  tryItems: {
    attemptOf: (item) => ({ ...item, ...startTryClock(), userAnswer: '' }),
    outgoingOf: (attempt: FriendsAttempt, result: TryResult) => ({
      key: `${attempt.partIndex}-${attempt.itemId}-${attempt.round}`,
      attempt,
      result,
    }),
    settleOutgoing: (outgoing, result) => ({ ...outgoing, result }),
  },

  tryItemOf({ partIndex, itemId, round, item }, { doOver }) {
    const shown = item as RetryRoundItem<FriendsItem> | null
    if (!shown || typeof shown.shown !== 'number' || typeof shown.target !== 'number') return null
    return {
      partIndex,
      itemId,
      itemIndex: shown.itemIndex,
      // A do-over is shown with no round (the record sends 0)
      round: doOver ? 0 : round,
      item: { target: shown.target, shown: shown.shown },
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
    const slotIndex = friendsContentOf(part).items.findIndex((i) => i.itemId === redo.itemId)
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
    currentProblem: { terms: [attempt.item.shown], answer: attempt.item.target },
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
      currentProblem: { terms: [at.item.shown], answer: at.item.target },
      slotId: at.itemId,
      phase: 'feedback',
      studentAnswer: at.userAnswer,
      isCorrect: outgoing.result === 'correct',
      startedAt,
      purpose: 'focus',
      item: same ?? { partIndex: at.partIndex, itemId: at.itemId, doOver, round: at.round },
    }
  },

  observedStateOf: friendsObservedStateOf,

  // The watcher's mirror: a column for 5, two for 10
  mirrorColumnsOf: (state) => (state.currentProblem.answer >= 10 ? 2 : 1),

  ItemView: FriendsItemView,
  ObserverView: FriendsObserverView,
  TryCard: FriendsTryCard,
  ItemCard: FriendsItemCard,
  Interlude: FriendsInterlude,
}
