/**
 * Client contract of the session-plan writes (plan of record §3.3, §7 Phase
 * 3c; practice-kinds A23.4, A23.6): a try is one attempt under the T1
 * deadline (`recordTryOnce`; the outbox owns every retry): a 409
 * not_practicing carries the plan, contention, a network error and the
 * deadline are retryable failures; a flow event keeps its resend-once, now
 * under T1 too; a flow event with a stale token refetches.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { outboxFor, resetOutboxStore } from '@/components/practice/session/outbox'
import type { SessionPlan } from '@/db/schema/session-plans'
import type { TrySubmission } from '@/lib/curriculum/record-try'
import { sessionPlanKeys } from '@/lib/queryKeys'
import {
  isQuietFlowEventFailure,
  NotPracticingClientError,
  recordTryOnce,
  StaleFlowVersionClientError,
  TryNotSavedError,
  useActiveSessionPlan,
  useCompletePartTransition,
  WRITE_DEADLINE_MS,
} from '../useSessionPlan'

let queryClient: QueryClient
let fetchMock: ReturnType<typeof vi.fn>

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
)

const plan = (overrides: Partial<SessionPlan> = {}) =>
  ({ id: 'plan-1', flowState: 'practicing', flowVersion: 2, ...overrides }) as SessionPlan

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

const submission = {
  tryId: '00000000-0000-4000-8000-000000000001',
  partIndex: 0,
  itemId: 'p0s0',
  mode: 'first_or_retry',
  round: 0,
  outcome: 'answered',
  answer: 3,
  payload: { kind: 'arithmetic' },
  timing: { responseTimeMs: 1000 },
  help: { hadHelp: false, incorrectAttempts: 0 },
} as TrySubmission

const recordOnce = (signal?: AbortSignal) =>
  recordTryOnce({ playerId: 'p1', planId: 'plan-1', submission, signal })

/** A fetch that never settles unless its signal aborts it */
const hangingFetch = (_url: string, init?: RequestInit) =>
  new Promise<Response>((_, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
  })

/** Requests sent to a URL path, in order, with their parsed bodies. */
const sent = (path: string) =>
  fetchMock.mock.calls
    .filter(([url]) => String(url).endsWith(path))
    .map(([, init]) => (init?.body ? JSON.parse(String(init.body)) : undefined))

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  fetchMock = vi.fn()
  global.fetch = fetchMock as unknown as typeof fetch
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
})

describe('recordTryOnce: one attempt, the outbox retries (A23.4)', () => {
  it('a 409 not_practicing carries the plan, in one request', async () => {
    const inTransition = plan({ flowState: 'part_transition', flowVersion: 3 })
    fetchMock.mockResolvedValueOnce(
      json(409, { code: 'not_practicing', error: 'not practicing', plan: inTransition })
    )

    const error = await recordOnce().catch((e: unknown) => e)

    expect(error).toBeInstanceOf(NotPracticingClientError)
    expect((error as NotPracticingClientError).plan).toEqual(inTransition)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('a 503 write_contention is a retryable contention failure, sent once', async () => {
    fetchMock.mockResolvedValueOnce(json(503, { code: 'write_contention', error: 'busy' }))

    const error = await recordOnce().catch((e: unknown) => e)

    expect(error).toBeInstanceOf(TryNotSavedError)
    expect((error as TryNotSavedError).contention).toBe(true)
    expect((error as TryNotSavedError).failure).toBe('contention')
    expect((error as TryNotSavedError).retryable).toBe(true)
    expect(sent('/sessions/plans/plan-1')).toHaveLength(1)
  })

  it('another 5xx is http_5xx; a network error is network', async () => {
    fetchMock
      .mockResolvedValueOnce(json(500, { error: 'boom' }))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))

    const first = await recordOnce().catch((e: unknown) => e)
    const second = await recordOnce().catch((e: unknown) => e)

    expect((first as TryNotSavedError).failure).toBe('http_5xx')
    expect((second as TryNotSavedError).failure).toBe('network')
    expect((second as TryNotSavedError).contention).toBe(false)
  })

  it('a 2xx whose body cannot be read is a retryable network failure, not a terminal one', async () => {
    // The connection drops after the headers: the resend is the same tryId, so it is safe
    fetchMock.mockResolvedValueOnce(
      new Response('{"plan": {"id": "pl', {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    )

    const error = await recordOnce().catch((e: unknown) => e)

    expect(error).toBeInstanceOf(TryNotSavedError)
    expect((error as TryNotSavedError).failure).toBe('network')
    expect((error as TryNotSavedError).retryable).toBe(true)
    expect(sent('/sessions/plans/plan-1')).toHaveLength(1)
  })

  it('a 2xx reply with a malformed `try` reads as no stored try (D9)', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { plan: plan(), try: { tryId: 7 } }))

    const reply = await recordOnce()

    expect(reply.try).toBeNull()
    expect(reply.plan).toEqual(plan())
  })

  it('T1: a hung request is aborted at the deadline and fails as timeout', async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementation(hangingFetch)

    const settled = recordOnce().catch((e: unknown) => e)
    await vi.advanceTimersByTimeAsync(WRITE_DEADLINE_MS - 1)
    let done = false
    void settled.then(() => {
      done = true
    })
    await Promise.resolve()
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    const error = await settled

    expect(error).toBeInstanceOf(TryNotSavedError)
    expect((error as TryNotSavedError).failure).toBe('timeout')
    // The attempt's own signal was aborted (the socket is let go)
    const init = fetchMock.mock.calls[0][1] as RequestInit
    expect(init.signal?.aborted).toBe(true)
  })

  it("T1: the outbox's signal (Send now) aborts the attempt in flight", async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementation(hangingFetch)
    const sendNow = new AbortController()

    const settled = recordOnce(sendNow.signal).catch((e: unknown) => e)
    await vi.advanceTimersByTimeAsync(1000)
    sendNow.abort()
    const error = await settled

    expect(error).toBeInstanceOf(TryNotSavedError)
    expect((error as TryNotSavedError).failure).toBe('network')
    // No deadline is left armed
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('the active plan waits for the outbox (A23.4)', () => {
  afterEach(() => {
    resetOutboxStore()
  })

  it('a refetch while a try is pending keeps the plan the replies wrote; after the drain it takes the fetch', async () => {
    const held = plan({ flowVersion: 7 })
    const fetched = plan({ flowVersion: 3 }) // a read from before the pending try
    fetchMock.mockImplementation(async () => json(200, { plan: fetched }))
    queryClient.setQueryData(sessionPlanKeys.active('p1'), held)
    const outbox = outboxFor('plan-1') // no page attached: the try stays pending
    void outbox.enqueue({ id: 't1', type: 'try', playerId: 'p1', planId: 'plan-1', body: {} })
    const { result } = renderHook(() => useActiveSessionPlan('p1'), { wrapper })

    await queryClient.refetchQueries({ queryKey: sessionPlanKeys.active('p1') })
    expect(fetchMock).toHaveBeenCalled()
    expect(queryClient.getQueryData(sessionPlanKeys.active('p1'))).toBe(held)
    expect(result.current.data).toBe(held)

    // Drained: the next read is taken as it is
    resetOutboxStore()
    await queryClient.refetchQueries({ queryKey: sessionPlanKeys.active('p1') })
    await waitFor(() => expect(result.current.data).toEqual(fetched))
  })

  it("per plan (A25 (23)): an old plan's undrained outbox does not hold the player's next session", async () => {
    const old = plan({ id: 'plan-1', flowVersion: 7 })
    const next = plan({ id: 'plan-2', flowVersion: 1 })
    fetchMock.mockImplementation(async () => json(200, { plan: next }))
    queryClient.setQueryData(sessionPlanKeys.active('p1'), old)
    void outboxFor('plan-1').enqueue({
      id: 't1',
      type: 'try',
      playerId: 'p1',
      planId: 'plan-1',
      body: {},
    })
    const { result } = renderHook(() => useActiveSessionPlan('p1'), { wrapper })

    await queryClient.refetchQueries({ queryKey: sessionPlanKeys.active('p1') })
    await waitFor(() => expect(result.current.data).toEqual(next))
  })
})

describe('sendTryWrite: a flow event keeps its resend-once, under T1 (A23.6)', () => {
  it('a hung first send times out at T1 and is resent once, immediately; the resend lands', async () => {
    vi.useFakeTimers()
    const next = plan({ flowState: 'practicing', flowVersion: 5 })
    fetchMock.mockImplementationOnce(hangingFetch).mockResolvedValueOnce(json(200, { plan: next }))
    const { result } = renderHook(() => useCompletePartTransition(), { wrapper })

    const landed = result.current.mutateAsync({
      playerId: 'p1',
      planId: 'plan-1',
      expectedFlowVersion: 4,
      shouldRunBreak: false,
    })
    await vi.advanceTimersByTimeAsync(WRITE_DEADLINE_MS)

    expect(await landed).toEqual(next)
    expect(sent('/flow-events')).toHaveLength(2)
  })

  it('hung twice: fails after two deadlines, no third send', async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementation((url: string, init?: RequestInit) =>
      String(url).endsWith('/flow-events')
        ? hangingFetch(url, init)
        : Promise.resolve(json(200, { plan: plan() }))
    )
    const { result } = renderHook(() => useCompletePartTransition(), { wrapper })

    const settled = result.current
      .mutateAsync({
        playerId: 'p1',
        planId: 'plan-1',
        expectedFlowVersion: 4,
        shouldRunBreak: false,
      })
      .catch((e: unknown) => e)
    await vi.advanceTimersByTimeAsync(2 * WRITE_DEADLINE_MS)
    const error = await settled

    expect(error).toBeInstanceOf(Error)
    expect(sent('/flow-events')).toHaveLength(2)
  })
})

describe('useCompletePartTransition (Phase 3c)', () => {
  it('a 409 STALE_FLOW_VERSION fetches the plan, which drives the screen, quietly', async () => {
    const fresh = plan({ flowState: 'part_transition', flowVersion: 5 })
    fetchMock.mockImplementation(async (url: string) =>
      String(url).endsWith('/flow-events')
        ? json(409, { code: 'STALE_FLOW_VERSION', error: 'stale' })
        : json(200, { plan: fresh })
    )
    // A mounted active-plan query, as PracticeClient has
    queryClient.setQueryData(sessionPlanKeys.active('p1'), plan({ flowVersion: 4 }))
    const { result } = renderHook(() => useCompletePartTransition(), { wrapper })

    const error = await result.current
      .mutateAsync({
        playerId: 'p1',
        planId: 'plan-1',
        expectedFlowVersion: 4,
        shouldRunBreak: false,
      })
      .catch((e: unknown) => e)

    expect(error).toBeInstanceOf(StaleFlowVersionClientError)
    expect(isQuietFlowEventFailure(error)).toBe(true)
    expect(queryClient.getQueryData(sessionPlanKeys.active('p1'))).toEqual(fresh)
    // Sent once: a 4xx is never resent
    expect(sent('/flow-events')).toHaveLength(1)
    // The client still sends shouldRunBreak for one release
    expect(sent('/flow-events')[0]).toMatchObject({
      event: { type: 'PART_TRANSITION_COMPLETED', shouldRunBreak: false },
      expectedFlowVersion: 4,
    })
  })

  it('a 503 on a flow event is resent once, immediately', async () => {
    const next = plan({ flowState: 'practicing', flowVersion: 5 })
    fetchMock
      .mockResolvedValueOnce(json(503, { code: 'write_contention', error: 'busy' }))
      .mockResolvedValueOnce(json(200, { plan: next }))
    const { result } = renderHook(() => useCompletePartTransition(), { wrapper })

    const landed = await result.current.mutateAsync({
      playerId: 'p1',
      planId: 'plan-1',
      expectedFlowVersion: 4,
      shouldRunBreak: false,
    })

    expect(landed).toEqual(next)
    expect(sent('/flow-events')).toHaveLength(2)
    expect(queryClient.getQueryData(sessionPlanKeys.active('p1'))).toEqual(next)
  })

  it('an adult ended the session during the countdown: the ended plan lands, quietly', async () => {
    // The kid's event meets a completed plan: 409 INVALID_FLOW_TRANSITION, not stale
    const ended = plan({
      flowState: 'completed',
      status: 'completed',
      flowVersion: 5,
    } as Partial<SessionPlan>)
    fetchMock.mockImplementation(async (url: string) =>
      String(url).endsWith('/flow-events')
        ? json(409, { code: 'INVALID_FLOW_TRANSITION', error: 'not allowed from completed' })
        : String(url).endsWith('/sessions/plans/plan-1')
          ? json(200, { plan: ended })
          : json(200, { plan: null })
    )
    queryClient.setQueryData(
      sessionPlanKeys.active('p1'),
      plan({ flowState: 'part_transition', flowVersion: 4 })
    )
    const { result } = renderHook(() => useCompletePartTransition(), { wrapper })

    const error = await result.current
      .mutateAsync({
        playerId: 'p1',
        planId: 'plan-1',
        expectedFlowVersion: 4,
        shouldRunBreak: false,
      })
      .catch((e: unknown) => e)

    expect(error).toBeInstanceOf(Error)
    expect(isQuietFlowEventFailure(error)).toBe(true)
    // The ended plan, by id (the active query would answer null), not the transition
    expect(queryClient.getQueryData(sessionPlanKeys.active('p1'))).toEqual(ended)
    expect(queryClient.getQueryData(sessionPlanKeys.detail('plan-1'))).toEqual(ended)
  })

  it('a failure that leaves the plan in the transition is not quiet (the kid taps again)', async () => {
    const still = plan({
      flowState: 'part_transition',
      flowVersion: 4,
      status: 'in_progress',
    } as Partial<SessionPlan>)
    fetchMock.mockImplementation(async (url: string) =>
      String(url).endsWith('/flow-events')
        ? json(400, { error: 'bad request' })
        : json(200, { plan: still })
    )
    const { result } = renderHook(() => useCompletePartTransition(), { wrapper })

    const error = await result.current
      .mutateAsync({
        playerId: 'p1',
        planId: 'plan-1',
        expectedFlowVersion: 4,
        shouldRunBreak: false,
      })
      .catch((e: unknown) => e)

    expect(isQuietFlowEventFailure(error)).toBe(false)
    expect(queryClient.getQueryData(sessionPlanKeys.active('p1'))).toEqual(still)
  })
})
