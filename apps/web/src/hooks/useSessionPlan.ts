'use client'

import {
  type QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { planHasPendingTries } from '@/components/practice/session/outbox'
import type { PracticePlan } from '@/db/schema/player-session-preferences'
import type {
  GameBreakSettings,
  SessionPlan,
  SkippedPart,
  SlotResult,
  SlotResultSubmission,
} from '@/db/schema/session-plans'
import type { GameResultsReport } from '@/lib/arcade/game-sdk/types'
import type { ProblemGenerationMode } from '@/lib/curriculum/config'
import type { TrySubmission } from '@/lib/curriculum/record-try'
import type { SessionFlowEvent } from '@/lib/curriculum/session-flow'
import type { SessionMode } from '@/lib/curriculum/session-mode'
import { envelopeOfScreenTry } from '@/lib/curriculum/try-wire'
import { api } from '@/lib/queryClient'
import { kidReportKeys, sessionPlanKeys, sessionPreferencesKeys } from '@/lib/queryKeys'
import { useBackgroundTask } from './useBackgroundTask'

// Re-export query keys for consumers
export { sessionPlanKeys } from '@/lib/queryKeys'

// ============================================================================
// API Functions
// ============================================================================

async function fetchActiveSessionPlan(playerId: string): Promise<SessionPlan | null> {
  const res = await api(`curriculum/${playerId}/sessions/plans`)
  if (!res.ok) throw new Error('Failed to fetch active session plan')
  const data = await res.json()
  return data.plan ?? null
}

/**
 * Error thrown when trying to generate a plan but one already exists.
 * Contains the existing plan so callers can recover.
 */
export class ActiveSessionExistsClientError extends Error {
  constructor(public readonly existingPlan: SessionPlan) {
    super('Active session already exists')
    this.name = 'ActiveSessionExistsClientError'
  }
}

/**
 * Error thrown when trying to generate a plan but no skills are enabled.
 */
export class NoSkillsEnabledClientError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'NoSkillsEnabledClientError'
  }
}

/**
 * Error thrown when every requested part was gated out by readiness (400 NO_ELIGIBLE_PARTS).
 * Carries the planner's per-part reasons so a UI can explain rather than echo the message.
 */
export class NoEligiblePartsClientError extends Error {
  constructor(
    message: string,
    public readonly skippedParts: SkippedPart[]
  ) {
    super(message)
    this.name = 'NoEligiblePartsClientError'
  }
}

/**
 * Error thrown when a recorded answer was for a different problem than the one
 * the server expects next (409 SLOT_MISMATCH): the client's plan is stale.
 * `reason` and `expectedSlotId` are the 409's (K2): the glitch row names them.
 */
export class SlotMismatchClientError extends Error {
  readonly status = 409
  readonly code = 'SLOT_MISMATCH'
  constructor(
    message: string,
    public readonly reason?: string,
    public readonly expectedSlotId: string | null = null
  ) {
    super(message)
    this.name = 'SlotMismatchClientError'
  }
}

/**
 * A try was sent while the session's next step is a part transition or a break
 * (409 `not_practicing`, Phase 3c). Nothing was recorded. `plan` is the
 * server's plan from the reply. Terminal for the outbox (A23.1 G5).
 */
export class NotPracticingClientError extends Error {
  readonly status = 409
  readonly code = 'not_practicing'
  constructor(public readonly plan: SessionPlan) {
    super(`Session is in ${plan.flowState}, not practicing`)
    this.name = 'NotPracticingClientError'
  }
}

/**
 * A try for a part whose kind the server does not know (409 `unknown_kind`,
 * practice-kinds K2, R14): a newer image's part read by an older one, during a
 * rollout. Nothing was recorded. Retryable (A23.1 G3): it clears when a new
 * pod answers.
 */
export class UnknownKindClientError extends Error {
  readonly status = 409
  readonly code = 'unknown_kind'
  readonly retryable = true
  readonly failure = 'unknown_kind' as const
  constructor(message: string) {
    super(message)
    this.name = 'UnknownKindClientError'
  }
}

/**
 * Any other refusal of a try write (a 4xx the outbox does not retry: 400
 * `MALFORMED_TRY`/`MALFORMED_DO_OVER`, 403, 404, 409 `INVALID_FLOW_TRANSITION`,
 * …). Terminal: the outbox drops the entry and the catalogue classes it
 * (`session/glitches.ts`).
 */
export class TryRejectedError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string | undefined
  ) {
    super(message)
    this.name = 'TryRejectedError'
  }
}

/**
 * A flow event carried a stale `expectedFlowVersion` (409 `STALE_FLOW_VERSION`):
 * the server moved on. The mutation has refetched the active plan; the fresh
 * plan drives the screen. Nothing for the kid to read.
 */
export class StaleFlowVersionClientError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'StaleFlowVersionClientError'
  }
}

/** Why a write attempt failed in a way worth a resend (the `save_delayed` row's `lastFailure`) */
export type WriteFailure = 'timeout' | 'network' | 'http_5xx' | 'contention'

/**
 * A write that got no answer the server stands behind: a network error, the
 * 15 s deadline (T1), or a 5xx (`contention` when it was 503
 * `write_contention`). Retryable: the outbox resends it on its backoff (a
 * try's `tryId`, and a flow event's version token, make a resend safe). The
 * cause goes to the console, never to the kid.
 */
export class TryNotSavedError extends Error {
  readonly retryable = true
  constructor(
    public readonly cause: unknown,
    public readonly failure: WriteFailure
  ) {
    super(cause instanceof Error ? cause.message : String(cause))
    this.name = 'TryNotSavedError'
  }

  /** The last failure was 503 `write_contention` (other writers kept winning the row) */
  get contention(): boolean {
    return this.failure === 'contention'
  }
}

/** T1: a write attempt with no reply this long is a dead connection (A23.4) */
export const WRITE_DEADLINE_MS = 15_000

/**
 * Send one write attempt under the T1 deadline: a hung socket rejects as
 * `timeout` instead of waiting forever. `signal` (the outbox's Send now)
 * aborts it too. Resolves to the response for anything below 500; a network
 * error, the deadline or a 5xx throws a retryable `TryNotSavedError`.
 */
export async function sendWriteOnce(
  send: (signal: AbortSignal) => Promise<Response>,
  signal?: AbortSignal
): Promise<Response> {
  const { res } = await sendAndReadOnce(send, signal, async () => undefined)
  return res
}

/**
 * {@link sendWriteOnce}, and a 2xx's body read inside the same attempt, under
 * the same deadline: a body that never arrives, or arrives cut, is a failed
 * attempt like a dropped connection (`network`, or `timeout` at T1), so the
 * outbox resends it, and the resend is safe (a duplicate `tryId` is answered
 * from the stored row). A body read is not a refusal. A response that is not
 * a 2xx comes back unread, for its error.
 */
export async function sendAndReadOnce<T>(
  send: (signal: AbortSignal) => Promise<Response>,
  signal: AbortSignal | undefined,
  read: (res: Response) => Promise<T>
): Promise<{ res: Response; data: T | undefined }> {
  const controller = new AbortController()
  let timedOut = false
  const deadline = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, WRITE_DEADLINE_MS)
  const onAbort = () => controller.abort()
  signal?.addEventListener('abort', onAbort)
  try {
    const res = await new Promise<Response>((resolve, reject) => {
      // A fetch that ignores its signal still yields to the deadline
      controller.signal.addEventListener('abort', () =>
        reject(new DOMException('Aborted', 'AbortError'))
      )
      send(controller.signal).then(resolve, reject)
    })
    if (res.status < 500) {
      if (!res.ok) return { res, data: undefined }
      const data = await new Promise<T>((resolve, reject) => {
        controller.signal.addEventListener('abort', () =>
          reject(new DOMException('Aborted', 'AbortError'))
        )
        read(res).then(resolve, reject)
      })
      return { res, data }
    }
    const body = await res.json().catch(() => ({}))
    throw new TryNotSavedError(
      new Error(body.error || `HTTP ${res.status}`),
      res.status === 503 && body.code === 'write_contention' ? 'contention' : 'http_5xx'
    )
  } catch (error) {
    if (error instanceof TryNotSavedError) throw error
    throw new TryNotSavedError(error, timedOut ? 'timeout' : 'network')
  } finally {
    clearTimeout(deadline)
    signal?.removeEventListener('abort', onAbort)
  }
}

/**
 * Send a write; on a retryable failure (network error, the T1 deadline or a
 * 5xx), send the same request once more, immediately (no timer). A second
 * failure throws it. 4xx answers are returned as they are. Flow events use it
 * (A23.6: they do not go through the outbox, G9); a try goes through the
 * outbox, one attempt at a time (`recordTryOnce`).
 *
 * Safe for a flow event because its body carries `expectedFlowVersion`: if the
 * first send committed, the resend is stale and is either the no-op of an
 * event that changes nothing from the fresh state or a 409
 * `STALE_FLOW_VERSION`, which refetches.
 */
async function sendTryWrite(send: (signal: AbortSignal) => Promise<Response>): Promise<Response> {
  let lastFailure: TryNotSavedError | null = null
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await sendWriteOnce(send)
    } catch (error) {
      if (!(error instanceof TryNotSavedError)) throw error
      lastFailure = error
    }
    console.warn(`[sessionPlan] write failed (attempt ${attempt + 1} of 2):`, lastFailure.cause)
  }
  throw lastFailure
}

/** Throw the client error a failed try write maps to (4xx after one attempt). */
async function throwTryWriteError(res: Response, fallback: string): Promise<never> {
  const error = await res.json().catch(() => ({}))
  if (res.status === 409 && error.code === 'SLOT_MISMATCH') {
    throw new SlotMismatchClientError(
      error.error || 'Answer was for a different problem',
      typeof error.reason === 'string' ? error.reason : undefined,
      typeof error.expectedSlotId === 'string' ? error.expectedSlotId : null
    )
  }
  if (res.status === 409 && error.code === 'not_practicing' && error.plan) {
    throw new NotPracticingClientError(error.plan as SessionPlan)
  }
  if (res.status === 409 && error.code === 'unknown_kind') {
    throw new UnknownKindClientError(
      error.error || 'Answer was for a part this server cannot record'
    )
  }
  throw new TryRejectedError(
    error.error || fallback,
    res.status,
    typeof error.code === 'string' ? error.code : undefined
  )
}

/**
 * Error thrown when the weekly session limit is reached (free tier).
 */
export class SessionLimitReachedError extends Error {
  constructor(
    public readonly limit: number,
    public readonly count: number
  ) {
    super(`Weekly session limit reached (${count}/${limit})`)
    this.name = 'SessionLimitReachedError'
  }
}

/**
 * Which session parts to include
 */
interface EnabledParts {
  abacus: boolean
  visualization: boolean
  linear: boolean
}

/** Parameters for generating a session plan */
interface GenerateSessionPlanParams {
  playerId: string
  durationMinutes: number
  abacusTermCount?: { min: number; max: number }
  enabledParts?: EnabledParts
  partTimeWeights?: { abacus: number; visualization: number; linear: number }
  /** The plan on the start screen (practice-kinds A28.11); the route checks it */
  plan?: PracticePlan
  purposeTimeWeights?: { focus: number; reinforce: number; review: number; challenge: number }
  shufflePurposes?: boolean
  problemGenerationMode?: ProblemGenerationMode
  confidenceThreshold?: number
  sessionMode?: SessionMode
  gameBreakSettings?: GameBreakSettings
  comfortAdjustment?: number
}

/**
 * Create a background task for session plan generation.
 * Returns the task ID — subscribe via useBackgroundTask for progress.
 */
async function createSessionPlanTask(params: GenerateSessionPlanParams): Promise<string> {
  const res = await api(`curriculum/${params.playerId}/sessions/plans`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      durationMinutes: params.durationMinutes,
      abacusTermCount: params.abacusTermCount,
      enabledParts: params.enabledParts,
      partTimeWeights: params.partTimeWeights,
      plan: params.plan,
      purposeTimeWeights: params.purposeTimeWeights,
      shufflePurposes: params.shufflePurposes,
      problemGenerationMode: params.problemGenerationMode,
      confidenceThreshold: params.confidenceThreshold,
      sessionMode: params.sessionMode,
      gameBreakSettings: params.gameBreakSettings,
      comfortAdjustment: params.comfortAdjustment,
    }),
  })
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}))

    // Handle 409 conflict - active session exists
    if (
      res.status === 409 &&
      errorData.code === 'ACTIVE_SESSION_EXISTS' &&
      errorData.existingPlan
    ) {
      throw new ActiveSessionExistsClientError(errorData.existingPlan)
    }

    // Handle 400 - no skills enabled
    if (res.status === 400 && errorData.code === 'NO_SKILLS_ENABLED') {
      throw new NoSkillsEnabledClientError(errorData.error)
    }

    // Handle 400 - every requested part gated out by readiness
    if (res.status === 400 && errorData.code === 'NO_ELIGIBLE_PARTS') {
      throw new NoEligiblePartsClientError(
        errorData.error,
        errorData.satOut ?? errorData.skippedParts ?? []
      )
    }
    // Handle 403 - session limit reached (free tier)
    if (res.status === 403 && errorData.code === 'SESSION_LIMIT_REACHED') {
      throw new SessionLimitReachedError(errorData.limit, errorData.count)
    }

    throw new Error(errorData.error || 'Failed to generate session plan')
  }
  const data = await res.json()
  return data.taskId
}

async function updateSessionPlan({
  playerId,
  planId,
  action,
  reason,
  breakFinishReason,
}: {
  playerId: string
  planId: string
  action:
    | 'approve'
    | 'start'
    | 'end_early'
    | 'abandon'
    | 'part_transition_complete'
    | 'break_finished'
    | 'break_results_acked'
  reason?: string
  breakFinishReason?: 'timeout' | 'gameFinished' | 'skipped'
}): Promise<SessionPlan> {
  const res = await api(`curriculum/${playerId}/sessions/plans/${planId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, reason, breakFinishReason }),
  })
  if (!res.ok) await throwTryWriteError(res, `Failed to ${action} session plan`)
  const data = await res.json()
  return data.plan
}

async function applySessionFlowEvent({
  playerId,
  planId,
  event,
  expectedFlowVersion,
}: {
  playerId: string
  planId: string
  event: SessionFlowEvent
  expectedFlowVersion?: number
}): Promise<SessionPlan> {
  // Resent once on a network error or 5xx; the version token makes that safe
  const res = await sendTryWrite((signal) =>
    api(`curriculum/${playerId}/sessions/plans/${planId}/flow-events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event, expectedFlowVersion }),
      signal,
    })
  )
  if (!res.ok) {
    const error = await res.json().catch(() => ({}))
    if (res.status === 409 && error.code === 'STALE_FLOW_VERSION') {
      throw new StaleFlowVersionClientError(error.error || `Stale flow event: ${event.type}`)
    }
    throw new Error(error.error || `Failed to apply flow event: ${event.type}`)
  }
  const data = await res.json()
  return data.plan
}

/**
 * Context for recording a redo result
 */
export interface RedoContext {
  /**
   * The item being redone (Phase 5b). A server from Phase 5a on matches the
   * do-over by it (the indices beside it must agree); the indices stay for
   * servers before it during the rollout.
   */
  itemId?: string
  /** Part index of the problem being redone */
  originalPartIndex: number
  /** Slot index of the problem being redone */
  originalSlotIndex: number
  /** Whether the original answer was correct. Read only by servers from before Phase 1. */
  originalWasCorrect: boolean
}

/**
 * The reply to a recorded try (A11, A23.5): the plan after it, and the try as
 * the server stored it, with the verdict the screen settles on. `try` is null
 * only from a server before K5a-3c R1.
 */
export interface RecordReply {
  plan: SessionPlan
  try: { tryId: string; isCorrect: boolean; outcome: string } | null
}

/**
 * Record a try in the envelope (`record_try`, practice-kinds §1.3, K4): every
 * try the client sends, a first try, a retry and a do-over. One attempt under
 * the T1 deadline; the outbox retries (A23.4). Resolves to the reply, the plan
 * and the verdict the server stored (A11, A23.5); a refusal throws the wire's
 * error (`throwTryWriteError`).
 */
export async function recordTryOnce({
  playerId,
  planId,
  submission,
  signal,
}: {
  playerId: string
  planId: string
  submission: TrySubmission
  signal?: AbortSignal
}): Promise<RecordReply> {
  const { res, data } = await sendAndReadOnce(
    (attemptSignal) =>
      api(`curriculum/${playerId}/sessions/plans/${planId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'record_try', result: submission }),
        signal: attemptSignal,
      }),
    signal,
    (r) => r.json() as Promise<{ plan?: SessionPlan; try?: unknown }>
  )
  if (!res.ok) await throwTryWriteError(res, 'Failed to record try')
  return { plan: data?.plan as SessionPlan, try: storedTryOf(data?.try) }
}

/** The reply's stored try, if it has the R1 shape; null from a server before R1 (D9) */
function storedTryOf(value: unknown): RecordReply['try'] {
  if (!value || typeof value !== 'object') return null
  const t = value as Record<string, unknown>
  return typeof t.tryId === 'string' && typeof t.isCorrect === 'boolean'
    ? { tryId: t.tryId, isCorrect: t.isCorrect, outcome: String(t.outcome ?? '') }
    : null
}

/**
 * Write one glitch row (A23.3), one attempt under T1. A 4xx is terminal (a
 * 404 is an R2 bundle on a pre-R1 server: the entry drops, the footer says
 * so); a network error, the deadline or a 5xx is retryable.
 */
export async function recordGlitchOnce({
  playerId,
  planId,
  body,
  signal,
}: {
  playerId: string
  planId: string
  body: unknown
  signal?: AbortSignal
}): Promise<{ id: string; ref: string; stored: boolean }> {
  const { res, data } = await sendAndReadOnce(
    (attemptSignal) =>
      api(`curriculum/${playerId}/sessions/plans/${planId}/glitches`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: attemptSignal,
      }),
    signal,
    (r) => r.json() as Promise<{ id: string; ref: string; stored: boolean }>
  )
  if (!res.ok) {
    const error = await res.json().catch(() => ({}))
    throw new TryRejectedError(
      error.error || 'Failed to record glitch',
      res.status,
      typeof error.code === 'string' ? error.code : undefined
    )
  }
  return data as { id: string; ref: string; stored: boolean }
}

/** The envelope of a first or retry try, as the screen built it (K4). */
export function firstOrRetrySubmission(
  result: SlotResultSubmission & { partIndex: number; tryId: string }
): TrySubmission {
  return envelopeOfScreenTry(result, { mode: 'first_or_retry', partIndex: result.partIndex })
}

/** The envelope of a do-over: its item and part from the redo context (Phase 5b, K4). */
export function doOverSubmission({
  result,
  redoContext,
}: {
  result: Omit<SlotResult, 'timestamp' | 'partNumber'> & { tryId: string }
  redoContext: RedoContext
}): TrySubmission {
  return envelopeOfScreenTry(result, {
    mode: 'do_over',
    partIndex: redoContext.originalPartIndex,
    itemId: redoContext.itemId,
  })
}

// ============================================================================
// Hooks
// ============================================================================

/**
 * Hook: Fetch active session plan for a player
 *
 * @param playerId - The player ID to fetch the session for
 * @param initialData - Optional initial data from server-side props (avoids loading state on direct page load)
 */
export function useActiveSessionPlan(playerId: string | null, initialData?: SessionPlan | null) {
  const queryClient = useQueryClient()
  return useQuery({
    queryKey: sessionPlanKeys.active(playerId ?? ''),
    queryFn: async () => {
      const key = sessionPlanKeys.active(playerId!)
      const fetched = await fetchActiveSessionPlan(playerId!)
      // A23.4: while a try of the cached plan is pending, a read of that plan
      // cannot show it yet; keep the plan the replies wrote, and let the drain
      // resync. Per plan (A25 (23)): another plan's read is taken as it is
      const cached = queryClient.getQueryData<SessionPlan | null>(key)
      if (cached && fetched?.id === cached.id && planHasPendingTries(cached.id)) return cached
      return fetched
    },
    enabled: !!playerId,
    // …and a focus refetch waits for that plan's drain too
    refetchOnWindowFocus: () => {
      if (process.env.NODE_ENV !== 'production') return false
      const cached = queryClient.getQueryData<SessionPlan | null>(
        sessionPlanKeys.active(playerId ?? '')
      )
      return !(cached && planHasPendingTries(cached.id))
    },
    // Use server-provided data as initial cache value
    // This prevents a loading flash on direct page loads while still allowing refetch
    initialData: initialData ?? undefined,
    // Don't refetch on mount if we have initial data - trust the server
    // The query will still refetch on window focus or after stale time
    staleTime: initialData ? 30000 : 0, // 30s stale time if we have initial data
  })
}

/**
 * Hook: Fetch active session plan with Suspense (for SSR contexts)
 */
export function useActiveSessionPlanSuspense(playerId: string) {
  return useSuspenseQuery({
    queryKey: sessionPlanKeys.active(playerId),
    queryFn: () => fetchActiveSessionPlan(playerId),
  })
}

/** Output from the session-plan background task */
interface SessionPlanTaskOutput {
  plan: SessionPlan
}

/**
 * Hook: Generate a new session plan via background task
 *
 * Returns a mutation to start generation plus real-time progress tracking.
 * The mutation resolves with the task ID; the plan is delivered via Socket.IO.
 */
export function useGenerateSessionPlan() {
  const queryClient = useQueryClient()
  const [taskId, setTaskId] = useState<string | null>(null)
  const task = useBackgroundTask<SessionPlanTaskOutput>(taskId)

  // Track the playerId for cache updates when task completes
  const playerIdRef = useRef<string | null>(null)
  // Track whether we've already processed this task completion
  const processedTaskIdRef = useRef<string | null>(null)

  // When task completes, extract plan and update React Query cache
  useEffect(() => {
    if (
      task.state?.status === 'completed' &&
      task.state.output?.plan &&
      taskId &&
      processedTaskIdRef.current !== taskId
    ) {
      processedTaskIdRef.current = taskId
      const plan = task.state.output.plan
      const playerId = playerIdRef.current
      if (playerId) {
        queryClient.setQueryData(sessionPlanKeys.active(playerId), plan)
        queryClient.setQueryData(sessionPlanKeys.detail(plan.id), plan)
      }
    }
  }, [task.state?.status, task.state?.output, taskId, queryClient])

  const mutation = useMutation({
    mutationFn: async (params: GenerateSessionPlanParams) => {
      playerIdRef.current = params.playerId
      processedTaskIdRef.current = null
      const id = await createSessionPlanTask(params)
      setTaskId(id)
      return id
    },
    onError: (err) => {
      console.error('Failed to generate session plan:', err.message)
    },
  })

  const reset = useCallback(() => {
    mutation.reset()
    setTaskId(null)
    processedTaskIdRef.current = null
  }, [mutation])

  return {
    ...mutation,
    reset,
    taskId,
    taskState: task.state,
    progress: task.state?.progress ?? 0,
    progressMessage: task.state?.progressMessage ?? null,
    /** The generated plan, available when task completes */
    plan: task.state?.status === 'completed' ? (task.state.output?.plan ?? null) : null,
    /** Whether the background task is actively running */
    isGenerating: mutation.isPending || (!!taskId && task.state?.status === 'running'),
    /** Whether the plan generation is complete */
    isComplete: task.state?.status === 'completed',
    /** Error from the background task (if it failed) */
    taskError: task.state?.status === 'failed' ? task.state.error : null,
  }
}

/**
 * Hook: Approve a session plan (teacher clicks "Let's Go!")
 */
export function useApproveSessionPlan() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ playerId, planId }: { playerId: string; planId: string }) =>
      updateSessionPlan({ playerId, planId, action: 'approve' }),
    onSuccess: (plan, { playerId }) => {
      queryClient.setQueryData(sessionPlanKeys.active(playerId), plan)
      queryClient.setQueryData(sessionPlanKeys.detail(plan.id), plan)
    },
    onError: (err) => {
      console.error('Failed to approve session plan:', err.message)
    },
  })
}

/**
 * Hook: Start a session plan (begin practice)
 */
export function useStartSessionPlan() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ playerId, planId }: { playerId: string; planId: string }) =>
      updateSessionPlan({ playerId, planId, action: 'start' }),
    onSuccess: (plan, { playerId }) => {
      queryClient.setQueryData(sessionPlanKeys.active(playerId), plan)
      queryClient.setQueryData(sessionPlanKeys.detail(plan.id), plan)
      // The start uses the "Make it the focus" request up (A57 §5): the
      // report and the preferences read it again (A58)
      void queryClient.invalidateQueries({ queryKey: kidReportKeys.detail(playerId) })
      void queryClient.invalidateQueries({ queryKey: sessionPreferencesKeys.detail(playerId) })
    },
    onError: (err) => {
      console.error('Failed to start session plan:', err.message)
    },
  })
}

/** Refetch a session plan after a failed write (active + detail queries). */
export function refetchPlan(queryClient: QueryClient, playerId: string, planId: string) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: sessionPlanKeys.active(playerId) }),
    queryClient.invalidateQueries({ queryKey: sessionPlanKeys.detail(planId) }),
  ])
}

/** Apply a server reply's plan (a flow event's, a try's), into both caches. */
export function applyServerPlan(queryClient: QueryClient, plan: SessionPlan, playerId: string) {
  queryClient.setQueryData(sessionPlanKeys.active(playerId), plan)
  queryClient.setQueryData(sessionPlanKeys.detail(plan.id), plan)
}

/** The plan as the server holds it now, by id, without touching the caches; null on any failure. */
export async function fetchPlanById(playerId: string, planId: string): Promise<SessionPlan | null> {
  try {
    const res = await api(`curriculum/${playerId}/sessions/plans/${planId}`)
    if (!res.ok) return null
    const data = await res.json()
    return (data.plan as SessionPlan | undefined) ?? null
  } catch {
    return null
  }
}

/**
 * The plan as the server holds it now, by id: also once it is no longer the
 * player's active plan (an adult ended it, say), which the active query would
 * answer with null. Written into both caches; on failure both are refetched.
 */
export async function resyncPlanById(queryClient: QueryClient, playerId: string, planId: string) {
  try {
    const res = await api(`curriculum/${playerId}/sessions/plans/${planId}`)
    if (res.ok) {
      const data = await res.json()
      if (data.plan) {
        applyServerPlan(queryClient, data.plan as SessionPlan, playerId)
        return data.plan as SessionPlan
      }
    }
  } catch {
    // Fall back to the refetch below
  }
  await refetchPlan(queryClient, playerId, planId)
  return null
}

/** Flow-event failures the kid is not told about: see `onFlowEventError`. */
const quietFlowEventFailures = new WeakSet<Error>()

/**
 * A flow-event failure the screen resolved by itself: the fresh plan drives
 * it, and there is nothing for the kid to read.
 */
export function isQuietFlowEventFailure(err: unknown): boolean {
  return (
    err instanceof StaleFlowVersionClientError ||
    (err instanceof Error && quietFlowEventFailures.has(err))
  )
}

/**
 * Any failed flow event: fetch the plan as the server holds it, and that plan
 * drives the screen (§3.3, Phase 3c, §10 P3c-9). The failure is quiet unless
 * the fresh plan still shows the kid the step the event was for (`from`): then
 * it was a real failure the kid can act on (tap again). A stale token, or a
 * plan that moved on (an adult ended the session during the countdown), is
 * quiet. Returned so mutateAsync rejects only once the plan is in.
 */
async function onFlowEventError(
  queryClient: QueryClient,
  what: string,
  from: readonly SessionPlan['flowState'][],
  err: Error,
  playerId: string,
  planId: string
) {
  if (err instanceof StaleFlowVersionClientError) {
    console.warn(`[sessionPlan] ${what}: stale flow token; resyncing`, err.message)
  } else {
    console.error(`Failed to ${what}:`, err.message)
  }
  const fresh = await resyncPlanById(queryClient, playerId, planId)
  if (fresh && (fresh.status !== 'in_progress' || !from.includes(fresh.flowState))) {
    quietFlowEventFailures.add(err)
  }
}

/**
 * Hook: End session early
 */
export function useEndSessionEarly() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({
      playerId,
      planId,
      reason,
    }: {
      playerId: string
      planId: string
      reason?: string
    }) => updateSessionPlan({ playerId, planId, action: 'end_early', reason }),
    onSuccess: (plan, { playerId }) => {
      queryClient.setQueryData(sessionPlanKeys.active(playerId), plan)
      queryClient.setQueryData(sessionPlanKeys.detail(plan.id), plan)
      // Invalidate the list to show in history
      queryClient.invalidateQueries({ queryKey: sessionPlanKeys.lists() })
    },
    onError: (err) => {
      console.error('Failed to end session early:', err.message)
    },
  })
}

/**
 * Hook: Mark part transition complete and advance flow state.
 */
export function useCompletePartTransition() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({
      playerId,
      planId,
      expectedFlowVersion,
      shouldRunBreak,
    }: {
      playerId: string
      planId: string
      expectedFlowVersion?: number
      shouldRunBreak: boolean
    }) =>
      applySessionFlowEvent({
        playerId,
        planId,
        expectedFlowVersion,
        event: { type: 'PART_TRANSITION_COMPLETED', shouldRunBreak },
      }),
    onSuccess: (plan, { playerId }) => applyServerPlan(queryClient, plan, playerId),
    onError: (err, { playerId, planId }) =>
      onFlowEventError(
        queryClient,
        'complete part transition',
        ['part_transition'],
        err,
        playerId,
        planId
      ),
  })
}

/**
 * Hook: Persist game break completion and advance flow state.
 */
export function useFinishGameBreak() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({
      playerId,
      planId,
      breakFinishReason,
      breakResults,
      expectedFlowVersion,
    }: {
      playerId: string
      planId: string
      breakFinishReason: 'timeout' | 'gameFinished' | 'skipped'
      breakResults?: GameResultsReport | null
      expectedFlowVersion?: number
    }) =>
      applySessionFlowEvent({
        playerId,
        planId,
        expectedFlowVersion,
        event: {
          type: 'BREAK_FINISHED',
          reason: breakFinishReason,
          results: breakResults ?? null,
        },
      }),
    onSuccess: (plan, { playerId }) => applyServerPlan(queryClient, plan, playerId),
    onError: (err, { playerId, planId }) =>
      onFlowEventError(
        queryClient,
        'finish game break',
        ['break_pending', 'break_active'],
        err,
        playerId,
        planId
      ),
  })
}

/**
 * Hook: Mark game break as started and persist selected game.
 */
export function useStartGameBreak() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({
      playerId,
      planId,
      game,
      expectedFlowVersion,
    }: {
      playerId: string
      planId: string
      game?: string | null
      expectedFlowVersion?: number
    }) =>
      applySessionFlowEvent({
        playerId,
        planId,
        expectedFlowVersion,
        event: { type: 'BREAK_STARTED', game },
      }),
    onSuccess: (plan, { playerId }) => applyServerPlan(queryClient, plan, playerId),
    onError: (err, { playerId, planId }) =>
      onFlowEventError(queryClient, 'start game break', ['break_pending'], err, playerId, planId),
  })
}

/**
 * Hook: Acknowledge game break results screen and return to practicing.
 */
export function useAcknowledgeGameBreakResults() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({
      playerId,
      planId,
      expectedFlowVersion,
    }: {
      playerId: string
      planId: string
      expectedFlowVersion?: number
    }) =>
      applySessionFlowEvent({
        playerId,
        planId,
        expectedFlowVersion,
        event: { type: 'BREAK_RESULTS_ACKED' },
      }),
    onSuccess: (plan, { playerId }) => applyServerPlan(queryClient, plan, playerId),
    onError: (err, { playerId, planId }) =>
      onFlowEventError(
        queryClient,
        'acknowledge game break results',
        ['break_results'],
        err,
        playerId,
        planId
      ),
  })
}

/**
 * Hook: Abandon session (user navigates away)
 */
export function useAbandonSession() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ playerId, planId }: { playerId: string; planId: string }) =>
      updateSessionPlan({ playerId, planId, action: 'abandon' }),
    onSuccess: (plan, { playerId }) => {
      queryClient.setQueryData(sessionPlanKeys.active(playerId), null)
      queryClient.setQueryData(sessionPlanKeys.detail(plan.id), plan)
      queryClient.invalidateQueries({ queryKey: sessionPlanKeys.lists() })
    },
    onError: (err) => {
      console.error('Failed to abandon session:', err.message)
    },
  })
}

/**
 * Update the remote camera session ID for a session plan
 */
async function setRemoteCameraSession({
  playerId,
  planId,
  remoteCameraSessionId,
}: {
  playerId: string
  planId: string
  remoteCameraSessionId: string | null
}): Promise<SessionPlan> {
  const res = await api(`curriculum/${playerId}/sessions/plans/${planId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'set_remote_camera',
      remoteCameraSessionId,
    }),
  })
  if (!res.ok) {
    const error = await res.json().catch(() => ({}))
    throw new Error(error.error || 'Failed to set remote camera session')
  }
  const data = await res.json()
  return data.plan
}

/**
 * Hook: Set the remote camera session ID for a session plan
 * Used when setting up phone camera for vision-based practice
 */
export function useSetRemoteCameraSession() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: setRemoteCameraSession,
    onSuccess: (plan, { playerId }) => {
      queryClient.setQueryData(sessionPlanKeys.active(playerId), plan)
      queryClient.setQueryData(sessionPlanKeys.detail(plan.id), plan)
    },
    onError: (err) => {
      console.error('Failed to set remote camera session:', err.message)
    },
  })
}
