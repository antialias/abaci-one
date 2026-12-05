'use client'

/**
 * The finish time the bar shows (A45): worked out when a try lands, when the
 * part changes, when a new problem starts and on a resume (the inputs below),
 * never by a clock; anchored to when the problem on screen started; the shown
 * time moves only for a change of a minute or more.
 */

import { useEffect, useMemo, useState } from 'react'
import type { SessionPlan } from '@/db/schema/session-plans'
import type { SessionReport } from '@/lib/curriculum/session-report'
import { breaksAheadMsOf, finishTimeOf, nextShownFinish, partsLeftOf } from './finishTime'
import { lightTriesOf } from './lightOf'

export function useFinishTime({
  plan,
  report,
  problemStart,
}: {
  plan: Pick<
    SessionPlan,
    'parts' | 'results' | 'currentPartIndex' | 'avgTimePerProblemSeconds' | 'gameBreakSettings'
  >
  report: SessionReport | null | undefined
  /** The problem on screen's clock (null between problems) */
  problemStart: { startTime: number; accumulatedPauseMs: number } | null
}): number | null {
  const { parts, results, currentPartIndex, avgTimePerProblemSeconds } = plan
  const anchorMs = problemStart ? problemStart.startTime + problemStart.accumulatedPauseMs : null
  const breaksAheadMs = breaksAheadMsOf(plan, currentPartIndex)
  const estimate = useMemo(() => {
    if (anchorMs === null || !report?.position) return null
    return finishTimeOf({
      anchorMs,
      partsLeft: partsLeftOf(parts, report, currentPartIndex),
      tries: lightTriesOf(parts, results),
      planSecondsPerProblem: avgTimePerProblemSeconds,
      breaksAheadMs,
    })
  }, [anchorMs, report, parts, results, currentPartIndex, avgTimePerProblemSeconds, breaksAheadMs])

  const [shown, setShown] = useState<number | null>(null)
  useEffect(() => {
    if (estimate !== null) setShown((prev) => nextShownFinish(prev, estimate))
  }, [estimate])
  return shown
}
