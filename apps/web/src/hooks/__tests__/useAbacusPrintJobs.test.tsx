/**
 * useAbacusPrintJobs (gh#9) — the roster read + the two resolve actions. Pins
 * the request shapes THH's start/cancel endpoints require (acknowledge list;
 * stopPrint flag) and the single invariant that keeps state fresh without a
 * poll: a successful action invalidates the same roster key the doorbell ring
 * uses, so both converge on one refetch. A refusal throws a PrintServiceError
 * (honest coded copy) and invalidates nothing.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PrintServiceError } from '@/components/create/abacus/print-submit-failure'
import { api } from '@/lib/queryClient'
import { abacusPrintKeys } from '@/lib/queryKeys'
import { normalizeJobs } from '@/components/create/abacus/print-jobs'
import {
  JobReadError,
  jobsToFollow,
  meansNotAnswering,
  shownJobs,
  useAbacusPrintJobs,
  useCancelPrintJob,
  useFollowLiveJobs,
  useStartPrintJob,
} from '../useAbacusPrintJobs'

vi.mock('@/lib/queryClient', () => ({ api: vi.fn() }))
const mockApi = vi.mocked(api)

function ok(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body } as unknown as Response
}
function fail(status: number, body: unknown): Response {
  return { ok: false, status, json: async () => body } as unknown as Response
}

let queryClient: QueryClient
let invalidateSpy: ReturnType<typeof vi.fn<[], Promise<void>>>

beforeEach(() => {
  mockApi.mockReset()
  queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  })
  invalidateSpy = vi.fn(async () => {})
  queryClient.invalidateQueries = invalidateSpy as QueryClient['invalidateQueries']
})

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
}

describe('useStartPrintJob', () => {
  it('posts the acknowledge list and invalidates the roster', async () => {
    mockApi.mockResolvedValue(ok({ jobId: 'j1' }))
    const { result } = renderHook(() => useStartPrintJob(), { wrapper })

    await result.current.mutateAsync({ jobId: 'j1', acknowledge: ['bed_not_clear', 'verdict:x'] })

    expect(mockApi).toHaveBeenCalledWith('abacus/print/jobs/j1/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ acknowledge: ['bed_not_clear', 'verdict:x'] }),
    })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: abacusPrintKeys.jobs() })
  })

  it('throws a PrintServiceError on refusal and invalidates nothing', async () => {
    mockApi.mockResolvedValue(fail(409, { detail: { code: 'acknowledgement_required' } }))
    const { result } = renderHook(() => useStartPrintJob(), { wrapper })

    await expect(
      result.current.mutateAsync({ jobId: 'j1', acknowledge: [] })
    ).rejects.toBeInstanceOf(PrintServiceError)
    expect(invalidateSpy).not.toHaveBeenCalled()
  })
})

describe('useCancelPrintJob', () => {
  it('posts the stopPrint flag and invalidates the roster', async () => {
    mockApi.mockResolvedValue(ok({}))
    const { result } = renderHook(() => useCancelPrintJob(), { wrapper })

    await result.current.mutateAsync({ jobId: 'j9', stopPrint: true })

    expect(mockApi).toHaveBeenCalledWith('abacus/print/jobs/j9/cancel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stopPrint: true }),
    })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: abacusPrintKeys.jobs() })
  })
})

describe('useAbacusPrintJobs', () => {
  it('reads the proxy roster and returns normalized rows', async () => {
    mockApi.mockResolvedValue(ok({ jobs: [{ jobId: 'j1', phase: 'ready', startPolicy: 'hold' }] }))
    const { result } = renderHook(() => useAbacusPrintJobs({ enabled: true }), { wrapper })

    await waitFor(() => expect(result.current.jobRows).toHaveLength(1))
    expect(mockApi).toHaveBeenCalledWith('abacus/print/jobs', {
      signal: expect.any(AbortSignal),
    })
    expect(result.current.jobRows[0]).toMatchObject({
      id: 'j1',
      phase: 'ready',
      startPolicy: 'hold',
      attention: [],
    })
  })

  it('does not fetch when disabled', () => {
    renderHook(() => useAbacusPrintJobs({ enabled: false }), { wrapper })
    expect(mockApi).not.toHaveBeenCalled()
  })
})

describe('useFollowLiveJobs', () => {
  const roster = {
    jobs: [
      { jobId: 'live', phase: 'preflight' },
      { jobId: 'done', phase: 'completed' },
      { jobId: 'settling', phase: 'canceled', settling: true },
    ],
  }

  it('follows the jobs that are not over, and the settling one', () => {
    expect(jobsToFollow(normalizeJobs(roster)).map((j) => j.id)).toEqual(['live', 'settling'])
  })

  it('reads each live job on its own and puts the answer into the roster cache', async () => {
    queryClient.setQueryData(abacusPrintKeys.jobs(), roster)
    mockApi.mockImplementation(async (path: string) =>
      path === 'abacus/print/jobs/live'
        ? ok({ jobId: 'live', phase: 'slicing' })
        : ok({ jobId: 'settling', phase: 'canceled', settling: false })
    )
    const jobRows = normalizeJobs(roster)
    renderHook(() => useFollowLiveJobs({ jobRows, enabled: true }), { wrapper })

    await waitFor(() => {
      const rows = normalizeJobs(queryClient.getQueryData(abacusPrintKeys.jobs()))
      expect(rows.map((r) => r.phase)).toEqual(['slicing', 'completed', 'canceled'])
      expect(rows[2].settling).toBe(false)
    })
    const paths = mockApi.mock.calls.map((c) => c[0])
    expect(paths).toContain('abacus/print/jobs/live')
    expect(paths).not.toContain('abacus/print/jobs/done')
    expect(paths).not.toContain('abacus/print/jobs')
    const row = normalizeJobs(queryClient.getQueryData(abacusPrintKeys.jobs()))[0]
    expect(typeof row.receivedAtMs).toBe('number')
  })

  it('reports a job whose latest ask went unanswered, keeping its last row', async () => {
    queryClient.setQueryData(abacusPrintKeys.jobs(), {
      jobs: [{ jobId: 'live', phase: 'preflight' }],
    })
    mockApi.mockResolvedValue(fail(502, { error: 'Print service unreachable' }))
    const jobRows = normalizeJobs({ jobs: [{ jobId: 'live', phase: 'preflight' }] })
    const { result } = renderHook(() => useFollowLiveJobs({ jobRows, enabled: true }), {
      wrapper,
    })
    await waitFor(() => expect(result.current.unanswered.has('live')).toBe(true))
    expect(normalizeJobs(queryClient.getQueryData(abacusPrintKeys.jobs()))[0].phase).toBe(
      'preflight'
    )
  })

  it('asks nothing while the panel is hidden', async () => {
    const jobRows = normalizeJobs(roster)
    renderHook(() => useFollowLiveJobs({ jobRows, enabled: false }), { wrapper })
    await new Promise((r) => setTimeout(r, 20))
    expect(mockApi).not.toHaveBeenCalled()
  })
})

describe('following: what counts as the service not answering', () => {
  it('network, timeout, 5xx and the proxy 502 count; 404 and 401/403 do not', () => {
    expect(meansNotAnswering(new JobReadError(0))).toBe(true)
    expect(meansNotAnswering(new JobReadError(502))).toBe(true)
    expect(meansNotAnswering(new JobReadError(503))).toBe(true)
    expect(meansNotAnswering(new JobReadError(404))).toBe(false)
    expect(meansNotAnswering(new JobReadError(401))).toBe(false)
    expect(meansNotAnswering(new JobReadError(403))).toBe(false)
  })

  it('a 401 from our own sign-in is not reported as the printer service', async () => {
    const rows = normalizeJobs({ jobs: [{ jobId: 'live', phase: 'preflight' }] })
    mockApi.mockResolvedValue(fail(401, { error: 'Unauthorized' }))
    const { result } = renderHook(() => useFollowLiveJobs({ jobRows: rows, enabled: true }), {
      wrapper,
    })
    await waitFor(() => expect(mockApi).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 20))
    expect(result.current.unanswered.has('live')).toBe(false)
    // and its row says nothing about the printer service, however old
    expect(result.current.quiet.has('live')).toBe(true)
  })

  it('a 404 job is gone: not followed again, and the roster is read again', async () => {
    const rows = normalizeJobs({ jobs: [{ jobId: 'live', phase: 'preflight' }] })
    mockApi.mockResolvedValue(fail(404, { detail: { code: 'not_found' } }))
    const { result } = renderHook(() => useFollowLiveJobs({ jobRows: rows, enabled: true }), {
      wrapper,
    })
    await waitFor(() =>
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: abacusPrintKeys.jobs(undefined) })
    )
    expect(result.current.unanswered.has('live')).toBe(false)
    await waitFor(() => expect(result.current.quiet.has('live')).toBe(true))
    const calls = mockApi.mock.calls.length
    await new Promise((r) => setTimeout(r, 50))
    expect(mockApi.mock.calls.length).toBe(calls)
  })

  it('passes the query abort signal to the follow read', async () => {
    const rows = normalizeJobs({ jobs: [{ jobId: 'live', phase: 'preflight' }] })
    mockApi.mockResolvedValue(ok({ jobId: 'live', phase: 'preflight' }))
    renderHook(() => useFollowLiveJobs({ jobRows: rows, enabled: true }), { wrapper })
    await waitFor(() => expect(mockApi).toHaveBeenCalled())
    expect((mockApi.mock.calls[0][1] as RequestInit).signal).toBeInstanceOf(AbortSignal)
  })
})

describe('a roster read landing over a newer follow answer', () => {
  it('keeps the newer row', async () => {
    queryClient.setQueryData(
      abacusPrintKeys.jobs(),
      { jobs: [{ jobId: 'a', phase: 'slicing', asOf: 20 }] },
      { updatedAt: 0 }
    )
    mockApi.mockResolvedValue(ok({ jobs: [{ jobId: 'a', phase: 'preflight', asOf: 10 }] }))
    const { result } = renderHook(() => useAbacusPrintJobs({ enabled: true }), { wrapper })
    await waitFor(() => expect(mockApi).toHaveBeenCalled())
    await waitFor(() => expect(result.current.isFetching).toBe(false))
    expect(result.current.jobRows[0].phase).toBe('slicing')
  })
})

describe('a job with a cancel in hand stays listed', () => {
  it('past the newest five, and is followed', () => {
    const rows = normalizeJobs({
      jobs: ['1', '2', '3', '4', '5', '6'].map((id) => ({ jobId: id, phase: 'preflight' })),
    })
    expect(shownJobs(rows).map((j) => j.id)).toEqual(['1', '2', '3', '4', '5'])
    expect(shownJobs(rows, new Set(['6'])).map((j) => j.id)).toEqual(['1', '2', '3', '4', '5', '6'])
    expect(jobsToFollow(rows, new Set(['6'])).map((j) => j.id)).toContain('6')
  })
})
