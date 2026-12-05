'use client'

/**
 * The finish time the bar shows (A45): worked out when a try lands, when the
 * part changes, when a new problem starts and on a resume (the inputs below),
 * never by a clock; anchored to when the problem on screen started; the shown
 * time moves only once the estimate is a minute or more away from it. Not
 * worked out while a break runs (the break is in it at its longest).
 */

import { useEffect, useMemo, useState } from 'react'
import { TRANSITION_COUNTDOWN_MS } from '@/components/practice/PartTransitionScreen'
import { partStateOf } from '@/db/schema/session-plan-normalize'
import type { SessionPlan } from '@/db/schema/session-plans'
import { retriesOwedOf } from '@/lib/curriculum/parts/cursor/retry-rounds'
import type { SessionReport } from '@/lib/curriculum/session-report'
import {
  breaksAheadMsOf,
  finishTimeOf,
  nextShownFinish,
  partsLeftOf,
} from './finishTime'
import { lightTriesOf } from './lightOf'

export function useFinishTime({
  plan,
  report,
  problemStart,
}: {
  plan: Pick<
    SessionPlan,
    | 'parts'
    | 'results'
    | 'currentPartIndex'
    | 'avgTimePerProblemSeconds'
    | 'gameBreakSettings'
    | 'partStates'
  >
  report: SessionReport | null | undefined
  /** The problem on screen's clock (null between problems) */
  problemStart: { startTime: number; accumulatedPauseMs: number } | null
}): number | null {
  const { parts, results, currentPartIndex, avgTimePerProblemSeconds } = plan
  const anchorMs = problemStart ? problemStart.startTime + problemStart.accumulatedPauseMs : null
  const breaksAheadMs = breaksAheadMsOf(plan, currentPartIndex)
  const estimate = useMemo(() => {
    // In a part only: a break (or the end) keeps the time shown
    if (anchorMs === null || report?.position?.segment.kind !== 'part') return null
    return finishTimeOf({
      anchorMs,
      partsLeft: partsLeftOf(parts, report, currentPartIndex, (i) =>
        retriesOwedOf(partStateOf(plan, i))
      ),
      tries: lightTriesOf(parts, results),
      planSecondsPerProblem: avgTimePerProblemSeconds,
      breaksAheadMs,
      partChangeMs: TRANSITION_COUNTDOWN_MS,
    })
    // `plan` is read through its fields here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchorMs, report, parts, results, currentPartIndex, avgTimePerProblemSeconds, breaksAheadMs, plan.partStates])

  const [shown, setShown] = useState<number | null>(null)
  useEffect(() => {
    if (estimate !== null) setShown((prev) => nextShownFinish(prev, estimate))
  }, [estimate])
  return shown
}
