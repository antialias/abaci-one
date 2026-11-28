/**
 * The outbox's one transport for the tab (A23.4, A25 (23)): the record wire,
 * the app's query cache for each reply's plan, and the catalogue's rows
 * (`glitches.ts`). Set once from the app's providers, so every plan's outbox
 * drains whatever page is mounted, or none; a page only reads the outbox's
 * state and these events, and offers Send now (`useOutboxState.ts`).
 *
 * - Each landed try's plan is applied to the cache as it lands.
 * - A dropped try is classed by the catalogue; its row is written at once,
 *   and its note waits for the resync (A25 (24)): once no try is pending the
 *   plan is fetched, applied, the outbox's dropped tries are cleared in the
 *   same step, and only then are the held notes and `resynced` told. A drop
 *   never moves the screen by itself.
 * - A mounted page tells which page it is and the flow state it shows
 *   (`registerOutboxScreen`); with none, a drop is classed as drained by
 *   `other`.
 *
 * Kind-blind and React-free.
 */

import type { QueryClient } from '@tanstack/react-query'
import type { SessionStatus } from '@/db/schema/session-plans'
import {
  applyServerPlan,
  fetchPlanById,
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
import { type OutboxEntry, type OutboxTransport, outboxFor, setOutboxTransport } from './outbox'

/** A note on screen, with its row's save state (the Why panel's footer) */
export interface ShownNote {
  copy: NoteCopyId
  placement: NotePlacement
  ref: string
  saveState: GlitchSaveState
  /** A late correction's problem number (N1L, N2L); absent on time */
  itemNumber?: number
}

/** What a plan's outbox tells the page showing it */
export type OutboxEvent =
  /** A dropped try's note, told once the resync has landed */
  | { type: 'note'; note: ShownNote }
  /** A note's row reached the report, or could not */
  | { type: 'note_save_state'; ref: string; saveState: GlitchSaveState }
  /** G8: a 403; the page shows its modal */
  | { type: 'not_authorized' }
  /** The server's plan is applied after a drop: the screen may move now */
  | { type: 'resynced' }

/** The page showing a plan: which page, and the flow state on its screen */
export interface OutboxScreen {
  drainedBy: DrainedBy
  screenFlowState?: () => string | null
}

const screens = new Map<string, OutboxScreen[]>()
const listeners = new Map<string, Set<(event: OutboxEvent) => void>>()
/** Notes of dropped tries, waiting for the resync */
const heldNotes = new Map<string, ShownNote[]>()
/** Each plan's drop classing, in order (the resync waits for it) */
const classing = new Map<string, Promise<void>>()
let current: { queryClient: QueryClient; transport: OutboxTransport } | null = null

/** A page shows this plan (the latest mounted wins). Returns the unregister. */
export function registerOutboxScreen(planId: string, screen: OutboxScreen): () => void {
  const stack = screens.get(planId) ?? []
  screens.set(planId, [...stack, screen])
  return () => {
    const left = (screens.get(planId) ?? []).filter((s) => s !== screen)
    if (left.length > 0) screens.set(planId, left)
    else screens.delete(planId)
  }
}

/** Hear what the plan's outbox tells the page. Returns the unsubscribe. */
export function subscribeOutboxEvents(
  planId: string,
  listener: (event: OutboxEvent) => void
): () => void {
  const set = listeners.get(planId) ?? new Set()
  set.add(listener)
  listeners.set(planId, set)
  return () => {
    set.delete(listener)
    if (set.size === 0) listeners.delete(planId)
  }
}

function emit(planId: string, event: OutboxEvent) {
  for (const listener of [...(listeners.get(planId) ?? [])]) listener(event)
}

function screenOf(planId: string): OutboxScreen {
  const stack = screens.get(planId)
  return stack?.[stack.length - 1] ?? { drainedBy: 'other' }
}

/** Queue a glitch row behind the plan's entries; true once stored. */
export function sendGlitchRow(
  owner: { planId: string; playerId: string },
  ref: string,
  glitch: GlitchRecord
): Promise<boolean> {
  return outboxFor(owner.planId)
    .enqueue({
      id: ref,
      type: 'glitch',
      playerId: owner.playerId,
      planId: owner.planId,
      body: glitchBodyOf(ref, glitch, Date.now(), BUILD_ID),
    })
    .then((outcome) => outcome.landed)
}

function depthOf(planId: string) {
  return outboxFor(planId).getSnapshot().entries.length
}

/**
 * A row and, if the catalogue gives one, its note (held for the resync); the
 * note's save state follows the row, held or told.
 */
function recordDrop(
  owner: { planId: string; playerId: string },
  glitch: GlitchRecord,
  note: { copy: NoteCopyId; placement: NotePlacement } | null
) {
  const ref = mintGlitchRef()
  if (note) {
    const held = heldNotes.get(owner.planId) ?? []
    heldNotes.set(owner.planId, [...held, { ...note, ref, saveState: 'saving' }])
  }
  void sendGlitchRow(owner, ref, glitch).then((stored) => {
    const saveState: GlitchSaveState = stored ? 'saved' : 'failed'
    const held = heldNotes.get(owner.planId)
    if (held?.some((n) => n.ref === ref)) {
      heldNotes.set(
        owner.planId,
        held.map((n) => (n.ref === ref ? { ...n, saveState } : n))
      )
    }
    if (note) emit(owner.planId, { type: 'note_save_state', ref, saveState })
  })
}

async function classDrop(entry: OutboxEntry, error: unknown) {
  let planStatus: SessionStatus | null = null
  if (entry.type === 'try' && dropNeedsPlanStatus(error)) {
    planStatus = (await fetchPlanById(entry.playerId, entry.planId))?.status ?? null
  }
  const screen = screenOf(entry.planId)
  const outcome = glitchOfDrop(entry, error, {
    planStatus,
    screenFlowState: screen.screenFlowState?.() ?? null,
    drainedBy: screen.drainedBy,
    context: glitchContextNow(depthOf(entry.planId)),
  })
  if (outcome.kind === 'not_authorized') emit(entry.planId, { type: 'not_authorized' })
  if (outcome.kind === 'glitch') recordDrop(entry, outcome.glitch, outcome.note)
}

function transportFor(queryClient: QueryClient): OutboxTransport {
  return {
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
      const before = classing.get(entry.planId) ?? Promise.resolve()
      classing.set(
        entry.planId,
        before.then(() => classDrop(entry, error)).catch(() => {})
      )
    },
    onDrained({ planId, playerId }) {
      // The screen moves once, to the server's plan, when that plan is in
      // the cache: the dropped tries stop counting in the same step (A25 (24))
      void (async () => {
        await classing.get(planId)
        await resyncPlanById(queryClient, playerId, planId)
        outboxFor(planId).resolveDrops()
        const notes = heldNotes.get(planId) ?? []
        heldNotes.delete(planId)
        for (const note of notes) emit(planId, { type: 'note', note })
        emit(planId, { type: 'resynced' })
      })()
    },
    onEpisodeEnd(episode, owner) {
      recordDrop(owner, episodeGlitch(episode, glitchContextNow(depthOf(owner.planId))), null)
    },
  }
}

/**
 * The tab's transport, over the app's query client (from the providers; a
 * page passes its own client too, the same one in the app, so a page mounted
 * without the providers, a test, still drains). A new client replaces the
 * transport; the same client is a no-op.
 */
export function startOutboxTransport(queryClient: QueryClient) {
  if (typeof window === 'undefined') return
  if (current?.queryClient === queryClient) return
  current = { queryClient, transport: transportFor(queryClient) }
  setOutboxTransport(current.transport)
}

/** Forget the transport and every page's registration (tests). */
export function resetOutboxTransport() {
  current = null
  screens.clear()
  listeners.clear()
  heldNotes.clear()
  classing.clear()
  setOutboxTransport(null)
}
