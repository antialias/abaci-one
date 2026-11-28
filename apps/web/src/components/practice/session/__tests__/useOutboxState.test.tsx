/**
 * @vitest-environment jsdom
 *
 * A page's hold on the outbox (A23.4, A23.1): what each dropped try comes to
 * (G5 the top line and a `stale_screen` row, G6 a refused do-over's note, G7,
 * G8's modal and no row, G13 at the summary), the glitch row's footer when
 * its POST is refused (one request, the third state), and drain-on-mount: a
 * page mounting over a restored outbox sends what it holds, in order.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetOutboxStore, STORAGE_PREFIX } from '../outbox'
import { type ShownNote, type UseSessionOutboxOptions, useSessionOutbox } from '../useOutboxState'

const h = vi.hoisted(() => ({
  recordTry: vi.fn(),
  recordGlitch: vi.fn(),
  planById: vi.fn(),
  resync: vi.fn(),
}))

vi.mock('@/hooks/useSessionPlan', async (importActual) => {
  const actual = await importActual<typeof import('@/hooks/useSessionPlan')>()
  return {
    ...actual,
    recordTryOnce: (args: unknown) => h.recordTry(args),
    recordGlitchOnce: (args: unknown) => h.recordGlitch(args),
    fetchPlanById: (...args: unknown[]) => h.planById(...args),
    resyncPlanById: (...args: unknown[]) => h.resync(...args),
    applyServerPlan: () => {},
  }
})

const { SlotMismatchClientError, TryRejectedError } = await import('@/hooks/useSessionPlan')

const record = (n: number, extra: Record<string, unknown> = {}) => ({
  tryId: `try-${n}`,
  partIndex: 0,
  slotIndex: n,
  slotId: `p0s${n}`,
  epochNumber: 0,
  problem: { terms: [n, 1], answer: n + 1, skillsRequired: [] },
  studentAnswer: n + 1,
  isCorrect: true,
  responseTimeMs: 1000,
  skillsExercised: [],
  usedOnScreenAbacus: false,
  hadHelp: false,
  incorrectAttempts: 0,
  ...extra,
})

function mount(overrides: Partial<UseSessionOutboxOptions> = {}) {
  const notes: ShownNote[] = []
  const options: UseSessionOutboxOptions = {
    playerId: 'kid-1',
    planId: 'plan-1',
    drainedBy: 'practice',
    screenFlowState: () => 'practicing',
    onNote: (n) => notes.push(n),
    onNoteSaveState: vi.fn(),
    onNotAuthorized: vi.fn(),
    onResynced: vi.fn(),
    ...overrides,
  }
  const client = new QueryClient()
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  const hook = renderHook(() => useSessionOutbox(options), { wrapper })
  return { ...hook, notes, options }
}

const glitchBodies = () =>
  h.recordGlitch.mock.calls.map(
    ([args]) => (args as { body: { kind: string; detail: Record<string, unknown> } }).body
  )

beforeEach(() => {
  sessionStorage.clear()
  h.recordTry.mockReset()
  h.recordGlitch.mockReset().mockResolvedValue({ stored: true })
  h.planById.mockReset().mockResolvedValue({ status: 'in_progress' })
  h.resync.mockReset().mockResolvedValue(null)
})
afterEach(() => {
  resetOutboxStore()
})

describe('a dropped try comes to its glitch (A23.1)', () => {
  it('G5: 409 not_current → the top line, a stale_screen row with expectedItemId, the next try sent, one resync', async () => {
    h.recordTry
      .mockRejectedValueOnce(new SlotMismatchClientError('stale', 'not_current', 'p0s4'))
      .mockResolvedValueOnce({ plan: { id: 'plan-1' }, try: null })
    const m = mount()
    let first: unknown
    let second: unknown
    await act(async () => {
      const a = m.result.current.sendTry(record(1))
      const b = m.result.current.sendTry(record(2))
      first = await a
      second = await b
    })
    expect(first).toBeNull()
    expect(second).toEqual({ plan: { id: 'plan-1' }, try: null })
    await waitFor(() => expect(glitchBodies()).toHaveLength(1))
    expect(m.notes).toEqual([
      expect.objectContaining({ copy: 'N3', placement: 'top', saveState: 'saving' }),
    ])
    expect(glitchBodies()[0]).toMatchObject({
      ref: m.notes[0].ref,
      kind: 'stale_screen',
      detail: { tryId: 'try-1', reason: 'not_current', expectedItemId: 'p0s4' },
    })
    await waitFor(() =>
      expect(m.options.onNoteSaveState).toHaveBeenCalledWith(m.notes[0].ref, 'saved')
    )
    await waitFor(() => expect(m.options.onResynced).toHaveBeenCalledTimes(1))
    expect(h.resync).toHaveBeenCalledTimes(1)
  })

  it('G6: a refused do-over → N4 under the problem and a do_over_refused row', async () => {
    h.recordTry.mockRejectedValueOnce(new SlotMismatchClientError('no', 'divulged'))
    const m = mount()
    let reply: unknown
    await act(async () => {
      reply = await m.result.current.sendDoOver({
        playerId: 'kid-1',
        planId: 'plan-1',
        result: record(1) as never,
        redoContext: {
          itemId: 'p0s1',
          originalPartIndex: 0,
          originalSlotIndex: 1,
          originalWasCorrect: false,
        },
      })
    })
    expect(reply).toBeNull()
    await waitFor(() => expect(glitchBodies()).toHaveLength(1))
    expect(m.notes[0]).toMatchObject({ copy: 'N4', placement: 'under' })
    expect(glitchBodies()[0]).toMatchObject({
      kind: 'do_over_refused',
      detail: { reason: 'divulged' },
    })
  })

  it('G7: any other refusal → N5 and a save_rejected row with its status and code', async () => {
    h.recordTry.mockRejectedValueOnce(new TryRejectedError('bad', 400, 'MALFORMED_TRY'))
    const m = mount()
    await act(async () => {
      await m.result.current.sendTry(record(1))
    })
    await waitFor(() => expect(glitchBodies()).toHaveLength(1))
    expect(m.notes[0]).toMatchObject({ copy: 'N5', placement: 'under' })
    expect(glitchBodies()[0]).toMatchObject({
      kind: 'save_rejected',
      detail: { status: 400, code: 'MALFORMED_TRY' },
    })
  })

  it("G8: a 403 → the page's modal, no note and no row", async () => {
    h.recordTry.mockRejectedValueOnce(new TryRejectedError('no', 403, undefined))
    const m = mount()
    await act(async () => {
      await m.result.current.sendTry(record(1))
    })
    await waitFor(() => expect(m.options.onNotAuthorized).toHaveBeenCalledTimes(1))
    expect(m.notes).toEqual([])
    expect(h.recordGlitch).not.toHaveBeenCalled()
  })

  it('G13 at the summary: an ended plan → a try_lost_at_end row, no note', async () => {
    h.recordTry.mockRejectedValueOnce(new TryRejectedError('ended', 409, 'INVALID_FLOW_TRANSITION'))
    h.planById.mockResolvedValue({ status: 'completed' })
    const m = mount({ drainedBy: 'summary' })
    await act(async () => {
      await m.result.current.sendTry(record(1))
    })
    await waitFor(() => expect(glitchBodies()).toHaveLength(1))
    expect(m.notes).toEqual([])
    expect(glitchBodies()[0]).toMatchObject({
      kind: 'try_lost_at_end',
      detail: { tryId: 'try-1', planStatus: 'completed', drainedBy: 'summary' },
    })
  })

  it("a glitch POST refused (404, a pre-R1 server): one request, the footer's third state", async () => {
    h.recordTry.mockRejectedValueOnce(new TryRejectedError('bad', 400, 'MALFORMED_TRY'))
    h.recordGlitch.mockReset().mockRejectedValue(new TryRejectedError('not found', 404, undefined))
    const m = mount()
    await act(async () => {
      await m.result.current.sendTry(record(1))
    })
    await waitFor(() =>
      expect(m.options.onNoteSaveState).toHaveBeenCalledWith(m.notes[0].ref, 'failed')
    )
    expect(h.recordGlitch).toHaveBeenCalledTimes(1)
  })
})

describe('drain-on-mount', () => {
  it('a page mounting over a restored outbox sends what it holds, in order, and empties the mirror', async () => {
    const key = `${STORAGE_PREFIX}plan-1`
    const entryOf = (n: number) => ({
      id: `try-${n}`,
      type: 'try',
      playerId: 'kid-1',
      planId: 'plan-1',
      body: { tryId: `try-${n}` },
      try: {
        tryId: `try-${n}`,
        partIndex: 0,
        itemId: `p0s${n}`,
        round: 0,
        mode: 'first_or_retry',
        skipped: false,
        answer: n,
      },
      enqueuedAt: Date.now() - 1000,
      attempts: 1,
    })
    sessionStorage.setItem(
      key,
      JSON.stringify({ savedAt: Date.now(), entries: [entryOf(1), entryOf(2)] })
    )
    h.recordTry.mockImplementation(({ submission }: { submission: { tryId: string } }) =>
      Promise.resolve({ plan: { id: 'plan-1' }, try: { tryId: submission.tryId, isCorrect: true } })
    )

    const m = mount()
    // At once, before any reply: the restored tries are pending (the screen projects past them)
    expect(m.result.current.snapshot.pendingTries).toBe(2)
    await waitFor(() => expect(m.result.current.snapshot.pendingTries).toBe(0))
    expect(
      h.recordTry.mock.calls.map(([a]) => (a as { submission: { tryId: string } }).submission.tryId)
    ).toEqual(['try-1', 'try-2'])
    expect(sessionStorage.getItem(key)).toBeNull()
  })
})
