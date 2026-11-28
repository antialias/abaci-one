/**
 * The glitch catalogue as code (practice-kinds plan of record §8 A23.1): every
 * way a try's round trip can go wrong that the screen says or records, what
 * it says (the copy is `glitchCopy.ts`), where, and the row it writes. The
 * server's half is `lib/curriculum/glitches.ts`, whose whitelist this sends
 * only fields of; R1 refuses anything else.
 *
 * Kind-blind: it reads a try's position (part, item, round) and the record
 * wire's refusals, never a kind.
 */

import type { SessionStatus } from '@/db/schema/session-plans'
import type { GlitchKind } from '@/lib/curriculum/glitches'
import type { NoteCopyId } from './glitchCopy'
import type { OutboxEntry, PendingTry, SaveDelayedEpisode } from './outbox'

export type { GlitchKind }

/** Where a note shows: under the problem, or at the top of the session area (image 5) */
export type NotePlacement = 'under' | 'top'

/** A note on screen (the line, its Why, its reference) */
export interface GlitchNoteSpec {
  copy: NoteCopyId
  placement: NotePlacement
  ref: string
}

/** The page that drained an entry (the `try_lost_at_end` row) */
export type DrainedBy = 'practice' | 'summary' | 'other'

/** The screen's state when a glitch happened (every row carries it) */
export interface GlitchContext {
  outboxDepth: number
  online: boolean
  visible: boolean
}

/** The context as the browser reports it now. */
export function glitchContextNow(outboxDepth: number): GlitchContext {
  return {
    outboxDepth,
    online: typeof navigator === 'undefined' ? true : navigator.onLine,
    visible: typeof document === 'undefined' ? true : document.visibilityState === 'visible',
  }
}

/** A glitch to record: its kind and whitelisted detail */
export interface GlitchRecord {
  kind: GlitchKind
  detail: Record<string, unknown>
}

/** The glitch route's body (A23.3) */
export interface GlitchBody {
  ref: string
  kind: GlitchKind
  clientAt: number
  clientBuild: string | null
  detail: Record<string, unknown>
}

/** The try a row is about: the fields every kind but `save_delayed` takes */
function tryFieldsOf(t: PendingTry) {
  return {
    tryId: t.tryId,
    partIndex: t.partIndex,
    itemId: t.itemId,
    round: t.round,
    mode: t.mode,
  }
}

// ============================================================================
// G1/G2: the verdict corrected (A23.5)
// ============================================================================

/** The note for a correction: N1 shown right → stored wrong, N2 the other way. */
export function correctionNoteCopy(shownCorrect: boolean): NoteCopyId {
  return shownCorrect ? 'N1' : 'N2'
}

/** The `verdict_corrected` row. */
export function correctionGlitch(args: {
  try: PendingTry
  shown: boolean
  stored: boolean
  submittedAt: number
  repliedAt: number
  slidBeforeReply: boolean
  context: GlitchContext
}): GlitchRecord {
  return {
    kind: 'verdict_corrected',
    detail: {
      ...tryFieldsOf(args.try),
      shown: args.shown,
      stored: args.stored,
      answer: args.try.answer,
      submittedAt: args.submittedAt,
      repliedAt: args.repliedAt,
      slidBeforeReply: args.slidBeforeReply,
      ...args.context,
    },
  }
}

// ============================================================================
// G3: an outage episode
// ============================================================================

/** The `save_delayed` row of an episode (no try fields: it is per episode). */
export function episodeGlitch(episode: SaveDelayedEpisode, context: GlitchContext): GlitchRecord {
  return {
    kind: 'save_delayed',
    detail: {
      tries: episode.tries,
      attempts: episode.attempts,
      firstEnqueuedAt: episode.firstEnqueuedAt,
      pillShownAt: episode.pillShownAt,
      resolvedAfterMs: episode.resolvedAfterMs,
      lastFailure: episode.lastFailure,
      ...context,
    },
  }
}

// ============================================================================
// G5–G8, G13: a try the outbox dropped
// ============================================================================

/** What the record wire's refusal carried (duck-typed: the wire's errors set these) */
interface Refusal {
  status?: number
  code?: string
  reason?: string
  expectedSlotId?: string | null
  plan?: { status?: SessionStatus; flowState?: string | null } | null
}

function refusalOf(error: unknown): Refusal {
  return error && typeof error === 'object' ? (error as Refusal) : {}
}

const STALE_REASONS = new Set(['not_current', 'unknown_item'])
const DO_OVER_REASONS = new Set(['divulged', 'no_try', 'not_accepted'])

/**
 * Whether the plan's status must be fetched to class this drop: a refusal on
 * a plan that may have ended (A23.1 G13) carries no plan, except
 * `not_practicing`'s and a 403 (an access state, not classed).
 */
export function dropNeedsPlanStatus(error: unknown): boolean {
  const r = refusalOf(error)
  if (r.status === 403) return false
  return !r.plan
}

/** What a dropped entry comes to */
export type DropOutcome =
  /** G8: the modal M1, unchanged; no row */
  | { kind: 'not_authorized' }
  /** A row to write, and the note to show (none for G13, the screen has left) */
  | { kind: 'glitch'; glitch: GlitchRecord; note: Omit<GlitchNoteSpec, 'ref'> | null }
  /** Nothing: a glitch entry dropped (A23.2: alone, its footer says so) */
  | { kind: 'none' }

/**
 * Class a dropped entry (A23.1). `planStatus` is the plan's status after the
 * refusal (the refusal's plan, else a refetch; null when that failed too, read
 * as still in progress); the flow states are the server's and the screen's.
 */
export function glitchOfDrop(
  entry: OutboxEntry,
  error: unknown,
  ctx: {
    planStatus: SessionStatus | null
    screenFlowState: string | null
    drainedBy: DrainedBy
    context: GlitchContext
  }
): DropOutcome {
  if (entry.type !== 'try' || !entry.try) return { kind: 'none' }
  const t = entry.try
  const r = refusalOf(error)
  if (r.status === 403) return { kind: 'not_authorized' }

  const planStatus = r.plan?.status ?? ctx.planStatus
  if (planStatus && planStatus !== 'in_progress') {
    // G13: the plan ended with the answer pending; the screen has left
    return {
      kind: 'glitch',
      glitch: {
        kind: 'try_lost_at_end',
        detail: {
          ...tryFieldsOf(t),
          answer: t.answer,
          enqueuedAt: entry.enqueuedAt,
          planStatus,
          drainedBy: ctx.drainedBy,
          ...ctx.context,
        },
      },
      note: null,
    }
  }

  const isMismatch = r.status === 409 && r.code === 'SLOT_MISMATCH'
  const notPracticing = r.status === 409 && r.code === 'not_practicing'
  if (
    t.mode === 'first_or_retry' &&
    ((isMismatch && STALE_REASONS.has(r.reason ?? '')) || notPracticing)
  ) {
    // G5: the screen was a step behind
    return {
      kind: 'glitch',
      glitch: {
        kind: 'stale_screen',
        detail: {
          ...tryFieldsOf(t),
          reason: notPracticing ? 'not_practicing' : r.reason,
          expectedItemId: r.expectedSlotId ?? null,
          serverFlowState: r.plan?.flowState ?? null,
          screenFlowState: ctx.screenFlowState,
          ...ctx.context,
        },
      },
      note: { copy: 'N3', placement: 'top' },
    }
  }
  if (t.mode === 'do_over' && isMismatch && DO_OVER_REASONS.has(r.reason ?? '')) {
    // G6: a do-over the server refused
    return {
      kind: 'glitch',
      glitch: {
        kind: 'do_over_refused',
        detail: { ...tryFieldsOf(t), reason: r.reason, ...ctx.context },
      },
      note: { copy: 'N4', placement: 'under' },
    }
  }
  // G7: anything else terminal
  return {
    kind: 'glitch',
    glitch: {
      kind: 'save_rejected',
      detail: {
        ...tryFieldsOf(t),
        status: typeof r.status === 'number' ? r.status : 0,
        code: typeof r.code === 'string' ? r.code.slice(0, 256) : null,
        ...ctx.context,
      },
    },
    note: { copy: 'N5', placement: 'under' },
  }
}

/** The glitch route's body for a row. */
export function glitchBodyOf(
  ref: string,
  glitch: GlitchRecord,
  clientAt: number,
  clientBuild: string | null
): GlitchBody {
  return { ref, kind: glitch.kind, clientAt, clientBuild, detail: glitch.detail }
}
