'use client'

/**
 * The session shell (practice-kinds plan §4 K5a-3b): the practice screen for
 * any kind, which it reads by the part on screen through
 * `parts/browser-registry.ts` and never names. Replaces `ActiveSession.tsx`
 * behaviour-identical: the same screens, timings, data attributes and wire.
 *
 * The shell owns the try lifecycle (`useTryLifecycle`), the submit path and
 * its feedback (decided here, once, and paced at 500 ms right / 1500 ms
 * wrong), where the screen goes after a try (from the plan the write returned,
 * K5a-3a), the do-over (`ActiveRedo`), browse, the broadcast skeleton, resync,
 * pause (the kid's, the teacher's, the kind's own) with its modal, and the
 * round interlude. The kind's item view (`ItemView`, the shell's child, so a
 * kind's entry hook runs its effects before the lifecycle's, A18(2)) draws the
 * item and takes the answer.
 */

import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTheme } from '@/contexts/ThemeContext'
import type { SessionPlan, SlotResult } from '@/db/schema/session-plans'
import type { ReceivedAbacusControl } from '@/hooks/useSessionBroadcast'
import {
  browserKindOf,
  cursorDotsIndexOf,
  itemNumberOf,
} from '@/lib/curriculum/parts/browser-registry'
import { nextChosenAfterTry, partItemAfter, partItemOf } from '@/lib/curriculum/parts/registry'
import { mintGlitchRef } from '@/lib/glitch-ref'
import { css } from '../../../../styled-system/css'
import { BrowseModeView } from '../BrowseModeView'
import { presentationOfPart, stallTestMsOf, type TryTiming } from '../focus-light/lightOf'
import { RewardSparkle } from '../focus-light/RewardSparkle'
import {
  answerInProgressOf,
  type FocusLightState,
  useFocusLight,
} from '../focus-light/useFocusLight'
import { useAnswerPadBinding } from '../input/answerPadBinding'
import { SessionPausedModal } from '../SessionPausedModal'
import {
  chooseAdvanceTarget,
  chooseRedoReturnTarget,
  type ProjectedTry,
  projectShownItem,
  type RedoWriteOutcome,
} from './advance'
import { GlitchHoldLine, GlitchNote } from './GlitchNote'
import {
  correctionGlitch,
  correctionNoteCopy,
  type GlitchRecord,
  glitchContextNow,
} from './glitches'
import type { PendingTry } from './outbox'
import type {
  AnswerChannel,
  AnySessionKind,
  ItemViewHandle,
  RecordReply,
  ShownItem,
  SkipRequest,
  SubmitRequest,
  TimeoutRequest,
  TryFeedback,
  TryRecord,
} from './sessionKind'
import type {
  ActiveRedo,
  AttemptTimingData,
  BroadcastItem,
  BroadcastState,
  PauseInfo,
  RecordRedoParams,
  StudentInfo,
} from './types'
import type { ShownNote } from './useOutboxState'
import {
  acceptsInput,
  getActivePhase,
  type TryClock,
  tryResponseTime,
  useTryLifecycle,
  useTryPhaseState,
} from './useTryLifecycle'

export interface SessionShellProps {
  plan: SessionPlan
  /** A screen of the page's covers the item (the part transition): the item is not showing */
  covered?: boolean
  /** Historical results from prior completed sessions for threshold calculation */
  historicalResults?: SlotResult[]
  /** Student info for display in pause modal */
  student: StudentInfo
  /**
   * Called when a problem is answered: the try enters the outbox. Resolves to
   * the server's reply (the plan after it and the stored verdict, A23.5) once
   * it lands, or null when the outbox dropped it (the page resyncs once no
   * try is pending)
   */
  onAnswer: (result: TryRecord) => Promise<RecordReply | null>
  /** Called when session is ended early */
  onEndEarly: (reason?: string) => void
  /** Called when session is paused (with info about why) - for external HUD updates */
  onPause?: (pauseInfo: PauseInfo) => void
  /** Called when session is resumed - for external HUD updates */
  onResume?: () => void
  /** Called with timing data when it changes (for external timing display) */
  onTimingUpdate?: (timing: AttemptTimingData | null) => void
  /** Called with broadcast state when it changes (for session observation) */
  onBroadcastStateChange?: (state: BroadcastState | null) => void
  /** Whether browse mode is active (controlled externally via toggle in PracticeSubNav) */
  isBrowseMode?: boolean
  /** Controlled browse index (linear problem index) */
  browseIndex?: number
  /** Called when browse index changes (for external navigation from progress indicator) */
  onBrowseIndexChange?: (index: number) => void
  /** Teacher abacus control received from observing teacher */
  teacherControl?: ReceivedAbacusControl | null
  /** Called after teacher control has been handled (to clear the state) */
  onTeacherControlHandled?: () => void
  /** Teacher-initiated pause request (from observing teacher) */
  teacherPauseRequest?: { message?: string } | null
  /** Called after teacher pause has been handled (to clear the state) */
  onTeacherPauseHandled?: () => void
  /** Teacher-initiated resume request (from observing teacher) */
  teacherResumeRequest?: boolean
  /** Called after teacher resume has been handled (to clear the state) */
  onTeacherResumeHandled?: () => void
  /** Manual pause request from parent (HUD pause button) */
  manualPauseRequest?: boolean
  /** Called after manual pause has been handled (to clear the state) */
  onManualPauseHandled?: () => void
  /** Redo state - when set, show a redo problem instead of current session problem */
  redoState?: ActiveRedo | null
  /** Called to record a redo result (separate from onAnswer since it doesn't advance position) */
  onRecordRedo?: (params: RecordRedoParams) => Promise<RecordReply | null>
  /** Called when the redo is complete or cancelled */
  onRedoComplete?: () => void
  /** Called to cancel the redo without recording */
  onCancelRedo?: () => void
  /** Called when a result is edited in browse mode (to trigger refetch) */
  onResultEdited?: () => void
  /** When true, show the debug overlay with submit buttons */
  debug?: boolean
  /**
   * Bumped by the parent after a server write failed and the plan was
   * refetched: re-show the server's current problem even if its key is the
   * one already on screen.
   */
  resyncRequest?: number
  /**
   * The outbox's tries in submit order (landed in this tab, then pending,
   * A23.4): the screen shows the plan's item moved past the ones the plan
   * does not show yet (`projectShownItem`)
   */
  pendingTries?: readonly ProjectedTry[]
  /** The outbox's head has waited past T2: a held step shows the hold line (G4) */
  outboxDelayed?: boolean
  /** Record a glitch row (G1/G2) behind the try it is about; resolves true once stored */
  onGlitch?: (ref: string, glitch: GlitchRecord) => Promise<boolean>
  /** A note the page raised (a dropped write, A23.1 G5–G7); the newest note shows */
  notice?: ShownNote | null
  /** The focus light's level and stall cue (A45), drawn by the page on the practice shell */
  onFocusLight?: (state: FocusLightState) => void
}

const NO_TRIES: readonly ProjectedTry[] = []

/** Time-ups in a row that pause the session: nobody is at the part */
export const UNATTENDED_TIMEOUTS = 3

/** What a settle needs of the try it settles */
interface SettleContext {
  /** The lifecycle's attempt (its `tryId` names the phase's try) */
  attemptTryId: string
  /** The try as the outbox holds it (the glitch row names it) */
  pending: PendingTry
  shownCorrect: boolean
  submittedAt: number
  request?: Pick<SubmitRequest<unknown>, 'onSettled'>
}

/**
 * The screen while a step the server decides waits for its save, on a page
 * that opened with it pending (a reload, A23.4): the hold line, and the pill
 * in the student row. The next item loads when the reply lands.
 */
function SessionHold() {
  const { resolvedTheme } = useTheme()
  return (
    <div
      data-component="active-session"
      data-status="holding"
      className={css({
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '300px',
      })}
    >
      <GlitchHoldLine isDark={resolvedTheme === 'dark'} />
    </div>
  )
}

/** The screen while there is no item to show (a load, or a part of a kind this image lacks). */
function SessionLoading() {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  return (
    <div
      data-component="active-session"
      data-status="loading"
      className={css({
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '300px',
      })}
    >
      <div
        className={css({
          fontSize: '1.25rem',
          color: isDark ? 'gray.400' : 'gray.500',
        })}
      >
        Loading next problem...
      </div>
    </div>
  )
}

/**
 * The practice screen. Its kind is the current part's (past the last part,
 * the last part's: the page leaves for the summary); a part of a kind this
 * image does not know shows loading.
 */
export function SessionShell(props: SessionShellProps) {
  const { plan } = props
  const kind = browserKindOf(plan.parts[plan.currentPartIndex] ?? plan.parts[plan.parts.length - 1])
  if (!kind) return <SessionLoading />
  return <KindSession key={kind.id} kind={kind} {...props} />
}

function KindSession({
  kind,
  plan,
  covered = false,
  historicalResults,
  student,
  onAnswer,
  onEndEarly,
  onPause,
  onResume,
  onTimingUpdate,
  onBroadcastStateChange,
  isBrowseMode: isBrowseModeProp = false,
  browseIndex: browseIndexProp,
  onBrowseIndexChange,
  teacherControl,
  onTeacherControlHandled,
  teacherPauseRequest,
  onTeacherPauseHandled,
  teacherResumeRequest,
  onTeacherResumeHandled,
  manualPauseRequest,
  onManualPauseHandled,
  redoState,
  onRecordRedo,
  onRedoComplete,
  onCancelRedo,
  onResultEdited,
  debug = false,
  resyncRequest = 0,
  pendingTries = NO_TRIES,
  outboxDelayed = false,
  onGlitch,
  notice = null,
  onFocusLight,
}: SessionShellProps & { kind: AnySessionKind }) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'

  // The item the screen shows: the plan's (the kind's expectedItem over the
  // part's state, through the registry; it accounts for retry rounds), moved
  // past the first-round tries the outbox has not landed yet, the way the
  // optimistic advance moved the screen (A23.4, A25). A reply's plan then
  // lands on the key already on screen.
  const projection = useMemo(() => projectShownItem(plan, pendingTries), [plan, pendingTries])
  const shown = projection.shown
  const shownTryItem = useMemo(
    () => (shown ? kind.tryItemOf(shown, { doOver: false }) : null),
    [shown, kind]
  )

  /** The try item of a target the advance chose; null hands off to the plan. */
  const tryItemOfTarget = useCallback(
    (target: ShownItem | null) => (target ? kind.tryItemOf(target, { doOver: false }) : null),
    [kind]
  )

  // ============================================================================
  // SINGLE SOURCE OF TRUTH: Which item should be displayed right now
  // ============================================================================
  // Derived from redoState + plan. The lifecycle reacts to changes in
  // activeItem.key to load new items, so redo state and the phase's attempt
  // never need syncing.
  const doOverTryItem = useMemo(() => {
    if (!redoState?.isActive) return null
    const part = plan.parts[redoState.partIndex]
    const item = part ? partItemOf(part, redoState.itemId) : null
    if (item === null) return null
    return kind.tryItemOf(
      { partIndex: redoState.partIndex, itemId: redoState.itemId, round: 0, item },
      { doOver: true }
    )
  }, [redoState, plan.parts, kind])

  const activeItem = useMemo(() => {
    // Redo mode takes priority - user clicked on an item to redo
    if (redoState?.isActive && doOverTryItem) {
      return { ...doOverTryItem, key: `redo-${redoState.partIndex}-${redoState.itemId}` }
    }
    // Normal mode: the item the plan shows (its round included)
    if (shown && shownTryItem) {
      return { ...shownTryItem, key: `normal-${shown.partIndex}-${shown.itemId}-${shown.round}` }
    }
    return null
  }, [redoState, doOverTryItem, shown, shownTryItem])

  // The try's phase, hydrated with the plan's item (for SSR), driven by the
  // lifecycle here and by the kind's entry hook in its view
  const state = useTryPhaseState(shownTryItem ?? undefined, kind.tryItems)
  const lifecycle = useTryLifecycle(state, { activeItem, kind: kind.tryItems })
  const {
    phase,
    attempt,
    outgoingAttempt,
    isPaused,
    load,
    startSubmit,
    completeSubmit,
    settleSubmit,
    startTransition,
    clearToLoading,
    pause,
    resume,
  } = lifecycle

  // What the shell calls on the kind's view, and the slide it asks of it
  const viewHandle = useRef<ItemViewHandle | null>(null)
  const slidePending = useRef(false)

  // The outbox drained after a drop and the server's plan is applied
  // (resyncRequest bumped). An item taking input stays as it is: a changed
  // key was loaded by the lifecycle, and the same key keeps the digits typed
  // (A25 (24)). Any other phase (a held try's feedback) is dropped and the
  // server's current problem loaded; loading re-reads activeItem even when
  // its key has not changed.
  const handledResyncRef = useRef(resyncRequest)
  useEffect(() => {
    if (resyncRequest === handledResyncRef.current) return
    handledResyncRef.current = resyncRequest
    if (acceptsInput(getActivePhase(phase))) return
    clearToLoading()
  }, [resyncRequest, clearToLoading, phase])

  // Notify parent of timing data changes for external timing display
  useEffect(() => {
    if (onTimingUpdate) {
      if (attempt) {
        onTimingUpdate({
          startTime: attempt.startTime,
          accumulatedPauseMs: attempt.accumulatedPauseMs,
        })
      } else {
        onTimingUpdate(null)
      }
    }
  }, [onTimingUpdate, attempt?.startTime, attempt?.accumulatedPauseMs])

  // The last try's feedback, captured at submit so it is stable even if the
  // plan advances, and settled when the reply is in (A23.5)
  const [feedback, setFeedback] = useState<TryFeedback | null>(null)

  // The note on screen (A23.1): the shell's own (G1/G2), or the page's (a
  // dropped write); the newest shows, and the next submit clears it
  const [note, setNote] = useState<ShownNote | null>(null)
  useEffect(() => {
    if (notice) setNote(notice)
    // Adopt each new notice once, by its reference
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notice?.ref])
  useEffect(() => {
    if (!notice) return
    setNote((shownNote) =>
      shownNote?.ref === notice.ref && shownNote.saveState !== notice.saveState
        ? { ...shownNote, saveState: notice.saveState }
        : shownNote
    )
  }, [notice])

  // A step the server decides is waiting for its write (G4)
  const [holding, setHolding] = useState(false)

  // The advance armed after a try's feedback: an optimistic try's reply that
  // disagrees before it fires re-arms it (A23.5). Cleared on unmount. One that
  // comes due while the session is paused is held (its timer null) and runs on
  // the resume: the lifecycle takes no step from a paused phase, so run then
  // it would strand the feedback, or drop the pause, behind the paused screen.
  const pausedRef = useRef(false)
  pausedRef.current = isPaused
  const advanceRef = useRef<{
    tryId: string
    timer: ReturnType<typeof setTimeout> | null
    run: () => void
  } | null>(null)
  const armAdvance = useCallback((tryId: string, run: () => void, ms: number) => {
    const armed = { tryId, timer: null as ReturnType<typeof setTimeout> | null, run }
    armed.timer = setTimeout(() => {
      if (pausedRef.current && advanceRef.current === armed) {
        armed.timer = null
        return
      }
      if (advanceRef.current === armed) advanceRef.current = null
      run()
    }, ms)
    advanceRef.current = armed
  }, [])
  /** Run the advance held through a pause (after the resume) */
  const runHeldAdvance = useCallback(() => {
    const held = advanceRef.current
    if (!held || held.timer !== null) return
    advanceRef.current = null
    held.run()
  }, [])
  useEffect(
    () => () => {
      if (advanceRef.current?.timer) clearTimeout(advanceRef.current.timer)
      advanceRef.current = null
    },
    []
  )

  // The item last broadcast as on screen: the item sliding off during a
  // transition is that item, with its own round and do-over flag (the redo
  // state may already be cleared by then)
  const lastBroadcastRef = useRef<{ item: BroadcastItem; attempt: TryClock } | null>(null)

  // Notify parent of broadcast state changes for session observation: the
  // shell decides the phase, the verdict and the item; the kind fills in
  // what is on screen
  // The note and the hold line, mirrored for the watcher (K5b, A23.10 Q3)
  const watchedNote = note
    ? {
        copy: note.copy,
        ref: note.ref,
        placement: note.placement,
        saveState: note.saveState,
        ...(note.itemNumber != null ? { itemNumber: note.itemNumber } : {}),
      }
    : null
  // A page that opened with a held step pending (a reload, A23.4) holds on
  // the hold line until it lands; a live hold keeps its feedback on screen
  const holdOnOpen =
    projection.held !== null &&
    !holding &&
    !(redoState?.isActive ?? false) &&
    (phase.phase === 'inputting' || phase.phase === 'loading')
  // The watcher sees the hold line whenever the kid's screen draws it
  const watchedHold = (holding && outboxDelayed) || (holdOnOpen && !isBrowseModeProp)
  const noteKey = note
    ? `${note.copy}:${note.ref}:${note.placement}:${note.saveState}:${note.itemNumber ?? ''}`
    : ''

  useEffect(() => {
    if (!onBroadcastStateChange) return

    const doOver = redoState?.isActive ?? false
    const mirror = { note: watchedNote, holding: watchedHold }

    // During transitioning, we show the outgoing (answered) item, not the incoming one
    if (phase.phase === 'transitioning' && outgoingAttempt) {
      onBroadcastStateChange({
        ...kind.outgoingBroadcastOf(plan.parts, outgoingAttempt, lastBroadcastRef.current, {
          doOver,
          startedAt: attempt?.startTime ?? Date.now(),
        }),
        ...mirror,
      })
      return
    }

    if (!attempt) {
      onBroadcastStateChange(null)
      return
    }

    // The item on screen (its own part, item and round), not the plan's cursor
    const position = kind.positionOf(plan.parts, attempt)
    const item: BroadcastItem = {
      partIndex: position.partIndex,
      itemId: position.itemId,
      doOver,
      round: position.round,
    }
    lastBroadcastRef.current = { item, attempt }
    onBroadcastStateChange({
      ...kind.broadcastOf(plan.parts, attempt, {
        // The verdict is only known in the feedback phase (the phase's, not recomputed)
        phase:
          phase.phase === 'showingFeedback'
            ? 'feedback'
            : (kind.broadcastPhaseOf(phase.phase) ?? 'problem'),
        // The settled verdict once the reply is in (A23.5)
        isCorrect:
          phase.phase === 'showingFeedback'
            ? (feedback?.tryId === attempt.tryId && feedback?.settled
                ? feedback.settled.verdict
                : phase.result) === 'correct'
            : null,
        startedAt: attempt.startTime,
        item,
      }),
      ...mirror,
    })
    // `watchedNote` is read by its key; a new object each render is no change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    onBroadcastStateChange,
    attempt,
    phase,
    outgoingAttempt,
    plan.parts,
    redoState?.isActive,
    kind,
    feedback,
    noteKey,
    watchedHold,
  ])

  // Track pause info for displaying in the modal (single source of truth)
  const [pauseInfo, setPauseInfo] = useState<PauseInfo | undefined>(undefined)

  // The kind's own pause (arithmetic's auto-pause)
  const pauseFor = useCallback(
    (info: PauseInfo) => {
      setPauseInfo(info)
      pause()
      onPause?.(info)
    },
    [pause, onPause]
  )

  // Handle teacher-initiated pause requests
  // Use a ref to track if we've handled this request to prevent duplicate handling
  const handledPauseRef = useRef(false)
  useEffect(() => {
    if (!teacherPauseRequest) {
      handledPauseRef.current = false
      return
    }
    if (handledPauseRef.current) return
    handledPauseRef.current = true

    // Pause the session with teacher reason
    const newPauseInfo: PauseInfo = {
      pausedAt: new Date(),
      reason: 'teacher',
      teacherMessage: teacherPauseRequest.message,
    }
    setPauseInfo(newPauseInfo)
    pause()
    onPause?.(newPauseInfo)

    // Clear the request after handling
    onTeacherPauseHandled?.()
  }, [teacherPauseRequest, pause, onPause, onTeacherPauseHandled])

  // Handle teacher-initiated resume requests
  // Use a ref to track if we've handled this request to prevent duplicate handling
  const handledResumeRef = useRef(false)
  useEffect(() => {
    if (!teacherResumeRequest) {
      handledResumeRef.current = false
      return
    }
    if (handledResumeRef.current) return
    handledResumeRef.current = true

    // Resume the session (the kind's view hears it first)
    setPauseInfo(undefined)
    viewHandle.current?.onResumed()
    resume()
    runHeldAdvance()
    onResume?.()

    // Clear the request after handling
    onTeacherResumeHandled?.()
  }, [teacherResumeRequest, resume, runHeldAdvance, onResume, onTeacherResumeHandled])

  // Handle manual pause requests from parent (HUD pause button)
  const handledManualPauseRef = useRef(false)
  useEffect(() => {
    if (!manualPauseRequest) {
      handledManualPauseRef.current = false
      return
    }
    if (handledManualPauseRef.current) return
    handledManualPauseRef.current = true

    // Pause the session with manual reason
    const newPauseInfo: PauseInfo = {
      pausedAt: new Date(),
      reason: 'manual',
    }
    setPauseInfo(newPauseInfo)
    pause()
    onPause?.(newPauseInfo)

    // Clear the request after handling
    onManualPauseHandled?.()
  }, [manualPauseRequest, pause, onPause, onManualPauseHandled])

  const handleResume = useCallback(() => {
    setPauseInfo(undefined)
    viewHandle.current?.onResumed()
    resume()
    runHeldAdvance()
    onResume?.()
  }, [resume, runHeldAdvance, onResume])

  // ==========================================================================
  // A try's feedback is decided here and only here (practice-kinds K5a-3b; the
  // kind's view draws it, K5a-3c reconciles it to the server's verdict): the
  // verdict (the kind's optimistic check, A11) and whether the answer shows
  // with it. The answer shows with a right answer, a skip, and a wrong try with
  // no retry round left in its part (`kind.roundsOf`, the fact the server's
  // queue reads); never with a do-over's wrong try in a part with rounds —
  // the kid chose to retry voluntarily and shouldn't get a free look at the
  // answer (its round is 0).
  // ==========================================================================
  const answerShowsAfter = useCallback(
    (partIndex: number, round: number) => {
      const part = plan.parts[partIndex]
      return part !== undefined && round >= kind.roundsOf(part)
    },
    [kind, plan.parts]
  )
  const decideFeedback = useCallback(
    ({
      isCorrect,
      partIndex,
      round,
      skipped,
      tryId,
    }: {
      isCorrect: boolean
      partIndex: number
      round: number
      skipped: boolean
      tryId: string
    }) =>
      setFeedback({
        verdict: isCorrect ? 'correct' : 'incorrect',
        showAnswer: skipped || isCorrect || answerShowsAfter(partIndex, round),
        tryId,
        settled: null,
      }),
    [answerShowsAfter]
  )

  // ==========================================================================
  // ...and settled here and only here (A23.5): the reply's stored verdict.
  // When it agrees, nothing on screen changes. When it differs, the feedback,
  // the lifecycle's result (the ✓/✕, the answer box, the slide-off) and the
  // answer shown follow the stored verdict, a note says so, and a
  // `verdict_corrected` row is queued behind the try.
  // ==========================================================================
  const settleFeedback = useCallback(
    (
      reply: RecordReply | null,
      ctx: SettleContext,
      slidBeforeReply: boolean
    ): { stored: boolean; agreed: boolean } | null => {
      const settledTry = reply?.try && reply.try.tryId === ctx.pending.tryId ? reply.try : null
      ctx.request?.onSettled?.(settledTry ? settledTry.isCorrect : null)
      if (!settledTry) return null
      const stored = settledTry.isCorrect
      const verdict = stored ? 'correct' : 'incorrect'
      if (stored === ctx.shownCorrect) {
        setFeedback((f) =>
          f?.tryId === ctx.attemptTryId ? { ...f, settled: { verdict, agreed: true } } : f
        )
        return { stored, agreed: true }
      }
      const ref = mintGlitchRef()
      setFeedback((f) =>
        f?.tryId === ctx.attemptTryId
          ? {
              ...f,
              verdict,
              showAnswer:
                ctx.pending.skipped ||
                stored ||
                answerShowsAfter(ctx.pending.partIndex, ctx.pending.round),
              settled: { verdict, agreed: false, ref },
            }
          : f
      )
      settleSubmit(ctx.attemptTryId, verdict)
      // Late (the screen has moved on), the note names the problem it
      // corrects (N1L, N2L); on time it is the try's own problem's note
      const itemNumber = slidBeforeReply
        ? itemNumberOf(plan, ctx.pending.partIndex, ctx.pending.itemId)
        : null
      setNote({
        copy: correctionNoteCopy(ctx.shownCorrect),
        placement: 'under',
        ref,
        saveState: 'saving',
        ...(itemNumber != null ? { itemNumber } : {}),
      })
      const glitch = correctionGlitch({
        try: ctx.pending,
        shown: ctx.shownCorrect,
        stored,
        submittedAt: ctx.submittedAt,
        repliedAt: Date.now(),
        slidBeforeReply,
        context: glitchContextNow(pendingTries.length),
      })
      void (onGlitch ? onGlitch(ref, glitch) : Promise.resolve(false)).then((saved) =>
        setNote((n) => (n?.ref === ref ? { ...n, saveState: saved ? 'saved' : 'failed' } : n))
      )
      return { stored, agreed: false }
    },
    [plan, answerShowsAfter, settleSubmit, onGlitch, pendingTries.length]
  )

  // Round interlude state - the screen between retry rounds
  const [isInInterlude, setIsInInterlude] = useState(false)
  const [interlude, setInterlude] = useState<{ round: number; itemCount: number } | null>(null)
  // Track previous round to detect round changes
  const prevRoundRef = useRef<number>(0)

  // Browse mode state - isBrowseMode is controlled via props
  // browseIndex can be controlled (browseIndexProp + onBrowseIndexChange) or internal
  const [internalBrowseIndex, setInternalBrowseIndex] = useState(0)

  // Determine if browse index is controlled
  const isControlledBrowseIndex = browseIndexProp !== undefined
  const browseIndex = isControlledBrowseIndex ? browseIndexProp : internalBrowseIndex

  // Unified setter that handles both controlled and uncontrolled modes
  const setBrowseIndex = useCallback(
    (index: number | ((prev: number) => number)) => {
      const newIndex = typeof index === 'function' ? index(browseIndex) : index
      if (isControlledBrowseIndex) {
        onBrowseIndexChange?.(newIndex)
      } else {
        setInternalBrowseIndex(newIndex)
      }
    },
    [browseIndex, isControlledBrowseIndex, onBrowseIndexChange]
  )

  // Compute current practice position as a linear index
  // (the dots' coordinate, from the server's plan through the registry)
  const currentPracticeLinearIndex = useMemo(() => cursorDotsIndexOf(plan), [plan])

  // When entering browse mode, initialize browseIndex to current problem
  const prevBrowseModeProp = useRef(isBrowseModeProp)
  useEffect(() => {
    if (isBrowseModeProp && !prevBrowseModeProp.current) {
      // Just entered browse mode - set to current practice position
      setBrowseIndex(currentPracticeLinearIndex)
    }
    prevBrowseModeProp.current = isBrowseModeProp
  }, [isBrowseModeProp, currentPracticeLinearIndex, setBrowseIndex])

  // Redo mode: the item being redone, by its id
  const isInRedoMode = redoState?.isActive ?? false
  // Whether the original redo item was correct (for display)
  const redoOriginalWasCorrect = redoState?.originalResult?.isCorrect ?? false

  // Session completion is the page's: it leaves for the summary when the
  // server's plan has ended (Phase 5b removed this screen's own check of the
  // part index running past the last part)

  // Detect round transitions and show the kind's interlude
  const shownRound = shownTryItem && shown ? shown.round : 0
  useEffect(() => {
    const currentRound = shownRound
    const prevRound = prevRoundRef.current

    // If we just entered a new retry round (round increased from 0 to 1, or 1 to 2)
    if (currentRound > prevRound && currentRound > 0 && shownTryItem) {
      // Get the count of items in this round (the kind's view of the part)
      const itemCount = kind.roundSizeOf(plan, plan.currentPartIndex)

      if (itemCount > 0) {
        setInterlude({ round: currentRound, itemCount })
        setIsInInterlude(true)
      }
    }

    prevRoundRef.current = currentRound
  }, [shownRound, shownTryItem, plan, kind])

  // Handle interlude completion
  const handleInterludeComplete = useCallback(() => {
    setIsInInterlude(false)
    setInterlude(null)
  }, [])

  // The do-over on screen as of the latest render, read when the feedback
  // delay ends: a dot tapped while the feedback showed sets it (set during
  // render, like the lifecycle's kind ref; it holds the kid's latest tap,
  // not a plan the screen waits for)
  const latestRedoRef = useRef(redoState)
  latestRedoRef.current = redoState

  /**
   * Whether a do-over other than `answered` (the one just answered, if the
   * try was one) became active while the feedback showed: then it takes the
   * screen, as the lifecycle's active item, and the advance yields to it.
   */
  const doOverTappedSince = useCallback((answered: ActiveRedo | null) => {
    const now = latestRedoRef.current
    if (!now?.isActive) return false
    return !answered || now.partIndex !== answered.partIndex || now.itemId !== answered.itemId
  }, [])

  // Where a try goes after its feedback: slide to the next item, or, with
  // none, hand off to the session state (load whatever the plan shows). A
  // do-over tapped meanwhile wins: hand off, and the lifecycle loads it.
  const enactAdvance = useCallback(
    (next: unknown | null, answered: ActiveRedo | null) => {
      if (doOverTappedSince(answered)) {
        clearToLoading()
        return
      }
      if (next) {
        slidePending.current = true
        startTransition(() => next)
        return
      }
      clearToLoading()
    },
    [startTransition, clearToLoading, doOverTappedSince]
  )

  /** A try as the outbox holds it, for the glitch rows (kind-blind: the answer as sent) */
  const pendingOf = useCallback(
    (
      position: { partIndex: number; itemId: string; round: number },
      tryId: string,
      mode: PendingTry['mode'],
      answer: unknown,
      skipped: boolean
    ): PendingTry => ({
      tryId,
      partIndex: position.partIndex,
      itemId: position.itemId,
      round: mode === 'do_over' ? 0 : position.round,
      mode,
      skipped,
      answer: typeof answer === 'number' || typeof answer === 'string' ? answer : null,
    }),
    []
  )

  // The focus light (A45): the level from the plan's saved tries and the
  // screen's verdicts, the live stall, the stall cue and the reward. A cue
  // waits for an item that is showing and taking answers: the pad live (a
  // paced kind's sequence done, no help open in the kinds whose help closes
  // the pad), an input phase other than arithmetic's help, nothing held
  const pad = useAnswerPadBinding()
  // (a kind's own entry phases, such as arithmetic's help, are strings the shell does not type)
  const activePhaseNow: string = getActivePhase(phase).phase
  const itemShowing =
    activeItem !== null &&
    !(!plan.parts[plan.currentPartIndex] || !attempt || isBrowseModeProp || holdOnOpen) &&
    !covered &&
    !isInInterlude &&
    !isPaused
  const lightCurrent = useMemo(
    () =>
      attempt
        ? {
            tryId: attempt.tryId,
            startTime: attempt.startTime,
            accumulatedPauseMs: attempt.accumulatedPauseMs,
            presentation: presentationOfPart(
              plan.parts[kind.positionOf(plan.parts, attempt).partIndex]
            ),
          }
        : null,
    [attempt, plan.parts, kind]
  )
  // The answer in progress, as the observer's broadcast has it (every kind
  // broadcasts one; it changes however the answer was set: a key, a tap,
  // the camera reader, the remote control)
  const answerInProgress = useMemo(
    () =>
      attempt
        ? answerInProgressOf(
            kind.broadcastOf(plan.parts, attempt, {
              phase: 'problem',
              isCorrect: null,
              startedAt: attempt.startTime,
              item: { partIndex: 0, itemId: '', doOver: false, round: 0 },
            })
          )
        : null,
    [attempt, plan.parts, kind]
  )
  const focus = useFocusLight({
    parts: plan.parts,
    results: plan.results,
    outboxTries: pendingTries,
    current: lightCurrent,
    cueAllowed:
      itemShowing &&
      pad.enabled &&
      acceptsInput({ phase: activePhaseNow }) &&
      activePhaseNow !== 'helpMode' &&
      !holding,
    paused: isPaused,
    helpOpen: activePhaseNow === 'helpMode',
    answer: answerInProgress,
    onChange: onFocusLight,
  })
  const { onVerdict: lightVerdict } = focus
  /** A try as the light reads it: its time, help and presentation */
  const lightTryOf = useCallback(
    (
      result: TryTiming & { tryId: string; isCorrect: boolean; hadHelp?: boolean },
      partIndex: number
    ) => {
      // The same fields the saved try will have (an idle cap's raw time)
      const stallTestMs = stallTestMsOf(result)
      return {
        tryId: result.tryId,
        isCorrect: result.isCorrect,
        responseTimeMs: result.responseTimeMs,
        ...(stallTestMs !== undefined ? { stallTestMs } : {}),
        hadHelp: result.hadHelp === true,
        presentation: presentationOfPart(plan.parts[partIndex]),
      }
    },
    [plan.parts]
  )

  // The submit path: the verdict on screen, the write, and where the screen
  // goes after the feedback. A time-up (K9) takes it too, as a wrong try
  // with no answer and outcome `timeout`
  const answerTry = useCallback(
    async (
      attemptData: TryClock,
      request: SubmitRequest<unknown>,
      outcome: 'answered' | 'timeout'
    ) => {
      // Transition to submitting phase; the last note goes with the last try
      startSubmit()
      setNote(null)
      const submittedAt = Date.now()

      // Subtract accumulated pause time to get actual response time, then apply
      // the capture-time timing guard (#156) at the kind's cap
      const timing = tryResponseTime(attemptData, request.capMs)
      const isCorrect = outcome === 'answered' && kind.check(attemptData, request.answer)
      // The item and round on screen, not the plan's (which can lag)
      const answered = kind.positionOf(plan.parts, attemptData)
      const redoReturnTargetAtSubmit = shown

      decideFeedback({
        isCorrect,
        partIndex: answered.partIndex,
        round: answered.round,
        skipped: false,
        tryId: attemptData.tryId,
      })
      request.onVerdict(isCorrect)

      // Record the result
      const recorded = request.resultOf({
        isCorrect,
        timing,
        hiddenTimeExcludedMs: attemptData.accumulatedHiddenMs || undefined,
      })
      const result = outcome === 'timeout' ? { ...recorded, outcome } : recorded

      const isDoOver = isInRedoMode && !!redoState
      // The light and the reward come with the feedback as it shows, with the
      // verdict it shows (a do-over joins the light once saved): at once for
      // an optimistic try, after the server's reply for a held one
      const lightOn = (shownCorrect: boolean) =>
        lightVerdict(
          shownCorrect,
          isDoOver ? null : lightTryOf({ ...result, isCorrect: shownCorrect }, answered.partIndex)
        )
      const settleContext: SettleContext = {
        attemptTryId: attemptData.tryId,
        pending: pendingOf(
          isDoOver && redoState
            ? { partIndex: redoState.partIndex, itemId: redoState.itemId, round: 0 }
            : answered,
          result.tryId,
          isDoOver ? 'do_over' : 'first_or_retry',
          outcome === 'answered' ? request.answer : null,
          false
        ),
        shownCorrect: isCorrect,
        submittedAt,
        request,
      }

      // After the feedback (UI pacing), advance; a dot tapped during the
      // feedback is a new do-over, and it stays
      const advanceAfterFeedback = (next: unknown | null) => () => {
        const tapped = doOverTappedSince(isDoOver ? redoState : null)
        enactAdvance(next, isDoOver ? redoState : null)
        if (isDoOver && !tapped) {
          onRedoComplete?.()
        }
      }

      // Where the screen goes after the feedback, decided once the write that
      // decides it is in hand: from the plan at submit for a first-round try mid-
      // part, else from the plan the write returned, through the same pure call
      // the server made (the kind's expectedItem over the part's state). Never
      // from a ref, a render or a timer (practice-kinds §6.14, §7 Q1).
      if (isDoOver && redoState) {
        // Every do-over is recorded. The server stamps its round and weight; a
        // do-over of an item already answered correctly is practice-only
        // (weight 0, no effect on mastery, the score or the dot).
        let redoOutcome: RedoWriteOutcome = { recorded: false }
        let shownResult = isCorrect
        const write = onRecordRedo
          ? kind.doOverWriteOf({
              playerId: student.id,
              planId: plan.id,
              plan,
              redo: redoState,
              result,
              originalWasCorrect: redoOriginalWasCorrect,
            })
          : null
        if (onRecordRedo && write) {
          // The do-over names its item (Phase 5b). It can move the session on
          // (a redeemed retry round), so the return target comes from its
          // answer: a step the server decides, held until it lands (G4).
          setHolding(true)
          const reply = await onRecordRedo(write)
          setHolding(false)
          shownResult = settleFeedback(reply, settleContext, false)?.stored ?? isCorrect
          redoOutcome = { recorded: true, plan: reply?.plan ?? null }
        } else {
          request.onSettled?.(null)
        }
        const next = tryItemOfTarget(
          chooseRedoReturnTarget(plan, redoOutcome, redoReturnTargetAtSubmit)
        )
        lightOn(shownResult)
        completeSubmit(shownResult ? 'correct' : 'incorrect')
        armAdvance(attemptData.tryId, advanceAfterFeedback(next), shownResult ? 500 : 1500)
        return
      }

      const submission = { ...result, partIndex: answered.partIndex }
      const part = plan.parts[answered.partIndex]
      const following = answered.round === 0 && part ? partItemAfter(part, answered.itemId) : null
      const optimistic = following
        ? kind.tryItemOf(
            {
              partIndex: answered.partIndex,
              itemId: following.itemId,
              round: 0,
              item: following.item,
            },
            { doOver: false }
          )
        : null
      if (optimistic) {
        // Optimistic submit: a first-round try mid-part advances at once to
        // the part's next item, without waiting for the server; the outbox
        // sends it in order. Its reply settles the feedback when it comes: a
        // disagreeing reply before the slide re-arms the slide 1500 ms from
        // the reply (a wrong try's pacing); after it, the note stands under
        // the item now on screen (A23.5).
        const run = advanceAfterFeedback(optimistic)
        void onAnswer(submission).then((reply) => {
          const armed = advanceRef.current
          const beforeSlide = armed?.tryId === attemptData.tryId
          const settled = settleFeedback(reply, settleContext, !beforeSlide)
          if (settled && !settled.agreed && beforeSlide && armed) {
            if (armed.timer) clearTimeout(armed.timer)
            armAdvance(attemptData.tryId, armed.run, 1500)
          }
        })
        lightOn(isCorrect)
        completeSubmit(isCorrect ? 'correct' : 'incorrect')
        armAdvance(attemptData.tryId, run, isCorrect ? 500 : 1500)
        return
      }

      if (answered.round === 0 && part && nextChosenAfterTry(part)) {
        // A47 (review F7): the server chooses the part's next item when it
        // records the try. The feedback shows at once, as for any first-round
        // try; only the move waits for the reply, which has normally come by
        // the time the feedback has shown. A feedback time that runs out first
        // holds (the hold line) until the reply comes, then moves at once; a
        // disagreeing reply settles the feedback and moves 1500 ms from the
        // reply (a wrong try's pacing). The next item is the reply's plan's,
        // through the same pure call as the held path's (null when the outbox
        // dropped the write: the page resyncs).
        let reply: RecordReply | null = null
        let arrived = false
        const move = () =>
          advanceAfterFeedback(
            tryItemOfTarget(chooseAdvanceTarget(answered, reply?.plan ?? null))
          )()
        lightOn(isCorrect)
        completeSubmit(isCorrect ? 'correct' : 'incorrect')
        armAdvance(
          attemptData.tryId,
          () => (arrived ? move() : setHolding(true)),
          isCorrect ? 500 : 1500
        )
        reply = await onAnswer(submission)
        arrived = true
        const armed = advanceRef.current
        // The feedback's own time has not run out (or a pause holds it)
        const showing = armed?.tryId === attemptData.tryId ? armed : null
        const settled = settleFeedback(reply, settleContext, false)
        if (settled && !settled.agreed) {
          if (showing?.timer) clearTimeout(showing.timer)
          setHolding(false)
          armAdvance(attemptData.tryId, move, 1500)
        } else if (!showing) {
          setHolding(false)
          armAdvance(attemptData.tryId, move, 0)
        }
        return
      }

      // A retry round's next item, or what follows a part's last one, is the
      // server's to decide: hold for its reply (G4; null when the outbox
      // dropped the write: nothing is derived, and the page resyncs once no
      // try is pending). It settles before the feedback shows, so the
      // feedback and its pacing are the stored verdict's.
      setHolding(true)
      const reply = await onAnswer(submission)
      setHolding(false)
      const stored = settleFeedback(reply, settleContext, false)?.stored ?? isCorrect
      const next = tryItemOfTarget(chooseAdvanceTarget(answered, reply?.plan ?? null))
      lightOn(stored)
      completeSubmit(stored ? 'correct' : 'incorrect')
      armAdvance(attemptData.tryId, advanceAfterFeedback(next), stored ? 500 : 1500)
    },
    [
      kind,
      plan,
      shown,
      student.id,
      decideFeedback,
      settleFeedback,
      pendingOf,
      armAdvance,
      onAnswer,
      onRecordRedo,
      startSubmit,
      completeSubmit,
      enactAdvance,
      tryItemOfTarget,
      isInRedoMode,
      redoState,
      redoOriginalWasCorrect,
      onRedoComplete,
      doOverTappedSince,
      lightVerdict,
      lightTryOf,
    ]
  )

  // Time-ups in a row: a part nobody is at stops itself. The third in a row
  // pauses the session on the paused screen's own words (no rhythm stats: it
  // is the count, not a slow answer); any answer or skip starts the count
  // again, and so does the pause
  const timeoutsInARow = useRef(0)
  const submitTry = useCallback(
    (attemptData: TryClock, request: SubmitRequest<unknown>) => {
      timeoutsInARow.current = 0
      return answerTry(attemptData, request, 'answered')
    },
    [answerTry]
  )
  const timeoutTry = useCallback(
    (attemptData: TryClock, request: TimeoutRequest) => {
      const sent = answerTry(
        attemptData,
        {
          answer: null,
          capMs: request.capMs,
          onVerdict: () => {},
          onSettled: request.onSettled,
          resultOf: ({ timing, hiddenTimeExcludedMs }) =>
            request.resultOf({ timing, hiddenTimeExcludedMs }),
        },
        'timeout'
      )
      timeoutsInARow.current += 1
      if (timeoutsInARow.current >= UNATTENDED_TIMEOUTS) {
        timeoutsInARow.current = 0
        pauseFor({ pausedAt: new Date(), reason: 'auto-timeout' })
      }
      return sent
    },
    [answerTry, pauseFor]
  )

  // A skip: the answer shows, the try is recorded as skipped, and the screen
  // moves on 1500 ms after the plan the write returned names where to
  // (K5a-3b, A21(7): before, a timer stood in for that plan)
  const skipTry = useCallback(
    async (attemptData: TryClock, request: SkipRequest) => {
      timeoutsInARow.current = 0
      // In redo mode, cancel the redo instead
      if (isInRedoMode && onCancelRedo) {
        onCancelRedo()
        return
      }

      // Same capture-time timing guard (#156) as a submit
      const timing = tryResponseTime(attemptData, request.capMs)
      const answered = kind.positionOf(plan.parts, attemptData)
      const result = request.resultOf({
        timing,
        hiddenTimeExcludedMs: attemptData.accumulatedHiddenMs || undefined,
      })

      // The try's feedback: wrong, with the answer shown; the light hears it
      lightVerdict(false, lightTryOf({ ...result, isCorrect: false }, answered.partIndex))
      decideFeedback({
        isCorrect: false,
        partIndex: answered.partIndex,
        round: answered.round,
        skipped: true,
        tryId: attemptData.tryId,
      })
      request.reveal()
      startSubmit()
      setNote(null)
      const submittedAt = Date.now()

      // The write enters the outbox; the feedback shows at once, and the next
      // item waits for the reply (a step the server decides, G4)
      const write = onAnswer(result)
      completeSubmit('incorrect')
      setHolding(true)
      const reply = await write
      setHolding(false)

      // A dropped write resolves null: the page resyncs once no try is
      // pending, and the kid's fresh attempt is left alone
      if (!reply) return
      settleFeedback(
        reply,
        {
          attemptTryId: attemptData.tryId,
          pending: pendingOf(answered, result.tryId, 'first_or_retry', null, true),
          shownCorrect: false,
          submittedAt,
        },
        false
      )

      // The next item from the plan the write returned, shown in place (a
      // skip never slid); none hands off to the plan (the part ended or a new
      // round starts)
      const next = tryItemOfTarget(chooseAdvanceTarget(answered, reply.plan))

      // Advance after showing the answer; a do-over tapped meanwhile wins
      // (hand off, and the lifecycle loads it as its active item)
      armAdvance(
        attemptData.tryId,
        () => {
          if (next && !doOverTappedSince(null)) {
            load(next)
          } else {
            clearToLoading()
          }
        },
        1500
      )
    },
    [
      kind,
      plan.parts,
      decideFeedback,
      settleFeedback,
      pendingOf,
      armAdvance,
      isInRedoMode,
      onCancelRedo,
      onAnswer,
      startSubmit,
      completeSubmit,
      tryItemOfTarget,
      load,
      clearToLoading,
      doOverTappedSince,
      lightVerdict,
      lightTryOf,
    ]
  )

  // How the kind's view answers through the shell (the plan's AnswerChannel)
  const channel = useMemo<AnswerChannel<TryClock, unknown>>(
    () => ({ submit: submitTry, skip: skipTry, timeout: timeoutTry, pause: pauseFor }),
    [submitTry, skipTry, timeoutTry, pauseFor]
  )

  const currentPart = plan.parts[plan.currentPartIndex]
  const isLoading = !currentPart || !attempt
  // The line under the problem: the hold line while a held step's save is
  // late (G4, with the pill), else the note
  const underNote: ReactNode =
    holding && outboxDelayed ? (
      <GlitchHoldLine isDark={isDark} />
    ) : note?.placement === 'under' ? (
      <GlitchNote
        copy={note.copy}
        glitchRef={note.ref}
        saveState={note.saveState}
        itemNumber={note.itemNumber}
        isDark={isDark}
      />
    ) : null

  // Redo mode banner
  const banner: ReactNode =
    isInRedoMode && redoState ? (
      <div
        data-element="redo-mode-banner"
        className={css({
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '0.75rem',
          padding: '0.5rem 1rem',
          backgroundColor: isDark ? 'orange.900/80' : 'orange.100',
          borderRadius: '12px',
          border: '2px solid',
          borderColor: isDark ? 'orange.600' : 'orange.400',
          marginBottom: '0.5rem',
        })}
      >
        <span className={css({ fontSize: '1.25rem' })}>🔄</span>
        <span
          className={css({
            fontWeight: '600',
            fontSize: '0.875rem',
            color: isDark ? 'orange.100' : 'orange.800',
          })}
        >
          Redoing Problem #{redoState.linearIndex + 1}
          {redoOriginalWasCorrect && (
            <span
              className={css({
                marginLeft: '0.5rem',
                fontWeight: '400',
                fontSize: '0.75rem',
                color: isDark ? 'orange.300' : 'orange.600',
              })}
            >
              (Practice Only)
            </span>
          )}
        </span>
        <button
          type="button"
          onClick={onCancelRedo}
          className={css({
            padding: '0.25rem 0.5rem',
            fontSize: '0.75rem',
            fontWeight: '500',
            color: isDark ? 'gray.300' : 'gray.600',
            backgroundColor: isDark ? 'gray.700' : 'gray.200',
            borderRadius: '6px',
            border: 'none',
            cursor: 'pointer',
            transition: 'all 0.15s ease',
            _hover: {
              backgroundColor: isDark ? 'gray.600' : 'gray.300',
            },
          })}
        >
          ← Back to #{currentPracticeLinearIndex + 1}
        </button>
      </div>
    ) : null

  const Interlude = kind.Interlude
  const overlays: ReactNode = (
    <>
      {/* Session Paused Modal - rendered here as single source of truth */}
      <SessionPausedModal
        isOpen={isPaused}
        student={student}
        session={plan}
        pauseInfo={pauseInfo}
        onResume={handleResume}
        onEndSession={() => onEndEarly('Session ended by user')}
      />

      {/* The kind's interlude - shown when a retry round starts */}
      {interlude && (
        <Interlude
          isVisible={isInInterlude}
          round={interlude.round}
          itemCount={interlude.itemCount}
          student={{ name: student.name, emoji: student.emoji }}
          onComplete={handleInterludeComplete}
        />
      )}
    </>
  )

  const ItemView = kind.ItemView
  return (
    <>
      {/* The top line (image 5): over the top edge of the session area */}
      {note?.placement === 'top' && !isBrowseModeProp && (
        // Drawn fixed over the session area's top edge (GlitchNote's top layer)
        <div data-element="glitch-note-top" className={css({ height: 0 })}>
          <GlitchNote
            copy={note.copy}
            glitchRef={note.ref}
            saveState={note.saveState}
            placement="top"
            isDark={isDark}
          />
        </div>
      )}
      {holdOnOpen && !isBrowseModeProp ? (
        <SessionHold />
      ) : isLoading ? (
        <SessionLoading />
      ) : isBrowseModeProp ? (
        // Browse mode - show the browse view instead of the practice view
        <BrowseModeView
          plan={plan}
          browseIndex={browseIndex}
          currentPracticeIndex={currentPracticeLinearIndex}
          studentId={student.id}
          onResultEdited={onResultEdited}
        />
      ) : null}
      {/* Always mounted: the kind's hooks (its entry, its help thresholds) keep running */}
      <ItemView
        plan={plan}
        student={student}
        historicalResults={historicalResults}
        state={state}
        lifecycle={lifecycle}
        channel={channel}
        feedback={feedback}
        redo={redoState ?? null}
        itemKey={activeItem?.key}
        shown={shown}
        slidePending={slidePending}
        handle={viewHandle}
        hidden={isLoading || isBrowseModeProp || holdOnOpen}
        showing={itemShowing}
        banner={banner}
        overlays={overlays}
        note={underNote}
        stalled={focus.stalled}
        teacherControl={teacherControl}
        onTeacherControlHandled={onTeacherControlHandled}
        debug={debug}
      />
      <RewardSparkle sparkle={focus.sparkle} onDone={focus.clearSparkle} />
    </>
  )
}

export default SessionShell
