'use client'

/**
 * A page's view of a plan's outbox (A23.4, A25 (23)): it reads the outbox's
 * state, hears what the tab's transport tells about the plan (a dropped
 * try's note, its row's save state, the 403's modal, the resync), and queues
 * tries and rows. It attaches nothing: the tab's transport
 * (`outboxTransport.ts`) drains every plan's outbox whatever page is
 * mounted, or none. Kind-blind: tries are sent as the envelopes the kind
 * built.
 */

import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { doOverSubmission, firstOrRetrySubmission, type RecordReply } from '@/hooks/useSessionPlan'
import type { TrySubmission } from '@/lib/curriculum/record-try'
import type { GlitchSaveState } from './glitchCopy'
import type { DrainedBy, GlitchRecord } from './glitches'
import { type OutboxSnapshot, outboxFor, type PendingTry } from './outbox'
import {
  registerOutboxScreen,
  type ShownNote,
  sendGlitchRow,
  startOutboxTransport,
  subscribeOutboxEvents,
} from './outboxTransport'
import type { TryRecord } from './sessionKind'
import type { RecordRedoParams } from './types'

export type { ShownNote }

const EMPTY: OutboxSnapshot = {
  entries: [],
  pendingTries: 0,
  delayed: false,
  sending: false,
  recentlyLanded: [],
}

/** The outbox's state for `planId` (the empty state with none). */
export function useOutboxSnapshot(planId: string | null): OutboxSnapshot {
  const outbox = planId ? outboxFor(planId) : null
  return useSyncExternalStore(
    useCallback((listener: () => void) => outbox?.subscribe(listener) ?? (() => {}), [outbox]),
    () => outbox?.getSnapshot() ?? EMPTY,
    () => EMPTY
  )
}

/**
 * The tries a plan may not show yet, in submit order: settled in this tab
 * (landed, or dropped and not yet resynced: projected as landed, so a drop
 * never moves the screen, A25 (24)), then pending
 */
export function triesOf(snapshot: OutboxSnapshot) {
  return [
    ...snapshot.recentlyLanded.map((t) => ({ ...t, landed: true })),
    ...snapshot.entries.flatMap((e) => (e.type === 'try' && e.try ? [e.try] : [])),
  ]
}

function pendingTryOf(submission: TrySubmission): PendingTry {
  return {
    tryId: submission.tryId,
    partIndex: submission.partIndex,
    itemId: submission.itemId,
    round: submission.mode === 'first_or_retry' ? (submission.round ?? 0) : 0,
    mode: submission.mode,
    skipped: submission.outcome === 'skipped',
    answer:
      typeof submission.answer === 'number' || typeof submission.answer === 'string'
        ? submission.answer
        : null,
  }
}

export interface UseSessionOutboxOptions {
  playerId: string
  planId: string | null
  /** The page showing the plan (the `try_lost_at_end` row) */
  drainedBy: DrainedBy
  /** The screen's flow state, read when a drop is classed */
  screenFlowState?: () => string | null
  /** A note to show (a drop the catalogue gives one: G5, G6, G7), told once the resync landed */
  onNote?: (note: ShownNote) => void
  /** The note's row reached the report, or could not (its footer) */
  onNoteSaveState?: (ref: string, state: GlitchSaveState) => void
  /** G8: the 403's modal, unchanged */
  onNotAuthorized?: () => void
  /** The outbox drained after a drop and the server's plan is applied: the screen may move */
  onResynced?: () => void
}

export interface SessionOutbox {
  snapshot: OutboxSnapshot
  /** A first or retry try: resolves to the reply, or null when it was dropped */
  sendTry(record: TryRecord): Promise<RecordReply | null>
  /** A do-over: resolves to the reply, or null when it was dropped */
  sendDoOver(params: RecordRedoParams): Promise<RecordReply | null>
  /** A glitch row behind the entries it is about: resolves true once stored, false if dropped */
  sendGlitch(ref: string, glitch: GlitchRecord): Promise<boolean>
  sendNow(): void
}

/**
 * Read the plan's outbox and hear its transport. The latest options are read
 * when an event comes, so a page can pass closures.
 */
export function useSessionOutbox(options: UseSessionOutboxOptions): SessionOutbox {
  const { playerId, planId } = options
  const queryClient = useQueryClient()
  const snapshot = useOutboxSnapshot(planId)
  const optionsRef = useRef(options)
  optionsRef.current = options

  // The app's providers start the tab's transport over this same client; a
  // page mounted without them (a test) starts it here. The same client is a no-op
  useEffect(() => startOutboxTransport(queryClient), [queryClient])

  useEffect(() => {
    if (!planId) return
    const unregister = registerOutboxScreen(planId, {
      drainedBy: optionsRef.current.drainedBy,
      screenFlowState: () => optionsRef.current.screenFlowState?.() ?? null,
    })
    const unsubscribe = subscribeOutboxEvents(planId, (event) => {
      const current = optionsRef.current
      if (event.type === 'note') current.onNote?.(event.note)
      if (event.type === 'note_save_state') current.onNoteSaveState?.(event.ref, event.saveState)
      if (event.type === 'not_authorized') current.onNotAuthorized?.()
      if (event.type === 'resynced') current.onResynced?.()
    })
    return () => {
      unsubscribe()
      unregister()
    }
  }, [planId])

  const sendGlitch = useCallback(
    (ref: string, glitch: GlitchRecord): Promise<boolean> =>
      planId ? sendGlitchRow({ planId, playerId }, ref, glitch) : Promise.resolve(false),
    [playerId, planId]
  )

  const sendSubmission = useCallback(
    (submission: TrySubmission): Promise<RecordReply | null> => {
      if (!planId) return Promise.resolve(null)
      return outboxFor(planId)
        .enqueue({
          id: submission.tryId,
          type: 'try',
          playerId,
          planId,
          body: submission,
          try: pendingTryOf(submission),
        })
        .then((outcome) => (outcome.landed ? (outcome.reply as RecordReply) : null))
    },
    [playerId, planId]
  )

  const sendTry = useCallback(
    (record: TryRecord) => sendSubmission(firstOrRetrySubmission(record)),
    [sendSubmission]
  )
  const sendDoOver = useCallback(
    (params: RecordRedoParams) =>
      sendSubmission(doOverSubmission({ result: params.result, redoContext: params.redoContext })),
    [sendSubmission]
  )
  const sendNow = useCallback(() => {
    if (planId) outboxFor(planId).sendNow()
  }, [planId])

  return useMemo(
    () => ({ snapshot, sendTry, sendDoOver, sendGlitch, sendNow }),
    [snapshot, sendTry, sendDoOver, sendGlitch, sendNow]
  )
}
