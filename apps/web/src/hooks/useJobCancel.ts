'use client'

// One job's cancel, from the click to the job reading over: the pure decisions
// live in ../components/create/abacus/job-cancel; this hook runs the timers and
// the requests, and feeds every fresh read of the job back in.
//
// The cancels themselves live in a store above the rows, keyed by job id
// (`JobCancelStoreProvider`, given by the print panel), so a row that is
// remounted (the list moving in the page) keeps its hold, its wait on the
// start, and the knowledge that its request already went out.

import { useQueryClient } from '@tanstack/react-query'
import {
  createContext,
  createElement,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import {
  type CancelEvent,
  type CancelIntent,
  type CancelJobView,
  type CancelOutcome,
  cancelInHand,
  cancelReducer,
  IDLE,
  STOP_WINDOW_MS,
} from '@/components/create/abacus/job-cancel'
import { cancelModeOf, isOverPhase } from '@/components/create/abacus/job-stages'
import { isParked, type JobRow } from '@/components/create/abacus/print-jobs'
import { describeSubmitFailure } from '@/components/create/abacus/print-submit-failure'
import { api } from '@/lib/queryClient'
import { abacusPrintKeys } from '@/lib/queryKeys'

/** The slice of a job row the cancel decides on. */
export function cancelViewOf(job: JobRow): CancelJobView {
  return {
    mode: cancelModeOf(job),
    printing: job.phase === 'printing',
    over: isOverPhase(job.phase),
    waiting: isParked(job.phase),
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

/** Every job's cancel, above the rows. */
export interface JobCancelStore {
  get(jobId: string): CancelIntent
  dispatch(jobId: string, event: CancelEvent): void
  subscribe(listener: () => void): () => void
  /** True the first time it is asked about a `sending` state, false after: one
   *  request per send, however often a row mounts. */
  claimSend(intent: CancelIntent): boolean
  /** The ids of jobs with a cancel in hand, as one stable string (sorted, joined
   *  by newlines) for `useSyncExternalStore`. */
  inHandKey(): string
  /** The latest read of the job the store was given, if any. */
  latestView(jobId: string): CancelJobView | undefined
  /** A roster read listed only these jobs: forget the cancels of any other, so
   *  a cancel for a job that is gone cannot keep the list showing for ever. */
  keepOnly(listed: ReadonlySet<string>): void
}

export function createJobCancelStore(): JobCancelStore {
  let intents = new Map<string, CancelIntent>()
  let inHand = ''
  const listeners = new Set<() => void>()
  const sent = new WeakSet<object>()
  const views = new Map<string, CancelJobView>()
  const changed = (next: Map<string, CancelIntent>) => {
    intents = next
    inHand = [...intents]
      .filter(([, intent]) => cancelInHand(intent))
      .map(([id]) => id)
      .sort()
      .join('\n')
    for (const listener of listeners) listener()
  }
  return {
    get: (jobId) => intents.get(jobId) ?? IDLE,
    dispatch(jobId, event) {
      if (event.type === 'job') views.set(jobId, event.job)
      const prev = intents.get(jobId) ?? IDLE
      const next = cancelReducer(prev, event)
      if (next === prev) return
      const map = new Map(intents)
      if (next.kind === 'idle') map.delete(jobId)
      else map.set(jobId, next)
      changed(map)
    },
    latestView: (jobId) => views.get(jobId),
    keepOnly(listed) {
      const map = new Map([...intents].filter(([id]) => listed.has(id)))
      for (const id of views.keys()) if (!listed.has(id)) views.delete(id)
      if (map.size !== intents.size) changed(map)
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    claimSend(intent) {
      if (sent.has(intent)) return false
      sent.add(intent)
      return true
    },
    inHandKey: () => inHand,
  }
}

const JobCancelStoreContext = createContext<JobCancelStore | null>(null)

/** Hold the cancels of every row below it. */
export function JobCancelStoreProvider({
  store,
  children,
}: {
  store: JobCancelStore
  children: ReactNode
}) {
  return createElement(JobCancelStoreContext.Provider, { value: store }, children)
}

/** The ids of the jobs with a cancel in hand (held, waiting, going). */
export function useJobsWithCancelInHand(store: JobCancelStore): ReadonlySet<string> {
  const key = useSyncExternalStore(store.subscribe, store.inHandKey, store.inHandKey)
  return new Set(key === '' ? [] : key.split('\n'))
}

export interface JobCancel {
  intent: CancelIntent
  /** Cancel (or, on a printing job, stop) by what the job reads now. */
  cancel: () => void
  /** Undo a held cancel, or withdraw one waiting for the start. */
  undo: () => void
  /** Put a shown notice away. */
  dismiss: () => void
}

export function useJobCancel(job: JobRow): JobCancel {
  const queryClient = useQueryClient()
  // A row outside a provider (a story, a test) keeps its own.
  const [ownStore] = useState(createJobCancelStore)
  const store = useContext(JobCancelStoreContext) ?? ownStore
  const jobId = job.id
  const intent = useSyncExternalStore(
    store.subscribe,
    () => store.get(jobId),
    () => store.get(jobId)
  )
  const view = cancelViewOf(job)
  const viewRef = useRef(view)
  viewRef.current = view
  const dispatch = useCallback((event: CancelEvent) => store.dispatch(jobId, event), [store, jobId])

  // Every fresh read of the job goes in: it is what releases a cancel waiting
  // on the start, and what tells a held cancel the job has moved.
  const viewKey = `${view.mode}|${view.printing}|${view.over}|${view.waiting}`
  useEffect(() => {
    dispatch({ type: 'job', job: viewRef.current, nowMs: Date.now() })
  }, [viewKey, dispatch])

  // The hold runs out, or the window for stopping a print on this click does.
  useEffect(() => {
    const dueMs =
      intent.kind === 'holding'
        ? intent.deadlineMs
        : intent.kind === 'awaiting-start'
          ? intent.pressedAtMs + STOP_WINDOW_MS + 1
          : null
    if (dueMs === null) return
    const timer = setTimeout(
      () => dispatch({ type: 'deadline', job: viewRef.current, nowMs: Date.now() }),
      Math.max(0, dueMs - Date.now())
    )
    return () => clearTimeout(timer)
  }, [intent, dispatch])

  // One request per `sending` state, claimed in the store so a remounted row
  // (or React's development double-run) never sends it twice. The answer is
  // matched to it by identity and judged against what the job reads as it
  // arrives, so an answer after the state moved on changes nothing.
  useEffect(() => {
    if (intent.kind !== 'sending' || !store.claimSend(intent)) return
    void postCancel(jobId, intent.stopPrint).then((outcome) => {
      store.dispatch(jobId, {
        type: 'answered',
        request: intent,
        outcome,
        // The freshest read anyone gave the store, not only this row's last.
        job: store.latestView(jobId) ?? viewRef.current,
        nowMs: Date.now(),
      })
      queryClient.invalidateQueries({ queryKey: abacusPrintKeys.jobs() })
      queryClient.invalidateQueries({ queryKey: abacusPrintKeys.job(jobId) })
    })
  }, [intent, jobId, queryClient, store])

  const cancel = useCallback(
    () => dispatch({ type: 'cancel', job: viewRef.current, nowMs: Date.now() }),
    [dispatch]
  )
  const undo = useCallback(() => dispatch({ type: 'undo' }), [dispatch])
  const dismiss = useCallback(() => dispatch({ type: 'dismiss' }), [dispatch])
  return { intent, cancel, undo, dismiss }
}
