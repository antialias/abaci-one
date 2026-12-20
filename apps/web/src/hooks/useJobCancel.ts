'use client'

// One job's cancel, from the click to the job reading over: the pure decisions
// live in ../components/create/abacus/job-cancel; this hook runs the hold timer
// and the requests, and feeds every fresh read of the job back in.

import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useReducer, useRef } from 'react'
import {
  type CancelIntent,
  type CancelJobView,
  type CancelOutcome,
  cancelReducer,
  IDLE,
} from '@/components/create/abacus/job-cancel'
import { cancelModeOf, isOverPhase } from '@/components/create/abacus/job-stages'
import type { JobRow } from '@/components/create/abacus/print-jobs'
import { describeSubmitFailure } from '@/components/create/abacus/print-submit-failure'
import { api } from '@/lib/queryClient'
import { abacusPrintKeys } from '@/lib/queryKeys'

/** The slice of a job row the cancel decides on. */
export function cancelViewOf(job: JobRow): CancelJobView {
  return {
    mode: cancelModeOf(job),
    printing: job.phase === 'printing',
    over: isOverPhase(job.phase),
    undoS: job.control?.undoS ?? 8,
  }
}

/** POST the cancel through the ownership-gated proxy and say how it went. Never
 *  throws: an unreachable proxy is an answer too. */
export async function postCancel(jobId: string, stopPrint: boolean): Promise<CancelOutcome> {
  try {
    const res = await api(`abacus/print/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stopPrint }),
    })
    if (res.ok) return { ok: true }
    const body: unknown = await res.json().catch(() => null)
    const failure = describeSubmitFailure(res.status, body)
    const detail = (body as { detail?: { message?: unknown } } | null)?.detail
    return {
      ok: false,
      status: res.status,
      code: failure.code,
      message: typeof detail?.message === 'string' ? detail.message : null,
      failure,
    }
  } catch {
    const failure = describeSubmitFailure(0, null)
    return { ok: false, status: 0, code: failure.code, message: null, failure }
  }
}

export interface JobCancel {
  intent: CancelIntent
  /** Cancel (or, on a printing job, stop) by what the job reads now. */
  cancel: () => void
  /** Undo a held cancel, or withdraw one waiting for the start. */
  undo: () => void
  /** Put a shown refusal away. */
  dismiss: () => void
}

export function useJobCancel(job: JobRow): JobCancel {
  const queryClient = useQueryClient()
  const [intent, dispatch] = useReducer(cancelReducer, IDLE)
  const view = cancelViewOf(job)
  const viewRef = useRef(view)
  viewRef.current = view

  // Every fresh read of the job goes in: it is what releases a cancel waiting
  // on the start, and what tells a held cancel the start has come close.
  const viewKey = `${view.mode}|${view.printing}|${view.over}`
  useEffect(() => {
    dispatch({ type: 'job', job: viewRef.current })
  }, [viewKey])

  // The hold: send when it runs out.
  useEffect(() => {
    if (intent.kind !== 'holding') return
    const timer = setTimeout(
      () => dispatch({ type: 'deadline', job: viewRef.current, nowMs: Date.now() }),
      Math.max(0, intent.deadlineMs - Date.now())
    )
    return () => clearTimeout(timer)
  }, [intent])

  // One request per `sending` state; the answer is matched to it by identity,
  // so an answer that arrives after the state moved on changes nothing. The ref
  // keeps a re-run effect (React's development double-run) from sending twice.
  const jobId = job.id
  const sentRef = useRef<CancelIntent | null>(null)
  useEffect(() => {
    if (intent.kind !== 'sending' || sentRef.current === intent) return
    sentRef.current = intent
    void postCancel(jobId, intent.stopPrint).then((outcome) => {
      dispatch({ type: 'answered', request: intent, outcome })
      queryClient.invalidateQueries({ queryKey: abacusPrintKeys.jobs() })
      queryClient.invalidateQueries({ queryKey: abacusPrintKeys.job(jobId) })
    })
  }, [intent, jobId, queryClient])

  const cancel = useCallback(
    () => dispatch({ type: 'cancel', job: viewRef.current, nowMs: Date.now() }),
    []
  )
  const undo = useCallback(() => dispatch({ type: 'undo' }), [])
  const dismiss = useCallback(() => dispatch({ type: 'dismiss' }), [])
  return { intent, cancel, undo, dismiss }
}
