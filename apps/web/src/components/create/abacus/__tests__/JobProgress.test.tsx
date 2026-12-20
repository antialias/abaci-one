/**
 * JobProgress — the live part of a job row: the stage list, the "last heard"
 * line, and the cancel with its hold-and-Undo, its wait on the start, and its
 * stop. The service is mocked at the proxy (`api`); the clock is faked so the
 * hold and the ticking time are exact.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '@/lib/queryClient'
import { JobLive, JobStageList } from '../JobProgress'
import { normalizeJobs, type JobRow } from '../print-jobs'

vi.mock('@/lib/queryClient', () => ({ api: vi.fn() }))
const mockApi = vi.mocked(api)

function ok(): Response {
  return { ok: true, status: 200, json: async () => ({}) } as unknown as Response
}
function fail(status: number, code: string, message?: string): Response {
  return {
    ok: false,
    status,
    json: async () => ({ detail: { code, message } }),
  } as unknown as Response
}

const NOW = 1_800_000_000_000

function liveJob(over: Record<string, unknown> = {}): JobRow {
  return normalizeJobs([
    {
      jobId: 'job-1',
      name: 'Abacus',
      phase: 'preflight',
      asOf: 1100,
      __receivedAtMs: NOW,
      settling: false,
      control: { cancel: 'deferred', undoS: 8 },
      stages: [
        {
          key: 'bed_check',
          label: 'Checking the bed',
          state: 'active',
          startedAt: 1000,
          endedAt: null,
          waitingOn: 'the camera and the vision model',
          detail: 'photo 3 of 6',
          typicalS: null,
        },
        {
          key: 'slicing',
          label: 'Slicing',
          state: 'pending',
          startedAt: null,
          endedAt: null,
          waitingOn: 'the slicer',
          detail: null,
          typicalS: 18.2,
        },
      ],
      ...over,
    },
  ])[0]
}

let queryClient: QueryClient
function wrap(node: ReactNode) {
  return <QueryClientProvider client={queryClient}>{node}</QueryClientProvider>
}
function renderLive(job: JobRow, unanswered = false) {
  const props = {
    unanswered,
    onStart: vi.fn(),
    startPending: false,
    startFailure: null,
  }
  const utils = render(wrap(<JobLive job={job} {...props} />))
  return {
    ...utils,
    update: (next: JobRow, nextUnanswered = unanswered) =>
      utils.rerender(wrap(<JobLive job={next} {...props} unanswered={nextUnanswered} />)),
  }
}

async function flush() {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  mockApi.mockReset()
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})
afterEach(() => {
  vi.useRealTimers()
})

describe('JobStageList', () => {
  it('renders every stage by label, the active one with its time, line and wait', () => {
    const job = liveJob()
    render(
      <JobStageList stages={job.stages ?? []} asOf={1100} receivedAtMs={NOW} nowMs={NOW + 3_000} />
    )
    expect(screen.getByText('Checking the bed')).toBeInTheDocument()
    expect(screen.getByText('Slicing')).toBeInTheDocument()
    expect(screen.getByText('· 1 min 43 s')).toBeInTheDocument()
    expect(screen.getByText('photo 3 of 6')).toBeInTheDocument()
    expect(screen.getByText('waiting on the camera and the vision model')).toBeInTheDocument()
    // typicalS null: no "usually" line on the bed check
    expect(screen.queryByText(/usually/)).not.toBeInTheDocument()
  })
})

describe('JobLive', () => {
  it('ticks the running stage each second from the service clock', () => {
    renderLive(liveJob())
    expect(screen.getByText('· 1 min 40 s')).toBeInTheDocument()
    act(() => {
      vi.advanceTimersByTime(2_000)
    })
    expect(screen.getByText('· 1 min 42 s')).toBeInTheDocument()
  })

  it('keeps the last stages and says how long ago it last heard', () => {
    renderLive(liveJob(), true)
    act(() => {
      vi.advanceTimersByTime(40_000)
    })
    expect(screen.getByText('Checking the bed')).toBeInTheDocument()
    expect(
      screen.getByText('Printer service not answering. Last heard 40 s ago.')
    ).toBeInTheDocument()
  })

  it('deferred: one click holds the cancel behind Undo; Undo sends nothing', async () => {
    renderLive(liveJob())
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByText('Cancelling in 8 s.')).toBeInTheDocument()
    act(() => {
      vi.advanceTimersByTime(3_000)
    })
    expect(screen.getByText('Cancelling in 5 s.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    act(() => {
      vi.advanceTimersByTime(10_000)
    })
    await flush()
    expect(mockApi).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
  })

  it('deferred: the cancel goes when the hold runs out', async () => {
    mockApi.mockResolvedValue(ok())
    renderLive(liveJob())
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    act(() => {
      vi.advanceTimersByTime(8_000)
    })
    await flush()
    expect(mockApi).toHaveBeenCalledTimes(1)
    expect(mockApi).toHaveBeenCalledWith('abacus/print/jobs/job-1/cancel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stopPrint: false }),
    })
  })

  it('immediate: the cancel goes at once', async () => {
    mockApi.mockResolvedValue(ok())
    renderLive(liveJob({ phase: 'sending', control: { cancel: 'immediate', undoS: 8 } }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await flush()
    expect(mockApi).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
  })

  it('start_sent: keeps the intent, then stops the print once it reads printing', async () => {
    mockApi.mockResolvedValueOnce(fail(409, 'start_sent'))
    const { update } = renderLive(
      liveJob({ phase: 'starting', control: { cancel: 'immediate', undoS: 8 } })
    )
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await flush()
    expect(
      screen.getByText('Cancelling: waiting for the printer to answer the start.')
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Don’t cancel' })).toBeInTheDocument()

    mockApi.mockResolvedValueOnce(ok())
    update(liveJob({ phase: 'printing', control: { cancel: 'stop', undoS: 8 } }))
    await flush()
    expect(mockApi).toHaveBeenCalledTimes(2)
    expect(mockApi.mock.calls[1][1]).toMatchObject({ body: JSON.stringify({ stopPrint: true }) })
  })

  it('job_printing: sends the cancel again as a stop', async () => {
    mockApi.mockResolvedValueOnce(fail(409, 'job_printing')).mockResolvedValueOnce(ok())
    renderLive(liveJob({ phase: 'starting', control: { cancel: 'immediate', undoS: 8 } }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await flush()
    await flush()
    expect(mockApi).toHaveBeenCalledTimes(2)
    expect(mockApi.mock.calls[1][1]).toMatchObject({ body: JSON.stringify({ stopPrint: true }) })
  })

  it('Stop print on a running job is two taps, then says plainly if it did not reach', async () => {
    mockApi.mockResolvedValueOnce(fail(502, 'stop_not_sent', 'the printer did not take it'))
    renderLive(liveJob({ phase: 'printing', control: { cancel: 'stop', undoS: 8 } }))
    fireEvent.click(screen.getByRole('button', { name: 'Stop print' }))
    expect(mockApi).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Stop the print?' }))
    await flush()
    expect(mockApi.mock.calls[0][1]).toMatchObject({ body: JSON.stringify({ stopPrint: true }) })
    expect(
      screen.getByText('The stop did not reach the printer. Stop the print at the printer.')
    ).toBeInTheDocument()
    expect(screen.getByText('the printer did not take it')).toBeInTheDocument()
  })

  it('a settling cancelled job says the printer is free in about a minute', () => {
    renderLive(
      liveJob({
        phase: 'canceled',
        settling: true,
        control: { cancel: null, undoS: 8 },
        stages: [
          {
            key: 'bed_check',
            label: 'Checking the bed',
            state: 'canceled',
            startedAt: 1000,
            endedAt: 1060,
            detail: 'cancelled: the bed is coming back down, then the printer is free',
          },
        ],
      })
    )
    expect(
      screen.getByText('cancelled: the bed is coming back down, then the printer is free')
    ).toBeInTheDocument()
    expect(screen.getByText(/free in about a minute/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument()
  })

  it('a job from before the stages contract shows no stage list and no new Cancel', () => {
    const [old] = normalizeJobs([{ jobId: 'old', name: 'Old', phase: 'slicing' }])
    renderLive(old)
    expect(document.querySelector('[data-element="print-job-stages"]')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument()
  })

  it("a paused job's Cancel goes through the same hold and Undo", () => {
    renderLive(
      liveJob({
        phase: 'needs_attention',
        attention: { reasons: [{ code: 'bed_not_clear', detail: 'Something is on the plate.' }] },
      })
    )
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByText('Cancelling in 8 s.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument()
  })
})
