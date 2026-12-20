'use client'

// Abacus Studio — print-jobs roster + the two actions that RESOLVE a parked
// job (Gitea #9). All three go through abaci's ownership-gated proxy; the proxy
// relays THH byte-for-byte, so the roster read carries each job's `attention`
// reasons (see ./create/abacus/print-jobs projection) and the mutations post
// the exact bodies THH's start/cancel endpoints expect.
//
// Phase changes arrive on doorbell rings (usePrintJobRing invalidates the
// roster key), so these mutations only need to invalidate the same key on
// success. The service never rings for progress INSIDE a stage, so a job that
// is not over is also followed through its own single-job read
// (useFollowLiveJobs) while the panel shows it. No optimistic phase-guessing:
// the service is the source of truth.

import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  mergeJobIntoRoster,
  needsFollowing,
  stampRosterReceived,
} from '@/components/create/abacus/job-stages'
import { type JobRow, normalizeJobs } from '@/components/create/abacus/print-jobs'
import { PrintServiceError } from '@/components/create/abacus/print-submit-failure'
import { api } from '@/lib/queryClient'
import { abacusPrintKeys } from '@/lib/queryKeys'

/** Start (or acknowledge-and-start) a parked job. `acknowledge` must list every
 *  reason code the job is parked on — THH refuses `acknowledgement_required`
 *  otherwise; a bare `ready` job takes `[]`. */
export interface StartPrintJobVars {
  jobId: string
  acknowledge: string[]
}

/** Cancel a job. A `printing` job requires `stopPrint: true` (THH refuses
 *  `job_printing` otherwise); a parked job cancels cleanly with `false`. */
export interface CancelPrintJobVars {
  jobId: string
  stopPrint: boolean
}

/**
 * The jobs roster, normalized. Read-only companion to the ring: the same query
 * key `usePrintJobRing` invalidates, so a ring or a mutation both land here.
 */
export function useAbacusPrintJobs(options: { enabled: boolean; connectionId?: string }) {
  const { enabled, connectionId } = options
  const query = useQuery({
    queryKey: abacusPrintKeys.jobs(connectionId),
    queryFn: async (): Promise<unknown> => {
      const cq = connectionId ? `?connectionId=${encodeURIComponent(connectionId)}` : ''
      const res = await api(`abacus/print/jobs${cq}`)
      if (!res.ok) throw new Error(`jobs read failed: ${res.status}`)
      // Each row remembers when it arrived: a live stage's time is counted from
      // the service's clock at that moment (see ./create/abacus/job-stages).
      return stampRosterReceived((await res.json()) as unknown, Date.now())
    },
    enabled,
    staleTime: 5_000,
  })
  const jobRows: JobRow[] = normalizeJobs(query.data)
  return { ...query, jobRows }
}

/** How often a live job is asked about while the panel shows it. */
export const FOLLOW_INTERVAL_MS = 3_000

/** The jobs the panel follows: the ones it shows that are not over, or that
 *  are over but still settling. */
export function jobsToFollow(jobRows: readonly JobRow[], shown = 5): JobRow[] {
  return jobRows.slice(0, shown).filter(needsFollowing)
}

/**
 * Follow each live job through the single-job read (not the whole list) every
 * {@link FOLLOW_INTERVAL_MS}, and put each answer into the roster's cache so the
 * row moves without a list read. The service never rings for progress inside a
 * stage, so without this a row would sit on whatever the last ring left.
 *
 * Returns which followed jobs' latest ask went unanswered, so the row can say
 * how long ago it last heard rather than show stale stages as current.
 */
export function useFollowLiveJobs(options: {
  jobRows: readonly JobRow[]
  enabled: boolean
  connectionId?: string
}): { unanswered: ReadonlySet<string> } {
  const { jobRows, enabled, connectionId } = options
  const queryClient = useQueryClient()
  const ids = jobsToFollow(jobRows).map((job) => job.id)
  const results = useQueries({
    queries: ids.map((id) => ({
      queryKey: abacusPrintKeys.job(id),
      queryFn: async (): Promise<unknown> => {
        const res = await api(`abacus/print/jobs/${encodeURIComponent(id)}`)
        if (!res.ok) throw new Error(`job read failed: ${res.status}`)
        const body = (await res.json()) as unknown
        const arrivedAt = Date.now()
        queryClient.setQueryData(abacusPrintKeys.jobs(connectionId), (roster: unknown) =>
          roster === undefined ? undefined : mergeJobIntoRoster(roster, body, arrivedAt)
        )
        return body
      },
      enabled,
      refetchInterval: FOLLOW_INTERVAL_MS,
      retry: false,
      staleTime: 0,
    })),
  })
  const unanswered = new Set<string>()
  results.forEach((result, i) => {
    if (result.isError) unanswered.add(ids[i])
  })
  return { unanswered }
}

/** POST the start, throwing a {@link PrintServiceError} on refusal so the caller
 *  can render THH's honest, coded reason. Invalidates the roster on success. */
export function useStartPrintJob() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ jobId, acknowledge }: StartPrintJobVars): Promise<unknown> => {
      const res = await api(`abacus/print/jobs/${encodeURIComponent(jobId)}/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ acknowledge }),
      })
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) throw new PrintServiceError(res.status, body)
      return body
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: abacusPrintKeys.jobs() })
    },
  })
}

/** POST the cancel/stop, throwing a {@link PrintServiceError} on refusal.
 *  Invalidates the roster on success. */
export function useCancelPrintJob() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ jobId, stopPrint }: CancelPrintJobVars): Promise<unknown> => {
      const res = await api(`abacus/print/jobs/${encodeURIComponent(jobId)}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stopPrint }),
      })
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) throw new PrintServiceError(res.status, body)
      return body
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: abacusPrintKeys.jobs() })
    },
  })
}
