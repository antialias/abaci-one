'use client'

/**
 * Counting by's browser half (counting by CB3, CB7, CB8, A39): the
 * optimistic check (display only; the server judges), the try items, the
 * views, and the wire it writes (the record body with its check-ins on the
 * way, the do-over write, the observer broadcast). The broadcast is the
 * shared `BroadcastState`: the stretch's start and terms as
 * `currentProblem.terms`, the expected value as its `answer`, and the live
 * phase in `presentationState`, which a watcher on the bundle before A39
 * reads too (`CountingLiveState`).
 */

import { RetryTransitionScreen } from '@/components/practice/session/RetryTransitionScreen'
import type { InterludeProps, SessionKind } from '@/components/practice/session/sessionKind'
import type { BroadcastState } from '@/components/practice/session/types'
import { startTryClock, type TryResult } from '@/components/practice/session/useTryLifecycle'
import type { SessionPart, SlotResult } from '@/db/schema/session-plans'
import type { BrowserKind } from '../browser-kind'
import type { RetryRoundItem } from '../cursor/retry-rounds'
import { expectedOf, landingOf, nextInRun, termsOf, valueAt } from './chain'
import { columnsOf, pipsOf, previousInRunOf, shiftedOf } from './browser/stretch'
import { COUNTING_KIND, type CountingItem, countingContentOf, runOf } from './content'
import { CountingItemCard } from './browser/ItemCard'
import { CountingItemView } from './browser/ItemView'
import { CountingObserverView, countingLiveOf } from './browser/ObserverView'
import { CountingTryCard } from './browser/TryCard'
import type {
  CountingAttempt,
  CountingLiveState,
  CountingOutgoing,
  CountingTryItem,
} from './browser/types'
import { onTheWayMarkWords, slipTagWords } from './browser/words'
import { isCleanStretch, isOvershoot } from './history'
import { type CountingPayload, countingPayloadOnTheWay } from './content'

/** No retry rounds: one first try per stretch (CB1) */
const MAX_ROUNDS = 0

/**
 * What the check reads: an attempt, with the value its check-in asks for
 * and the chain's rule's inputs (the view sets both)
 */
type Checked = Pick<CountingAttempt, 'expected' | 'judgeBy' | 'startAt'> & {
  item?: CountingItem
}

/** Right: the chain's one rule (`landingOf`, as the server's judge), else the value asked for */
const check = (at: Checked, answer: number) => {
  if (at.judgeBy && at.item) {
    return (
      landingOf(at.judgeBy.run, shiftedOf(at.item, at.startAt), at.judgeBy.next, answer) !== null
    )
  }
  return at.expected !== undefined && answer === at.expected
}

export const countingBrowserKind: BrowserKind<Checked, number> = {
  id: COUNTING_KIND,
  check,
}

const PHASES = new Set(['problem', 'feedback', 'tutorial'])

/** The stretch on screen as the watcher reads it: its operands, expected value and live phase */
function wireOf(
  parts: readonly SessionPart[],
  attempt: CountingAttempt
): { terms: number[]; answer: number; live: CountingLiveState } | null {
  const part = parts[attempt.partIndex]
  if (!part) return null
  const content = countingContentOf(part)
  const run = runOf(content, attempt.item)
  if (!run) return null
  // The stretch as she counts it: from where a right try past the last end left her
  const item = shiftedOf(attempt.item, attempt.startAt)
  const startValue = valueAt(run, item.from)
  const pips = pipsOf(content, attempt.item)
  const next = nextInRun(content.items, attempt.item)
  // The stretch before in its run, held on its wrong try until the tick (A39 D3)
  const before =
    attempt.stage === 'fix' && attempt.heldTyped !== undefined
      ? previousInRunOf(content, attempt.item)
      : undefined
  const previous = before ? shiftedOf(before, attempt.heldFrom) : undefined
  const previousRun = previous ? runOf(content, previous) : undefined
  const previousPips = previous ? pipsOf(content, previous) : undefined
  return {
    terms: [startValue, ...termsOf(run, item)],
    answer: expectedOf(run, attempt.item),
    live: {
      cue: attempt.item.cue,
      startValue,
      timed: attempt.onTheWay.length,
      ...(attempt.here !== undefined
        ? { lastTimed: { value: valueAt(run, attempt.here), on: true } }
        : {}),
      // A watcher before A39 knows `gate` (set the start: here the held
      // stretch's end, the next start) and `entry` (the box with its digits)
      ...(attempt.stage ? { stage: attempt.stage === 'fix' ? 'gate' : 'entry' } : {}),
      ...(attempt.picture !== undefined ? { picture: attempt.picture } : {}),
      columns: columnsOf(content, attempt.item),
      ...(pips ? { pips } : {}),
      ...(next ? {} : { ends: true }),
      ...(previous && previousRun && attempt.heldTyped !== undefined
        ? {
            held: {
              startValue: valueAt(previousRun, previous.from),
              terms: termsOf(previousRun, previous),
              typed: attempt.heldTyped,
              ...(previousPips ? { pips: previousPips } : {}),
            },
          }
        : {}),
    },
  }
}

/** The broadcast body as an observer received it; null when no stretch can be drawn from it. */
export function countingObservedStateOf(display: unknown): BroadcastState | null {
  if (!display || typeof display !== 'object') return null
  const d = display as Record<string, unknown>
  const problem = d.currentProblem as { terms?: unknown; answer?: unknown } | undefined
  const terms = Array.isArray(problem?.terms) ? problem.terms : []
  if (terms.length < 2 || !terms.every((t) => typeof t === 'number')) return null
  if (typeof problem?.answer !== 'number') return null
  const live = countingLiveOf(d.presentationState)
  if (!live) return null
  const item = d.item as BroadcastState['item'] | undefined
  return {
    currentProblem: { terms: terms as number[], answer: problem.answer },
    slotId: typeof d.slotId === 'string' ? d.slotId : '',
    phase: PHASES.has(d.phase as string) ? (d.phase as BroadcastState['phase']) : 'problem',
    studentAnswer: typeof d.studentAnswer === 'string' ? d.studentAnswer : '',
    isCorrect: typeof d.isCorrect === 'boolean' ? d.isCorrect : null,
    startedAt: typeof d.startedAt === 'number' ? d.startedAt : 0,
    purpose: 'focus',
    item: item ?? { partIndex: 0, itemId: '', doOver: false, round: 0 },
    presentationState: live,
  }
}

/**
 * A right try with a slip in it: one a hop or few past its end (A39 as
 * amended, "one hop too many"), or one whose stretch had a check-in off the
 * way (CB4, CB8; only a row stored before A39 can have one, C82's words).
 * The summary lists it greyed, not as a miss; null for a clean stretch or a
 * wrong one (a miss already)
 */
export function countingSlipOnTheWayOf(result: SlotResult): string | null {
  if (!result.isCorrect) return null
  // A right try a hop or few past its end (A39 as amended): greyed with its slip
  const slip = (result.payload as Partial<CountingPayload> | null | undefined)?.slip
  if (isOvershoot({ isCorrect: true, payload: result.payload }) && slip) return slipTagWords(slip)
  if (isCleanStretch({ isCorrect: true, payload: result.payload })) return null
  const onTheWay = countingPayloadOnTheWay(result.payload)
  return onTheWayMarkWords(onTheWay.length, onTheWay.filter((t) => !t.placement.on).length)
}

function CountingInterlude({ isVisible, round, itemCount, student, onComplete }: InterludeProps) {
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

export const countingSessionKind: SessionKind<
  CountingTryItem,
  CountingAttempt,
  CountingOutgoing,
  never,
  number,
  Checked
> = {
  id: COUNTING_KIND,
  check,
  roundsOf: () => MAX_ROUNDS,
  tryItems: {
    attemptOf: (item) => ({
      ...item,
      ...startTryClock(),
      userAnswer: '',
      onTheWay: [],
    }),
    outgoingOf: (attempt: CountingAttempt, result: TryResult) => ({
      key: `${attempt.partIndex}-${attempt.itemId}-${attempt.round}`,
      attempt,
      result,
    }),
    settleOutgoing: (outgoing, result) => ({ ...outgoing, result }),
  },

  tryItemOf({ partIndex, itemId, round, item }, { doOver }) {
    const shown = item as RetryRoundItem<CountingItem> | null
    if (
      !shown ||
      typeof shown.from !== 'number' ||
      typeof shown.count !== 'number' ||
      typeof shown.run !== 'number' ||
      typeof shown.cue !== 'object' ||
      shown.cue === null
    ) {
      return null
    }
    return {
      partIndex,
      itemId,
      itemIndex: shown.itemIndex,
      // A do-over is shown with no round (the record sends 0)
      round: doOver ? 0 : round,
      item: { itemId, run: shown.run, from: shown.from, count: shown.count, cue: shown.cue },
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
    const slotIndex = countingContentOf(part).items.findIndex((i) => i.itemId === redo.itemId)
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

  // No retry rounds: never an interlude
  roundSizeOf: () => 0,

  broadcastPhaseOf: () => null,

  broadcastOf: (parts, attempt, { phase, isCorrect, startedAt, item }) => {
    const wire = wireOf(parts as SessionPart[], attempt)
    return {
      currentProblem: { terms: wire?.terms ?? [], answer: wire?.answer ?? 0 },
      slotId: attempt.itemId,
      phase,
      studentAnswer: attempt.userAnswer,
      isCorrect,
      startedAt,
      purpose: 'focus',
      item,
      ...(wire ? { presentationState: wire.live } : {}),
    }
  },

  outgoingBroadcastOf(parts, outgoing, last, { doOver, startedAt }) {
    const at = outgoing.attempt
    const wire = wireOf(parts as SessionPart[], at)
    const same =
      last && last.item.partIndex === at.partIndex && last.item.itemId === at.itemId
        ? last.item
        : null
    return {
      currentProblem: { terms: wire?.terms ?? [], answer: wire?.answer ?? 0 },
      slotId: at.itemId,
      phase: 'feedback',
      studentAnswer: at.userAnswer,
      isCorrect: outgoing.result === 'correct',
      startedAt,
      purpose: 'focus',
      item: same ?? { partIndex: at.partIndex, itemId: at.itemId, doOver, round: at.round },
      ...(wire ? { presentationState: wire.live } : {}),
    }
  },

  observedStateOf: countingObservedStateOf,

  // The watcher's mirror: as many rods as the stretch's widest value
  mirrorColumnsOf: (state) => {
    const widest = Math.max(
      1,
      ...state.currentProblem.terms.slice(0, 1),
      state.currentProblem.answer
    )
    return String(Math.abs(Math.round(widest))).length
  },

  slipOnTheWayOf: countingSlipOnTheWayOf,

  ItemView: CountingItemView,
  ObserverView: CountingObserverView,
  TryCard: CountingTryCard,
  ItemCard: CountingItemCard,
  Interlude: CountingInterlude,
}
