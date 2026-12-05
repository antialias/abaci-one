'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useToast } from '@/components/common/ToastContext'
import { PageWithNav } from '@/components/PageWithNav'
import {
  type AttemptTimingData,
  type BroadcastState,
  type GameBreakHudData,
  PracticeErrorBoundary,
  SessionBar,
  type SessionHudData,
  SessionShell,
} from '@/components/practice'
import { AbacusNoticeGate } from '@/components/practice/AbacusNoticeGate'
import { GameBreakResultsScreen } from '@/components/practice/GameBreakResultsScreen'
import { GameBreakScreen } from '@/components/practice/GameBreakScreen'
import {
  PartTransitionScreen,
  partTransitionViewOf,
  TRANSITION_COUNTDOWN_MS,
} from '@/components/practice/PartTransitionScreen'
import {
  nextCompletionRequest,
  partTransitionKey,
  type TransitionCompletionRequest,
  transitionCompletionToSend,
} from '@/components/practice/partTransitionFlow'
import type { FocusLightState } from '@/components/practice/focus-light/useFocusLight'
import { useFinishTime } from '@/components/practice/focus-light/useFinishTime'
import type { RedoTarget } from '@/components/practice/SessionProgressIndicator'
import { EndEarlyConfirm } from '@/components/practice/session/EndEarlyConfirm'
import { NOT_AUTHORIZED_BODY, NOT_AUTHORIZED_TITLE } from '@/components/practice/session/glitchCopy'
import type { RecordReply } from '@/components/practice/session/sessionKind'
import type { ActiveRedo, RecordRedoParams } from '@/components/practice/session/types'
import {
  type ShownNote,
  triesOf,
  useSessionOutbox,
} from '@/components/practice/session/useOutboxState'
import { AnswerPad, AnswerPadCornerButton } from '@/components/practice/input/AnswerPad'
import { AnswerPadProvider } from '@/components/practice/input/answerPadBinding'
import { useMyAbacus } from '@/contexts/MyAbacusContext'
import type { Player } from '@/db/schema/players'
import { gameFollowsPart } from '@/db/schema/session-plan-helpers'
import { currentBreakOf } from '@/db/schema/session-plan-normalize'
import type {
  GameBreakSettings,
  SessionPart,
  SessionPlan,
  SlotResult,
  SlotResultSubmission,
} from '@/db/schema/session-plans'
import type { GameResultsReport } from '@/lib/arcade/game-sdk/types'
import { abacusNoticeOnTransition } from '@/lib/curriculum/abacus-notice'
import {
  arithmeticDotsPosition,
  arithmeticSlotOf,
  arithmeticTryCount,
} from '@/lib/curriculum/parts/arithmetic/session-view'
import {
  cursorDotsIndexOf,
  itemDotsIndexOf,
  itemNumberOf,
  kindBroadcastFromScreen,
  observerPositionOf,
} from '@/lib/curriculum/parts/browser-registry'
import type { SessionReport } from '@/lib/curriculum/session-report'

/**
 * State for redoing a previously completed problem: the item the kid tapped,
 * by its id (Phase 5b). Where the session goes after it is the server's plan;
 * nothing remembers where the kid was.
 */
export type RedoState = ActiveRedo

/**
 * The HUD's counts, read from the session report alone: its progress, and
 * the planned items of the parts after the next game (both from one report,
 * so a push that lands before or after the answer's reply never mixes two
 * positions). The next game follows the first part at or after the report's
 * own that the plan marks (`gameAfter`, practice-kinds A28.4; `parts`
 * omitted or unmarked = every part, so the report's own part). An ended report has no position: the HUD shows its final
 * count (nothing left, no later part) for the frame before the summary.
 * Nothing until a report has loaded.
 */
export function hudCountsOf(
  report: SessionReport | null | undefined,
  parts?: readonly { gameAfter?: boolean }[]
): Pick<SessionHudData, 'progress' | 'laterPartItems'> {
  if (!report) return {}
  const position = report.position
  if (!position) {
    if (report.outcome === 'in_progress') return {}
    const planned = report.totals.plannedProblems
    return { progress: { done: planned, total: planned }, laterPartItems: 0 }
  }
  const segment = position.segment
  let gameAfterIndex = segment.kind === 'part' ? segment.partIndex : 0
  if (parts && segment.kind === 'part') {
    let i = segment.partIndex
    while (i < parts.length - 1 && !gameFollowsPart(parts, i)) i++
    gameAfterIndex = i
  }
  const laterPartItems =
    segment.kind === 'part'
      ? report.parts
          .filter((row) => row.partIndex > gameAfterIndex)
          .reduce((sum, row) => sum + row.plannedProblems, 0)
      : 0
  return { progress: position.progress, laterPartItems }
}

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { BroadcastDebugPanel } from '@/components/debug/BroadcastDebugPanel'
import { useSaveGameResult } from '@/hooks/useGameResults'
import {
  type BreakContext,
  type ReceivedAbacusControl,
  type TeacherPauseRequest,
  useSessionBroadcast,
} from '@/hooks/useSessionBroadcast'
import { useSessionMode } from '@/hooks/useSessionMode'
import {
  isQuietFlowEventFailure,
  sessionPlanKeys,
  useAcknowledgeGameBreakResults,
  useActiveSessionPlan,
  useCompletePartTransition,
  useEndSessionEarly,
  useFinishGameBreak,
  useStartGameBreak,
} from '@/hooks/useSessionPlan'
import { useSessionReport } from '@/hooks/useSessionReport'
import { useSessionSongTrigger } from '@/hooks/useSessionSongTrigger'
import { useUserId } from '@/hooks/useUserId'
import { css } from '../../../../styled-system/css'
import './FocusLight.css'

interface PracticeClientProps {
  studentId: string
  player: Player
  initialSession: SessionPlan
  /** Whether session song generation is available (feature flag + family tier) */
  songEnabled?: boolean
}

/**
 * The live session has the whole screen (plan of record A41): the site's top
 * bar steps aside on every screen (the page's `PageWithNav navStepsAside`
 * `page`) and the shell starts at the top, under the session's one slim bar,
 * which carries the site's menu. In a game break the bar steps aside only on
 * a phone held sideways (`short-landscape`, Gitea #54), as do the game's own
 * navs: a game keeps its setup and new-game controls on a tablet. The answer
 * pad's room is the session body's own layout (A40), not a rule here.
 */
const SHORT_LANDSCAPE_SESSION_CSS = `
@media (orientation: landscape) and (max-height: 500px) {
  /* Browse: the problem and its "practice this problem" are taller than the
     short box (which never scrolls), so the browse view scrolls in it */
  [data-component="practice-page"] > [data-component="browse-mode-view"] {
    height: 100%;
    overflow-y: auto;
  }
}
`

/**
 * Practice Client Component
 *
 * This component ONLY shows the current problem.
 * It assumes the session is in_progress (server guards ensure this).
 *
 * When the session completes, it redirects to /summary.
 */
export function PracticeClient({
  studentId,
  player,
  initialSession,
  songEnabled = false,
}: PracticeClientProps) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { showError } = useToast()
  const { setVisionFrameCallback, setIsHidden: setFloatingAbacusHidden } = useMyAbacus()

  // The floating abacus button leaves the session's screen, game breaks
  // included: the answer pad has the abacus in the keys' place (A44)
  useEffect(() => {
    setFloatingAbacusHidden(true)
    return () => setFloatingAbacusHidden(false)
  }, [setFloatingAbacusHidden])
  const queryClient = useQueryClient()

  // Track pause state for HUD display (SessionShell owns the modal and actual pause logic)
  const [isPaused, setIsPaused] = useState(false)
  // Track timing data from SessionShell for the sub-nav HUD
  const [timingData, setTimingData] = useState<AttemptTimingData | null>(null)
  // Track broadcast state for session observation (digit-by-digit updates from SessionShell)
  const [broadcastState, setBroadcastState] = useState<BroadcastState | null>(null)
  // Browse mode state - lifted here so the slim bar can trigger it
  const [isBrowseMode, setIsBrowseMode] = useState(false)
  // Browse index - lifted for navigation from SessionProgressIndicator
  const [browseIndex, setBrowseIndex] = useState(0)
  // Teacher abacus control - receives commands from observing teacher
  const [teacherControl, setTeacherControl] = useState<ReceivedAbacusControl | null>(null)
  // Teacher-initiated pause/resume requests from observing teacher
  const [teacherPauseRequest, setTeacherPauseRequest] = useState<TeacherPauseRequest | null>(null)
  const [teacherResumeRequest, setTeacherResumeRequest] = useState(false)
  // Manual pause request from HUD
  const [manualPauseRequest, setManualPauseRequest] = useState(false)
  // Local fallback start time for game break HUD while persisted state catches up
  const [gameBreakStartTime, setGameBreakStartTime] = useState<number>(Date.now())
  // Game break results - captured when game completes to show on interstitial screen
  const [gameBreakResults, setGameBreakResults] = useState<GameResultsReport | null>(null)
  // Ref to store stopVisionRecording - populated later when useSessionBroadcast is called
  // This allows early-defined callbacks to access the function
  const stopRecordingRef = useRef<(() => void) | undefined>(undefined)
  // Ref to store sendProblemMarker for timeline sync
  const sendProblemMarkerRef = useRef<
    | ((
        problemNumber: number,
        partIndex: number,
        eventType: 'problem-shown' | 'answer-submitted' | 'feedback-shown',
        isCorrect?: boolean,
        retryContext?: {
          epochNumber: number
          attemptNumber: number
          isRetry: boolean
          isManualRedo: boolean
        },
        slotId?: string,
        problem?: { terms: number[]; answer: number }
      ) => void)
    | undefined
  >(undefined)
  // Redo state - allows students to re-attempt any completed problem
  const [redoState, setRedoState] = useState<RedoState | null>(null)
  // Break context for observer broadcast — updated by GameBreakScreen callbacks
  const [breakContext, setBreakContext] = useState<BreakContext | null>(null)

  const gameBreakTraceEnabled = searchParams.get('debugGameBreakTrace') === '1'

  // Session plan mutations
  const endEarly = useEndSessionEarly()
  const completePartTransition = useCompletePartTransition()
  const startGameBreak = useStartGameBreak()
  const finishGameBreak = useFinishGameBreak()
  const acknowledgeGameBreakResults = useAcknowledgeGameBreakResults()

  // Game results mutation - saves to scoreboard when game break completes
  const saveGameResult = useSaveGameResult()

  // Fetch active session plan from cache or API with server data as initial
  const { data: fetchedPlan } = useActiveSessionPlan(studentId, initialSession)

  // Current plan should come from the active-session query cache.
  // Each mutation writes back to this cache on success.
  // Do not prioritize mutation-local `data`, which can become stale and mask newer flow updates.
  const currentPlan = fetchedPlan ?? initialSession

  // Fetch historical results from prior completed sessions for threshold calculation.
  // This enables complexity-scaled auto-pause thresholds from session start.
  const { data: historicalResults } = useQuery({
    queryKey: ['problem-history', studentId],
    queryFn: async () => {
      const res = await fetch(`/api/curriculum/${studentId}/problem-history`)
      if (!res.ok) return []
      const data = await res.json()
      return (data.history ?? []) as SlotResult[]
    },
    staleTime: 5 * 60 * 1000, // 5 minutes — historical data doesn't change during a session
  })
  const logGameBreakTrace = useCallback(
    (event: string, details: Record<string, unknown> = {}) => {
      if (!gameBreakTraceEnabled) return
      console.log('[GBTRACE][client]', event, {
        ts: new Date().toISOString(),
        studentId,
        planId: currentPlan.id,
        ...details,
      })
    },
    [gameBreakTraceEnabled, studentId, currentPlan.id]
  )

  // Game break settings from the session plan
  const gameBreakSettings = currentPlan.gameBreakSettings as GameBreakSettings | null
  const flowState = currentPlan.flowState ?? 'practicing'
  const showGameBreak = flowState === 'break_pending' || flowState === 'break_active'
  const showGameBreakResults = flowState === 'break_results'

  // The break the kid is in, from the plan's break list (its start while
  // pending is when the flow entered the break, §10 P6b-3); the legacy break
  // columns are not read since Phase 6b-0
  const currentBreak = currentBreakOf(currentPlan)
  const currentBreakStartMs =
    currentBreak?.startedAt != null ? new Date(currentBreak.startedAt).getTime() : null
  const persistedBreakResults = currentBreak?.results ?? null

  useEffect(() => {
    if (showGameBreak && currentBreakStartMs != null && !Number.isNaN(currentBreakStartMs)) {
      setGameBreakStartTime(currentBreakStartMs)
    }
  }, [showGameBreak, currentBreakStartMs])

  useEffect(() => {
    if (!showGameBreakResults) return

    const persistedResults = persistedBreakResults
    if (persistedResults && !gameBreakResults) {
      setGameBreakResults(persistedResults)
      return
    }

    if (gameBreakResults || persistedResults) return

    acknowledgeGameBreakResults.mutate({
      playerId: studentId,
      planId: currentPlan.id,
      expectedFlowVersion: currentPlan.flowVersion,
    })
  }, [
    showGameBreakResults,
    gameBreakResults,
    persistedBreakResults,
    currentPlan.flowVersion,
    acknowledgeGameBreakResults,
    studentId,
    currentPlan.id,
  ])

  // Build game config with skipSetupPhase merged into each game's config
  // This allows games to start immediately without showing their setup screen
  const gameBreakGameConfig = useMemo(() => {
    const baseConfig = gameBreakSettings?.gameConfig ?? {}
    const skipSetup = gameBreakSettings?.skipSetupPhase ?? true // Default to true for practice breaks

    if (!skipSetup) {
      return baseConfig
    }

    // Merge skipSetupPhase + practice-break metadata into each game's config
    const practiceBreakMeta = {
      skipSetupPhase: true,
      maxDurationMinutes: gameBreakSettings?.maxDurationMinutes ?? 5,
      playerName: player.name,
    }
    const mergedConfig: Record<string, Record<string, unknown>> = {}
    for (const [gameName, config] of Object.entries(baseConfig)) {
      mergedConfig[gameName] = { ...config, ...practiceBreakMeta }
    }

    // Also add metadata for the selected game if not already in config
    const selectedGame = gameBreakSettings?.selectedGame
    if (selectedGame && selectedGame !== 'random' && !mergedConfig[selectedGame]) {
      mergedConfig[selectedGame] = { ...practiceBreakMeta }
    }

    return mergedConfig
  }, [
    gameBreakSettings?.gameConfig,
    gameBreakSettings?.skipSetupPhase,
    gameBreakSettings?.selectedGame,
    gameBreakSettings?.maxDurationMinutes,
    player.name,
  ])

  // Compute HUD data from current plan
  const currentPart = currentPlan.parts[currentPlan.currentPartIndex] as SessionPart | undefined

  // The session report: the counts the HUD shows and the song trigger reads
  // (`position.progress`, §4), kept current by its pushes. It shares its
  // cache entry with the paused modal's.
  // The fetch needs only the cookie; the viewer id joins the push room
  const { data: viewerId } = useUserId()
  const { data: report } = useSessionReport({
    playerId: studentId,
    planId: currentPlan.id,
    viewerId: viewerId ?? null,
  })

  // When the session should finish, for the bar (A45)
  const finishAt = useFinishTime({ plan: currentPlan, report, problemStart: timingData })

  // The focus light (A45): its level and the stall cue, as the session shell
  // reports them, drawn on the practice shell (FocusLight.css)
  // (stepping up fades quickly, cooling slowly: the last step's direction)
  const [focusLight, setFocusLight] = useState<FocusLightState & { dir: 'up' | 'down' }>({
    level: 0,
    stalled: false,
    helpOpen: false,
    dir: 'up',
  })
  const handleFocusLight = useCallback(
    (next: FocusLightState) =>
      setFocusLight((prev) => ({
        ...next,
        dir: next.level > prev.level ? 'up' : next.level < prev.level ? 'down' : prev.dir,
      })),
    []
  )

  // Retry context for the video timeline, from the item itself: its round,
  // whether it is a do-over, and the tries it already has
  const getRetryContext = useCallback(
    (item: { partIndex: number; itemId: string; round: number; doOver: boolean }) => {
      const attemptNumber = arithmeticTryCount(currentPlan, item.partIndex, item.itemId) + 1
      return {
        epochNumber: item.round,
        attemptNumber,
        isRetry: item.round > 0,
        isManualRedo: item.doOver,
      }
    },
    [currentPlan]
  )

  // Pause handler - triggers manual pause in SessionShell
  const handlePause = useCallback(() => {
    setManualPauseRequest(true)
  }, [])

  const handleResume = useCallback(() => {
    setIsPaused(false)
  }, [])

  // The outbox (A23.4): answers, do-overs and glitch rows reach the server in
  // submit order while the screen advances optimistically. A module store
  // keyed by the plan, so it outlives this page: the summary drains what is
  // left when the session ends. A refused write is dropped alone and the
  // catalogue says what it cost (a note, a row); once no try is pending the
  // screen resyncs to the server's plan (`resyncRequest`).
  const [resyncRequest, setResyncRequest] = useState(0)
  const [notice, setNotice] = useState<ShownNote | null>(null)
  const flowStateRef = useRef<string | null>(currentPlan.flowState ?? null)
  flowStateRef.current = currentPlan.flowState ?? null
  const outbox = useSessionOutbox({
    playerId: studentId,
    planId: currentPlan.id,
    drainedBy: 'practice',
    screenFlowState: () => flowStateRef.current,
    onNote: setNotice,
    onNoteSaveState: (ref, saveState) =>
      setNotice((shown) => (shown?.ref === ref ? { ...shown, saveState } : shown)),
    // G8: the 403's modal, unchanged; the answer is dropped (no row)
    onNotAuthorized: () => showError(NOT_AUTHORIZED_TITLE, NOT_AUTHORIZED_BODY),
    onResynced: () => setResyncRequest((n) => n + 1),
  })
  const pendingTries = useMemo(() => triesOf(outbox.snapshot), [outbox.snapshot])

  // Handle recording an answer. Resolves to the server's reply (the plan the
  // screen derives its next item from, and the stored verdict), or null when
  // the outbox dropped the write (the screen resyncs once no try is pending)
  const handleAnswer = useCallback(
    (
      result: SlotResultSubmission & { partIndex: number; tryId: string }
    ): Promise<RecordReply | null> => {
      // Synchronous work: problem markers + trace logging happen immediately.
      // The marker names the answered item (its own part, id and round), not
      // the plan's cursor, which lags an optimistic advance
      const item = {
        partIndex: result.partIndex,
        itemId: result.slotId,
        round: result.epochNumber ?? 0,
        doOver: false,
      }
      // (an item the plan does not name still gets its marker, numbered by its slot)
      const problemNumber =
        itemNumberOf(currentPlan, item.partIndex, item.itemId) ??
        itemDotsIndexOf(currentPlan.parts, item.partIndex, result.slotIndex) + 1
      sendProblemMarkerRef.current?.(
        problemNumber,
        item.partIndex,
        'answer-submitted',
        result.isCorrect,
        getRetryContext(item)
      )
      logGameBreakTrace('answer-submit-start', {
        problemNumber,
        partIndex: item.partIndex,
        itemId: item.itemId,
        isCorrect: result.isCorrect,
      })

      // Into the outbox, behind every write before it; the envelope names the
      // answered item's part (K4)
      return outbox.sendTry({ ...result, partIndex: item.partIndex }).then((reply) => {
        // Dropped: the catalogue has said what it cost; the screen resyncs
        if (!reply) return null
        const updatedPlan = reply.plan
        // The server's flow says where the session went (a transition, a
        // break, the end); the screens follow it from the plan
        logGameBreakTrace('answer-submit-resolved', {
          updatedFlowState: updatedPlan.flowState,
          updatedPartIndex: updatedPlan.currentPartIndex,
          updatedStatus: updatedPlan.status,
          completedAt: updatedPlan.completedAt ? String(updatedPlan.completedAt) : null,
        })

        // If session just completed, redirect to summary with completed flag
        if (updatedPlan.completedAt) {
          stopRecordingRef.current?.()
          router.push(`/practice/${studentId}/summary?completed=1`, {
            scroll: false,
          })
        }
        return reply
      })
    },
    [studentId, currentPlan.parts, outbox, router, logGameBreakTrace, getRetryContext]
  )

  // Handle ending session early. With answers not saved yet, the tap first
  // asks (E1): `Wait` keeps the session while the outbox drains, `End anyway`
  // ends it and the pending answers are lost (the summary records each).
  const [endEarlyAsked, setEndEarlyAsked] = useState<{ reason?: string } | null>(null)
  const endSession = useCallback(
    async (reason?: string) => {
      try {
        await endEarly.mutateAsync({
          playerId: studentId,
          planId: currentPlan.id,
          reason,
        })
        // Stop vision recording if it was started
        stopRecordingRef.current?.()
        // Redirect to summary after ending early with completed flag
        router.push(`/practice/${studentId}/summary?completed=1`, {
          scroll: false,
        })
      } catch (err) {
        // Check if it's an authorization error
        const message = err instanceof Error ? err.message : 'Unknown error'
        if (message.includes('Not authorized')) {
          showError(
            'Not authorized',
            'Only parents or teachers with the student present in their classroom can end sessions.'
          )
        } else {
          showError('Failed to end session', message)
        }
      }
    },
    [studentId, currentPlan.id, endEarly, router, showError]
  )
  const handleEndEarly = useCallback(
    (reason?: string) => {
      if (outbox.snapshot.pendingTries > 0) {
        setEndEarlyAsked({ reason })
        return
      }
      void endSession(reason)
    },
    [outbox.snapshot.pendingTries, endSession]
  )
  // The outbox drained while the question was open: end, as the tap asked
  useEffect(() => {
    if (!endEarlyAsked || outbox.snapshot.pendingTries > 0) return
    setEndEarlyAsked(null)
    void endSession(endEarlyAsked.reason)
  }, [endEarlyAsked, outbox.snapshot.pendingTries, endSession])

  // Session completion: the planEnded effect below leaves for the summary when
  // the server's plan ends (Phase 5b removed the screen's own completion call)

  // Handle redoing a previously completed problem
  // Called when student taps a completed problem dot in the progress indicator
  const handleRedoProblem = useCallback(
    ({ linearIndex, partIndex, itemId, originalResult }: RedoTarget) => {
      // Exit browse mode if active
      if (isBrowseMode) {
        setIsBrowseMode(false)
      }
      setRedoState({ isActive: true, partIndex, itemId, linearIndex, originalResult })
    },
    [isBrowseMode]
  )

  // Handle canceling a redo - exit without recording
  const handleCancelRedo = useCallback(() => {
    setRedoState(null)
  }, [])

  // Handle redo result recording - wraps recordRedo to send answer-submitted marker
  const handleRecordRedo = useCallback(
    async (params: RecordRedoParams): Promise<RecordReply | null> => {
      // Send the answer-submitted marker for the redo, naming its item
      const { redoContext, result } = params
      const item = {
        partIndex: redoContext.originalPartIndex,
        itemId: redoContext.itemId,
        round: 0,
        doOver: true,
      }
      const problemNumber =
        itemNumberOf(currentPlan, item.partIndex, item.itemId) ??
        itemDotsIndexOf(currentPlan.parts, item.partIndex, redoContext.originalSlotIndex) + 1
      sendProblemMarkerRef.current?.(
        problemNumber,
        item.partIndex,
        'answer-submitted',
        result.isCorrect,
        getRetryContext(item)
      )

      // Into the outbox behind any pending answers: a do-over can move the
      // session on, so the screen holds for its reply (G4)
      return outbox.sendDoOver(params)
    },
    [currentPlan.parts, getRetryContext, outbox]
  )

  // Handle game break end - show results screen if game finished normally
  const handleGameBreakEnd = useCallback(
    (reason: 'timeout' | 'gameFinished' | 'skipped', results?: GameResultsReport) => {
      // If game finished normally with results, save to scoreboard and show interstitial
      if (reason === 'gameFinished' && results) {
        // Save result to database for scoreboard
        const savePayload = {
          playerId: player.id,
          sessionType: 'practice-break' as const,
          sessionId: currentPlan.id,
          report: results,
        }
        console.info('[handleGameBreakEnd] Saving game result:', {
          playerId: savePayload.playerId,
          sessionType: savePayload.sessionType,
          sessionId: savePayload.sessionId,
          gameName: results.gameName,
        })
        saveGameResult.mutate(savePayload)

        setGameBreakResults(results)
      } else {
        // Timeout or skip - no results to show, return to practice immediately
        setGameBreakResults(null)
      }

      void finishGameBreak
        .mutateAsync({
          playerId: studentId,
          planId: currentPlan.id,
          breakFinishReason: reason,
          breakResults: results ?? null,
          expectedFlowVersion: currentPlan.flowVersion,
        })
        .then((updatedPlan) => {
          logGameBreakTrace('game-break-finish-resolved', {
            reason,
            updatedFlowState: updatedPlan.flowState,
          })
        })
        .catch((err) => {
          // The fresh plan drives the screen; nothing for the kid to read
          if (isQuietFlowEventFailure(err)) return
          showError(
            'Failed to finish game break',
            err instanceof Error ? err.message : 'Unknown error'
          )
        })
    },
    [
      saveGameResult,
      player.id,
      currentPlan.id,
      currentPlan.flowVersion,
      finishGameBreak,
      studentId,
      logGameBreakTrace,
      showError,
    ]
  )

  const handleGameBreakStarted = useCallback(
    (gameName: string) => {
      void startGameBreak
        .mutateAsync({
          playerId: studentId,
          planId: currentPlan.id,
          game: gameName,
          expectedFlowVersion: currentPlan.flowVersion,
        })
        .catch((err) => {
          logGameBreakTrace('game-break-start-failed', {
            gameName,
            error: err instanceof Error ? err.message : String(err),
          })
        })
    },
    [startGameBreak, studentId, currentPlan.id, currentPlan.flowVersion, logGameBreakTrace]
  )

  // Handle results screen completion - return to practice
  const handleGameBreakResultsComplete = useCallback(() => {
    setGameBreakResults(null)
    void acknowledgeGameBreakResults
      .mutateAsync({
        playerId: studentId,
        planId: currentPlan.id,
        expectedFlowVersion: currentPlan.flowVersion,
      })
      .then((updatedPlan) => {
        logGameBreakTrace('game-break-results-acked', {
          updatedFlowState: updatedPlan.flowState,
        })
      })
      .catch((err) => {
        // The fresh plan drives the screen; nothing for the kid to read
        if (isQuietFlowEventFailure(err)) return
        showError(
          'Failed to return to practice',
          err instanceof Error ? err.message : 'Unknown error'
        )
      })
  }, [
    acknowledgeGameBreakResults,
    studentId,
    currentPlan.id,
    currentPlan.flowVersion,
    logGameBreakTrace,
    showError,
  ])

  // What observers are told: the screen's live problem and answer, with the
  // position fields computed from the server's plan and the item on screen
  // (Phase 5b), never from copies the screen keeps
  const broadcastPosition = useMemo(
    () => (broadcastState ? observerPositionOf(currentPlan, broadcastState.item) : null),
    [broadcastState, currentPlan]
  )
  const practiceBroadcast = useMemo(
    () =>
      broadcastState && broadcastPosition
        ? { ...broadcastState, position: broadcastPosition }
        : null,
    [broadcastState, broadcastPosition]
  )

  // Broadcast session state if student is in a classroom
  // broadcastState is updated by SessionShell via the onBroadcastStateChange callback
  // onAbacusControl receives control events from observing teacher
  // onTeacherPause/onTeacherResume receive pause/resume commands from teacher
  const {
    isConnected: broadcastConnected,
    isBroadcasting,
    sendPartTransition,
    sendPartTransitionComplete,
    sendVisionFrame,
    isRecording,
    recordingId,
    startVisionRecording,
    stopVisionRecording,
    sendProblemMarker,
    readyObservers,
  } = useSessionBroadcast(currentPlan.id, studentId, practiceBroadcast, flowState, breakContext, {
    onAbacusControl: setTeacherControl,
    onTeacherPause: setTeacherPauseRequest,
    onTeacherResume: () => setTeacherResumeRequest(true),
  })

  // Session song smart trigger — fires when conditions are met mid-session
  useSessionSongTrigger({
    studentId,
    planId: currentPlan.id,
    report,
    avgSecondsPerProblem: currentPlan.avgTimePerProblemSeconds,
    songEnabled,
  })

  // Focus skill banner — show the math rule(s) the student is working on
  const { data: sessionModeData } = useSessionMode(studentId)
  const focusSkills = useMemo((): string[] | undefined => {
    if (!sessionModeData) return undefined
    const mode = sessionModeData.sessionMode
    switch (mode.type) {
      case 'progression':
        return mode.nextSkill.hasMathSentence ? [mode.nextSkill.displayName] : undefined
      case 'remediation': {
        const mathSkills = mode.weakSkills
          .filter((s) => s.hasMathSentence)
          .map((s) => s.displayName)
        return mathSkills.length > 0 ? mathSkills : undefined
      }
      case 'maintenance':
        return undefined
    }
  }, [sessionModeData])

  // Track whether we've started vision recording for this session
  const hasStartedRecordingRef = useRef(false)
  // Track previous problem number to detect when new problems appear
  const previousProblemNumberRef = useRef<number | null>(null)
  // Track previous isRecording state to detect when recording starts
  const wasRecordingRef = useRef(false)
  // Update the refs so callbacks defined earlier can access these functions
  stopRecordingRef.current = stopVisionRecording
  sendProblemMarkerRef.current = sendProblemMarker
  // The problem number the DVR markers key on: the plan's cursor (a do-over
  // does not move it, and has its own marker below)
  const shownProblemNumber = broadcastState ? cursorDotsIndexOf(currentPlan) + 1 : null

  // When recording starts, emit problem-shown marker for the current problem
  // This handles the case where recording starts mid-session after the first problem-shown was dropped
  useEffect(() => {
    const wasRecording = wasRecordingRef.current
    wasRecordingRef.current = isRecording

    // Detect transition from not-recording to recording
    if (!wasRecording && isRecording && broadcastState && shownProblemNumber !== null) {
      sendProblemMarker(
        shownProblemNumber,
        broadcastState.item.partIndex,
        'problem-shown',
        undefined,
        getRetryContext(broadcastState.item),
        broadcastState.slotId,
        broadcastState.currentProblem
      )
    }
  }, [isRecording, broadcastState, shownProblemNumber, sendProblemMarker, getRetryContext])

  // Emit 'problem-shown' marker when a new problem appears (including first problem).
  useEffect(() => {
    if (!broadcastState || shownProblemNumber === null) return

    const previousProblemNumber = previousProblemNumberRef.current

    // Emit if this is a new problem OR the first problem (previousProblemNumber is null)
    if (shownProblemNumber !== previousProblemNumber) {
      sendProblemMarker(
        shownProblemNumber,
        broadcastState.item.partIndex,
        'problem-shown',
        undefined,
        getRetryContext(broadcastState.item),
        broadcastState.slotId,
        broadcastState.currentProblem
      )
    }

    // Update ref for next comparison
    previousProblemNumberRef.current = shownProblemNumber
  }, [
    shownProblemNumber,
    broadcastState?.item.partIndex,
    broadcastState?.item.itemId,
    sendProblemMarker,
    getRetryContext,
  ])

  // Emit 'problem-shown' marker when entering redo mode
  // The regular problem-shown effect won't fire because the problem number doesn't change during a redo
  const wasInRedoModeRef = useRef(false)
  useEffect(() => {
    const wasInRedoMode = wasInRedoModeRef.current
    const isNowInRedoMode = redoState?.isActive ?? false
    wasInRedoModeRef.current = isNowInRedoMode

    // Detect entering redo mode
    if (!wasInRedoMode && isNowInRedoMode && redoState) {
      const item = {
        partIndex: redoState.partIndex,
        itemId: redoState.itemId,
        round: 0,
        doOver: true,
      }
      const redoSlot = arithmeticSlotOf(currentPlan.parts[item.partIndex], item.itemId)?.slot
      sendProblemMarker(
        redoState.linearIndex + 1, // the dot's number (linearIndex is 0-based)
        item.partIndex,
        'problem-shown',
        undefined,
        getRetryContext(item),
        item.itemId,
        redoSlot?.problem
      )
    }
  }, [redoState, sendProblemMarker, getRetryContext, currentPlan.parts])

  // The part-transition screen renders from the server's flowState (Phase 3c):
  // a tab reloaded during a transition shows it too, and completes it.
  const transitionKey = partTransitionKey(currentPlan)
  const [transitionShown, setTransitionShown] = useState<{
    key: string
    countdownStartTime: number
  } | null>(null)
  const [completionRequest, setCompletionRequest] = useState<TransitionCompletionRequest | null>(
    null
  )
  const sentCompletionRef = useRef<string | null>(null)
  // The two parts as their kinds show them, asked of the kinds (the plan's
  // parts on either side of the server's part index)
  const transitionParts = useMemo(() => {
    if (!transitionKey) return null
    const previousPart = currentPlan.parts[currentPlan.currentPartIndex - 1]
    const nextPart = currentPlan.parts[currentPlan.currentPartIndex]
    if (!nextPart) return null
    return {
      previous: previousPart ? partTransitionViewOf(previousPart) : null,
      next: partTransitionViewOf(nextPart),
      // The abacus notice only when no break follows: after a break it
      // comes right before the part (AbacusNoticeGate, plan §8 A19)
      abacusNotice: abacusNoticeOnTransition(currentPlan, currentPlan.currentPartIndex),
    }
  }, [transitionKey, currentPlan])

  // Entering a transition starts its countdown during render (React's
  // "adjust state when a prop changes"): the render is redone before any
  // paint, so the screen is in the first frame of the server's
  // part_transition, never a frame of the next part's problem first
  if (transitionKey && transitionParts && transitionShown?.key !== transitionKey) {
    setTransitionShown({ key: transitionKey, countdownStartTime: Date.now() })
  }

  // ...and observers are told once per transition
  const announcedTransitionRef = useRef<string | null>(null)
  useEffect(() => {
    if (!transitionShown || !transitionParts || transitionShown.key !== transitionKey) return
    if (announcedTransitionRef.current === transitionShown.key) return
    announcedTransitionRef.current = transitionShown.key
    logGameBreakTrace('part-transition-start', {
      previous: transitionParts.previous?.label ?? null,
      next: transitionParts.next.label,
      countdownStartTime: transitionShown.countdownStartTime,
    })
    sendPartTransition(
      transitionParts.previous,
      transitionParts.next,
      transitionShown.countdownStartTime,
      TRANSITION_COUNTDOWN_MS
    )
  }, [transitionKey, transitionParts, transitionShown, sendPartTransition, logGameBreakTrace])

  // The abacus notice after a break: observers see it as a transition, with
  // its countdown, until it goes (the gate tells both)
  const handleAbacusNoticeShown = useCallback(
    (
      previous: Parameters<typeof sendPartTransition>[0],
      next: Parameters<typeof sendPartTransition>[1],
      countdownStartTime: number
    ) => {
      logGameBreakTrace('abacus-notice-start', { next: next.label, countdownStartTime })
      sendPartTransition(previous, next, countdownStartTime, TRANSITION_COUNTDOWN_MS)
    },
    [sendPartTransition, logGameBreakTrace]
  )

  // The screen's countdown ran out, or the kid tapped to go on
  const handleTransitionScreenDone = useCallback(() => {
    if (!transitionKey) return
    logGameBreakTrace('part-transition-complete-callback', {
      flowStateBefore: flowState,
      currentPartIndex: currentPlan.currentPartIndex,
    })
    setCompletionRequest((previous) => nextCompletionRequest(previous, transitionKey))
  }, [transitionKey, flowState, currentPlan.currentPartIndex, logGameBreakTrace])

  // Observers close their transition view when the server's plan leaves the
  // transition, not when the kid's screen asks to: an ask can fail
  const lastTransitionKeyRef = useRef(transitionKey)
  useEffect(() => {
    const previous = lastTransitionKeyRef.current
    lastTransitionKeyRef.current = transitionKey
    if (previous && previous !== transitionKey) sendPartTransitionComplete()
  }, [transitionKey, sendPartTransitionComplete])

  // A plan that ended outside this tab (an adult ended it, learned from a
  // resync): leave for the summary, as this tab's own completion does
  const planEnded =
    currentPlan.status === 'completed' ||
    currentPlan.status === 'abandoned' ||
    currentPlan.completedAt != null
  const endedRedirectRef = useRef(false)
  useEffect(() => {
    if (!planEnded || endedRedirectRef.current) return
    endedRedirectRef.current = true
    stopRecordingRef.current?.()
    router.push(
      `/practice/${studentId}/summary${currentPlan.status === 'completed' ? '?completed=1' : ''}`,
      { scroll: false }
    )
  }, [planEnded, currentPlan.status, studentId, router])

  // Complete the transition with the plan's current token. A stale token
  // refetches the plan (in the mutation); if the fresh plan is still in this
  // transition at a newer version, this runs again and sends with it.
  const sendCompletePartTransition = completePartTransition.mutateAsync
  const completionInFlight = completePartTransition.isPending
  useEffect(() => {
    const flowVersion = currentPlan.flowVersion ?? 0
    const token = transitionCompletionToSend({
      key: transitionKey,
      flowVersion,
      request: completionRequest,
      inFlight: completionInFlight,
      sent: sentCompletionRef.current,
    })
    if (!token) return
    sentCompletionRef.current = token
    sendCompletePartTransition({
      playerId: studentId,
      planId: currentPlan.id,
      expectedFlowVersion: flowVersion,
      // Ignored since Phase 3a (the plan's break setting decides); kept for one
      // release for a server from before it, which reads undefined as false
      shouldRunBreak: (gameBreakSettings?.enabled ?? false) && transitionKey !== null,
    })
      .then((updatedPlan) => {
        logGameBreakTrace('part-transition-complete-resolved', {
          updatedFlowState: updatedPlan.flowState,
          updatedFlowUpdatedAt: updatedPlan.flowUpdatedAt,
        })
      })
      .catch((err) => {
        // A stale token, or a plan that moved on (an adult ended the session
        // during the countdown): the fresh plan drives the screen, quietly.
        // Still in this transition: a real failure; the kid can tap again.
        if (isQuietFlowEventFailure(err)) return
        showError(
          'Failed to transition session',
          err instanceof Error ? err.message : 'Unknown transition error'
        )
      })
  }, [
    transitionKey,
    currentPlan.flowVersion,
    currentPlan.id,
    completionRequest,
    completionInFlight,
    sendCompletePartTransition,
    studentId,
    gameBreakSettings?.enabled,
    logGameBreakTrace,
    showError,
  ])

  // Wire vision frame callback to broadcast vision frames to observers
  // Also auto-start recording when vision frames start flowing
  useEffect(() => {
    setVisionFrameCallback((frame) => {
      // Start recording on first vision frame (if not already recording)
      if (!hasStartedRecordingRef.current && !isRecording) {
        hasStartedRecordingRef.current = true
        startVisionRecording()
      }

      sendVisionFrame(frame.imageData, frame.detectedValue, frame.confidence, {
        source: frame.source,
        pipeline: frame.pipeline,
      })
    })

    return () => {
      setVisionFrameCallback(null)
    }
  }, [setVisionFrameCallback, sendVisionFrame, isRecording, startVisionRecording])

  useEffect(() => {
    logGameBreakTrace('flow-state', { flowState, showGameBreak, showGameBreakResults })
  }, [flowState, showGameBreak, showGameBreakResults, logGameBreakTrace])

  // Build session HUD data for the slim bar
  const sessionHud: SessionHudData | undefined = currentPart
    ? {
        isPaused,
        parts: currentPlan.parts,
        currentPartIndex: currentPlan.currentPartIndex,
        currentPart: {
          type: currentPart.type,
          partNumber: currentPart.partNumber,
        },
        // Counts from the report alone (none until it loads)
        ...hudCountsOf(report, currentPlan.parts),
        dots: arithmeticDotsPosition(currentPlan),
        finishAt,
        onPause: handlePause,
        onResume: handleResume,
        onEndEarly: () => handleEndEarly('Session ended'),
        isEndingSession: endEarly.isPending,
        // The save pill once an answer has waited past T2 (G3)
        outbox:
          outbox.snapshot.delayed && outbox.snapshot.pendingTries > 0
            ? { count: outbox.snapshot.pendingTries, sending: outbox.snapshot.sending }
            : undefined,
        onSendNow: outbox.sendNow,
        isBrowseMode,
        onToggleBrowse: () => setIsBrowseMode((prev) => !prev),
        onBrowseNavigate: setBrowseIndex,
        onRedoProblem: handleRedoProblem, // Allow navigating to other problems during redo
        onCancelRedo: handleCancelRedo, // Return to current session position from redo
        redoLinearIndex: redoState?.linearIndex,
        plan: currentPlan,
      }
    : undefined

  // Build game break HUD data for the slim bar (when on game break)
  const gameBreakHud: GameBreakHudData | undefined = showGameBreak
    ? {
        startTime: gameBreakStartTime,
        maxDurationMs: (gameBreakSettings?.maxDurationMinutes ?? 5) * 60 * 1000,
        onSkip: () => handleGameBreakEnd('skipped'),
      }
    : undefined

  return (
    <PageWithNav navStepsAside={showGameBreak ? 'short-landscape' : 'page'}>
      <AnswerPadProvider>
        <style dangerouslySetInnerHTML={{ __html: SHORT_LANDSCAPE_SESSION_CSS }} />
        {/* One fixed column from the site's bar's bottom to the screen's (the
          top of the screen while that bar steps aside, A41): the slim bar at its own height, then
          the session's box in the rest, so the box starts exactly where the
          bar ends whatever the bar holds (its focus banner, the save pill's
          row; Gitea #51). The bar comes first and keeps its z-index, so its
          popovers and menus open over the box */}
        <div
          data-component="practice-shell"
          data-light={focusLight.level}
          data-light-step={focusLight.dir}
          data-stalled={focusLight.stalled || undefined}
          data-light-help={focusLight.helpOpen || undefined}
          className={css({
            position: 'fixed',
            top: 'var(--app-nav-height)',
            left: 0,
            right: 0,
            bottom: 0,
            display: 'flex',
            flexDirection: 'column',
          })}
        >
          {/* The session's one slim bar, with the game break's HUD in a break (A41) */}
          <SessionBar
            student={player}
            sessionHud={sessionHud}
            gameBreakHud={gameBreakHud}
            focusSkills={focusSkills}
          />

          {/* The session body: the problem's box, then the answer pad (A40),
            below it upright and to its right sideways. The pad keeps its
            keys' size; the box takes the rest */}
          <div
            data-element="session-body"
            className={css({
              flex: '1 1 0',
              minHeight: 0,
              display: 'flex',
              flexDirection: 'column',
              '@media (orientation: landscape)': { flexDirection: 'row' },
            })}
          >
            <main
              data-component="practice-page"
              className={`${css({
                userSelect: 'none',
                flex: '1 1 0',
                minHeight: 0,
                minWidth: 0,
                position: 'relative',
                // Its own layer, as when it was fixed: what is inside (overlays)
                // stays under the bar (z-index 90). Over the answer pad (A44):
                // its overlays (the part transition, a pause, feedback) cover
                // the whole pad, whose abacus face paints in the positioned layer
                zIndex: 1,
                isolation: 'isolate',
                overflow: 'hidden', // Prevent scrolling during practice
              })} no-text-select`}
            >
              <PracticeErrorBoundary studentName={player.name}>
                {showGameBreakResults && gameBreakResults ? (
                  <GameBreakResultsScreen
                    isVisible={showGameBreakResults}
                    results={gameBreakResults}
                    student={{ name: player.name, emoji: player.emoji }}
                    onComplete={handleGameBreakResultsComplete}
                  />
                ) : showGameBreak ? (
                  <GameBreakScreen
                    isVisible={showGameBreak}
                    student={{
                      id: player.id,
                      name: player.name,
                      emoji: player.emoji,
                      color: player.color,
                    }}
                    maxDurationMinutes={gameBreakSettings?.maxDurationMinutes ?? 5}
                    startTime={gameBreakStartTime}
                    onComplete={handleGameBreakEnd}
                    selectionMode={gameBreakSettings?.selectionMode ?? 'kid-chooses'}
                    selectedGame={gameBreakSettings?.selectedGame ?? null}
                    gameConfig={gameBreakGameConfig}
                    enabledGames={gameBreakSettings?.enabledGames}
                    onGameSelected={handleGameBreakStarted}
                    onBreakContextChange={setBreakContext}
                    readyObservers={readyObservers}
                  />
                ) : (
                  <AbacusNoticeGate
                    plan={currentPlan}
                    student={{ name: player.name, emoji: player.emoji, color: player.color }}
                    enabled={!isBrowseMode}
                    // A pause asked for during the notice waits for SessionShell,
                    // which mounts after it; the countdown holds meanwhile
                    paused={
                      manualPauseRequest || (teacherPauseRequest !== null && !teacherResumeRequest)
                    }
                    onShown={handleAbacusNoticeShown}
                    onEnded={sendPartTransitionComplete}
                  >
                    <SessionShell
                      plan={currentPlan}
                      covered={
                        // The part transition is up, or the end-early question:
                        // either way the item is not to be answered and its clock stops
                        endEarlyAsked !== null ||
                        (transitionKey !== null &&
                          transitionParts !== null &&
                          transitionShown?.key === transitionKey)
                      }
                      historicalResults={historicalResults}
                      student={{
                        id: player.id,
                        name: player.name,
                        emoji: player.emoji,
                        color: player.color,
                      }}
                      onAnswer={handleAnswer}
                      onEndEarly={handleEndEarly}
                      onPause={() => setIsPaused(true)}
                      onResume={handleResume}
                      onTimingUpdate={setTimingData}
                      onFocusLight={handleFocusLight}
                      onBroadcastStateChange={setBroadcastState}
                      isBrowseMode={isBrowseMode}
                      browseIndex={browseIndex}
                      onBrowseIndexChange={setBrowseIndex}
                      teacherControl={teacherControl}
                      onTeacherControlHandled={() => setTeacherControl(null)}
                      teacherPauseRequest={teacherPauseRequest}
                      onTeacherPauseHandled={() => setTeacherPauseRequest(null)}
                      teacherResumeRequest={teacherResumeRequest}
                      onTeacherResumeHandled={() => setTeacherResumeRequest(false)}
                      manualPauseRequest={manualPauseRequest}
                      onManualPauseHandled={() => setManualPauseRequest(false)}
                      redoState={redoState}
                      resyncRequest={resyncRequest}
                      pendingTries={pendingTries}
                      outboxDelayed={outbox.snapshot.delayed}
                      onGlitch={outbox.sendGlitch}
                      notice={notice}
                      onRecordRedo={handleRecordRedo}
                      onRedoComplete={() => setRedoState(null)}
                      onCancelRedo={handleCancelRedo}
                      onResultEdited={() => {
                        // Invalidate the session plan query to refetch updated results
                        queryClient.invalidateQueries({
                          queryKey: sessionPlanKeys.active(studentId),
                        })
                      }}
                    />
                  </AbacusNoticeGate>
                )}
                {transitionKey && transitionParts && transitionShown?.key === transitionKey && (
                  <PartTransitionScreen
                    key={transitionShown.key}
                    isVisible
                    previous={transitionParts.previous}
                    next={transitionParts.next}
                    abacusNotice={transitionParts.abacusNotice}
                    countdownStartTime={transitionShown.countdownStartTime}
                    student={{ name: player.name, emoji: player.emoji, color: player.color }}
                    onComplete={handleTransitionScreenDone}
                  />
                )}
              </PracticeErrorBoundary>
            </main>
            <AnswerPad
              collapsed={showGameBreak || showGameBreakResults}
              collapseWhenUnbound={isBrowseMode}
            />
          </div>
          {/* Not over a pause, a part change or a game break: those screens
            cover the box, and the corner button sits over the shell */}
          <AnswerPadCornerButton
            collapsed={
              showGameBreak ||
              showGameBreakResults ||
              isPaused ||
              Boolean(transitionKey && transitionShown?.key === transitionKey)
            }
          />
        </div>

        {endEarlyAsked && (
          <EndEarlyConfirm
            count={outbox.snapshot.pendingTries}
            onWait={() => setEndEarlyAsked(null)}
            onEndAnyway={() => {
              const asked = endEarlyAsked
              setEndEarlyAsked(null)
              void endSession(asked.reason)
            }}
          />
        )}

        {/* Debug panel for socket broadcast state - only visible when visual debug is enabled */}
        <BroadcastDebugPanel
          isConnected={broadcastConnected}
          isBroadcasting={isBroadcasting}
          isRecording={isRecording}
          sessionId={currentPlan.id}
          playerId={studentId}
          recordingId={recordingId}
          broadcastState={
            practiceBroadcast
              ? {
                  phase: practiceBroadcast.phase,
                  isCorrect: practiceBroadcast.isCorrect,
                  currentItem: practiceBroadcast.position.currentItem,
                  broadcast: kindBroadcastFromScreen(currentPlan.parts, practiceBroadcast),
                }
              : null
          }
        />
      </AnswerPadProvider>
    </PageWithNav>
  )
}
