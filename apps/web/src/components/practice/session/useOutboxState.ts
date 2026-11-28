'use client'

/**
 * A page's hold on a plan's outbox (A23.4): it attaches the record wire as the
 * outbox's transport, reads its state, and turns what the outbox says into the
 * catalogue's notes and rows (`glitches.ts`). The practice page and the
 * summary attach the same way; whichever holds the plan's outbox drains it.
 * Kind-blind: tries are sent as the envelopes the kind built.
 */

import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import type { SessionStatus } from '@/db/schema/session-plans'
import {
  applyServerPlan,
  doOverSubmission,
  fetchPlanById,
  firstOrRetrySubmission,
  type RecordReply,
  recordGlitchOnce,
  recordTryOnce,
  resyncPlanById,
} from '@/hooks/useSessionPlan'
import { BUILD_ID } from '@/lib/build-id'
import type { TrySubmission } from '@/lib/curriculum/record-try'
import { mintGlitchRef } from '@/lib/glitch-ref'
import type { GlitchSaveState, NoteCopyId } from './glitchCopy'
import {
  type DrainedBy,
  dropNeedsPlanStatus,
  episodeGlitch,
  type GlitchRecord,
  glitchBodyOf,
  glitchContextNow,
  glitchOfDrop,
  type NotePlacement,
} from './glitches'
import { type OutboxEntry, type OutboxSnapshot, outboxFor, type PendingTry } from './outbox'
import type { TryRecord } from './sessionKind'
import type { RecordRedoParams } from './types'

/** A note on screen, with its row's save state (the Why panel's footer) */
export interface ShownNote {
  copy: NoteCopyId
  placement: NotePlacement
  ref: string
  saveState: GlitchSaveState
}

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

/** The tries a plan may not show yet, in submit order: landed in this tab, then pending */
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
  /** The page draining (the `try_lost_at_end` row) */
  drainedBy: DrainedBy
  /** The screen's flow state, read when a drop is classed */
  screenFlowState?: () => string | null
  /** A note to show (a drop the catalogue gives one: G5, G6, G7) */
  onNote?: (note: ShownNote) => void
  /** The note's row reached the report, or could not (its footer) */
  onNoteSaveState?: (ref: string, state: GlitchSaveState) => void
  /** G8: the 403's modal, unchanged */
  onNotAuthorized?: () => void
  /** The outbox drained after a drop, and the plan was fetched: re-show the server's item */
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
 * Attach the plan's outbox to the record wire and the catalogue. The latest
 * options are read when the outbox calls back, so a page can pass closures.
 */
export function useSessionOutbox(options: UseSessionOutboxOptions): SessionOutbox {
  const { playerId, planId } = options
  const queryClient = useQueryClient()
  const snapshot = useOutboxSnapshot(planId)
  const optionsRef = useRef(options)
  optionsRef.current = options

  const sendGlitch = useCallback(
    (ref: string, glitch: GlitchRecord): Promise<boolean> => {
      if (!planId) return Promise.resolve(false)
      return outboxFor(planId)
        .enqueue({
          id: ref,
          type: 'glitch',
          playerId,
          planId,
          body: glitchBodyOf(ref, glitch, Date.now(), BUILD_ID),
        })
        .then((outcome) => outcome.landed)
    },
    [playerId, planId]
  )

  useEffect(() => {
    if (!planId) return
    const outbox = outboxFor(planId)
    const depth = () => outbox.getSnapshot().entries.length

    /** A row and, if the catalogue gives one, its note; the footer follows the row. */
    const record = (
      glitch: GlitchRecord,
      note: { copy: NoteCopyId; placement: NotePlacement } | null
    ) => {
      const ref = mintGlitchRef()
      if (note) optionsRef.current.onNote?.({ ...note, ref, saveState: 'saving' })
      void sendGlitch(ref, glitch).then((stored) =>
        optionsRef.current.onNoteSaveState?.(ref, stored ? 'saved' : 'failed')
      )
    }

    const onDropped = async (entry: OutboxEntry, error: unknown) => {
      const current = optionsRef.current
      let planStatus: SessionStatus | null = null
      if (entry.type === 'try' && dropNeedsPlanStatus(error)) {
        planStatus = (await fetchPlanById(entry.playerId, entry.planId))?.status ?? null
      }
      const outcome = glitchOfDrop(entry, error, {
        planStatus,
        screenFlowState: current.screenFlowState?.() ?? null,
        drainedBy: current.drainedBy,
        context: glitchContextNow(depth()),
      })
      if (outcome.kind === 'not_authorized') current.onNotAuthorized?.()
      if (outcome.kind === 'glitch') record(outcome.glitch, outcome.note)
    }

    return outbox.attach({
      async send(entry, signal) {
        if (entry.type === 'glitch') {
          return recordGlitchOnce({
            playerId: entry.playerId,
            planId: entry.planId,
            body: entry.body,
            signal,
          })
        }
        const reply = await recordTryOnce({
          playerId: entry.playerId,
          planId: entry.planId,
          submission: entry.body as TrySubmission,
          signal,
        })
        // Each landed try's plan is applied as it lands; the last one wins (A23.4)
        applyServerPlan(queryClient, reply.plan, entry.playerId)
        return reply
      },
      onDropped(entry, error) {
        void onDropped(entry, error)
      },
      onDrained() {
        // The screen resyncs once no try is pending, not per refusal (A23.4)
        void resyncPlanById(queryClient, playerId, planId).then(() =>
          optionsRef.current.onResynced?.()
        )
      },
      onEpisodeEnd(episode) {
        record(episodeGlitch(episode, glitchContextNow(depth())), null)
      },
    })
  }, [planId, playerId, queryClient, sendGlitch])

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
