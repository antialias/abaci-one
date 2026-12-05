'use client'

/**
 * Arithmetic's item view (practice-kinds plan §1.3, §4 K5a-3b): a problem on
 * screen and everything a kid does with it, inside the session shell. Moved
 * from `ActiveSession.tsx` with its markup, timings and data attributes
 * unchanged; the shell kept the kind-blind half (the try lifecycle, the
 * submit path and its feedback timing, the do-over, browse, the broadcast,
 * resync, the pause modal and the round interlude).
 *
 * Arithmetic's here: digit entry and help (`useDigitEntry`, called as the
 * shell's child so its effects run before the lifecycle's, A18(2)), the
 * progressive assistance and its auto-pause, the abacus dock and the
 * answer pad's binding (A40), the teacher's abacus control, vision training frames, the slide
 * between problems, and the record and do-over bodies. The problem is drawn
 * by presentation: abacus and visualization vertically, linear as a number
 * sentence.
 */

import { animated, useSpring } from '@react-spring/web'
import { useAbacusDisplay } from '@soroban/abacus-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { DecompositionProvider } from '@/components/decomposition'
import { DebugOverlay } from '@/components/practice/DebugOverlay'
import { AbacusDock } from '@/components/practice/input/AbacusDock'
import { useAnswerPad } from '@/components/practice/input/answerPadBinding'
import { PracticeFeedback, SlideOffFeedback } from '@/components/practice/session/PracticeFeedback'
import type { ItemViewProps } from '@/components/practice/session/sessionKind'
import type { PauseInfo } from '@/components/practice/session/types'
import { useMyAbacus } from '@/contexts/MyAbacusContext'
import { useTheme } from '@/contexts/ThemeContext'
import type { ProblemSlot, SessionPart, SessionPlan } from '@/db/schema/session-plans'
import { useSetRemoteCameraSession } from '@/hooks/useSessionPlan'
import { css } from '../../../../../../styled-system/css'
import { arithmeticPresentationOf } from '../presentations'
import { arithmeticSlotAt, arithmeticSlotOf } from '../session-view'
import type { ArithmeticItem } from '../state'
import { AssistanceDebugPanel } from './AssistanceDebugPanel'
import { generateCoachHint } from './coachHintGenerator'
import { DecompositionSection } from './DecompositionSection'
import { LinearProblem } from './LinearProblem'
import { PracticeHelpOverlay } from './PracticeHelpOverlay'
import { ProblemDebugPanel } from './ProblemDebugPanel'
import { ProgressiveAssistanceUI } from './ProgressiveAssistanceUI'
import { PurposeBadge } from './PurposeBadge'
import {
  type AttemptInput,
  type DigitEntryPhase,
  findMatchedPrefixIndex,
  type InitialProblemData,
  type OutgoingAttempt,
  useDigitEntry,
} from './useDigitEntry'
import { useProgressiveAssistance } from './useProgressiveAssistance'
import { VerticalProblem, verticalFitMinBoxPx, verticalProblemRows } from './VerticalProblem'
import { isTypingTarget } from '@/components/practice/input/isTypingTarget'

/** Arithmetic's item view props: the shell's, over arithmetic's try types. */
export type ArithmeticItemViewProps = ItemViewProps<
  InitialProblemData,
  AttemptInput,
  OutgoingAttempt,
  DigitEntryPhase,
  number
>

/**
 * Identity of the problem an attempt answers, as the server matches it: the
 * attempt's own part, slot and round, never the plan's current ones (which
 * lag one problem behind an optimistic advance), plus the try id minted when
 * the problem was shown (the server records a try id once).
 */
export function answeredProblemIdentity(parts: SessionPlan['parts'], attempt: AttemptInput) {
  return {
    tryId: attempt.tryId,
    partIndex: attempt.partIndex,
    slotId: arithmeticSlotAt(parts, attempt.partIndex, attempt.slotIndex)?.slotId ?? '',
    slotIndex: attempt.slotIndex,
    epochNumber: attempt.epochNumber ?? 0,
  }
}

/** How each presentation draws its problem. */
const PRESENTATION_DISPLAY: Record<string, 'vertical' | 'linear'> = {
  abacus: 'vertical',
  visualization: 'vertical',
  linear: 'linear',
}

/** The problem display of a part's presentation (its `format` for an id this table lacks). */
function presentationDisplayOf(part: SessionPart): 'vertical' | 'linear' {
  return (
    PRESENTATION_DISPLAY[arithmeticPresentationOf(part)] ??
    (part.format === 'vertical' ? 'vertical' : 'linear')
  )
}

/**
 * Calculate the number of abacus columns needed to compute a problem.
 *
 * This considers all intermediate running totals as we progress through the terms,
 * not just the final answer. For subtraction (e.g., 87 - 45 = 42), we need
 * enough columns for the minuend (87), not just the answer (42).
 */
function calculateAbacusColumns(terms: number[]): number {
  if (terms.length === 0) return 1

  let runningTotal = 0
  let maxAbsValue = 0

  for (const term of terms) {
    runningTotal += term
    maxAbsValue = Math.max(maxAbsValue, Math.abs(runningTotal))
  }

  return Math.max(1, String(maxAbsValue).length)
}

/**
 * Owner toggle: show the "…" partial-answer cue on LINEAR problems (renders "…"
 * instead of "=" while the typed number equals a running subtotal). It's a generic
 * "you're mid-calculation, keep going" hint — not a bead widget — so it stays on.
 * Flip to false to make linear show only "=".
 */
const SHOW_LINEAR_PREFIX_HINT = true

/** The coach's panel in the right column, beside the centred problem */
const PANEL_BESIDE = {
  gridColumn: 3,
  gridRow: 1,
  justifySelf: 'start',
  maxWidth: '280px',
  marginBottom: 0,
} as const

export function ArithmeticItemView({
  plan,
  student,
  historicalResults,
  state,
  lifecycle,
  channel,
  feedback,
  redo,
  itemKey,
  shown,
  slidePending,
  handle,
  hidden,
  banner,
  overlays,
  note,
  teacherControl,
  onTeacherControlHandled,
  debug,
}: ArithmeticItemViewProps) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'

  // Check if abacus is docked (to force show submit button)
  const {
    isDockedByUser,
    requestDock,
    undock,
    dock,
    setDockedValue,
    visionConfig,
    captureTrainingColumns,
    setVisionRemoteSession,
  } = useMyAbacus()

  // Mutation for saving remote camera session ID to the session plan
  const setRemoteCameraSessionMutation = useSetRemoteCameraSession()

  // Track whether we've synced from DB to avoid infinite loops
  const hasInitializedRemoteSessionRef = useRef(false)
  const lastSyncedRemoteSessionRef = useRef<string | null>(null)

  // Sync remote camera session ID between session plan (DB) and vision config (context)
  useEffect(() => {
    // On mount: sync from DB to context if plan has a remote camera session
    if (!hasInitializedRemoteSessionRef.current) {
      hasInitializedRemoteSessionRef.current = true
      if (plan.remoteCameraSessionId) {
        setVisionRemoteSession(plan.remoteCameraSessionId)
        lastSyncedRemoteSessionRef.current = plan.remoteCameraSessionId
      }
      return
    }

    // After initialization: sync from context to DB when it changes
    const currentRemoteSession = visionConfig.remoteCameraSessionId
    if (currentRemoteSession !== lastSyncedRemoteSessionRef.current) {
      lastSyncedRemoteSessionRef.current = currentRemoteSession
      setRemoteCameraSessionMutation.mutate({
        playerId: student.id,
        planId: plan.id,
        remoteCameraSessionId: currentRemoteSession,
      })
    }
  }, [
    plan.id,
    plan.remoteCameraSessionId,
    student.id,
    visionConfig.remoteCameraSessionId,
    setVisionRemoteSession,
    setRemoteCameraSessionMutation,
  ])

  // Get abacus display config (for physical abacus column count in vision mode)
  const { config: abacusDisplayConfig } = useAbacusDisplay()

  // Track which problems have had training data collected (one frame per problem)
  const trainingDataCollectedRef = useRef<Set<string>>(new Set())

  // Vision training data (A23.5): the camera's columns are captured at
  // submit, whatever the screen's verdict (later would capture the next
  // problem's beads), and held for the server's: sent on a settled correct,
  // discarded otherwise (a sample labelled by a corrected verdict is a bad
  // sample). Returns the send, or null when there is nothing to send.
  const captureVisionTrainingData = useCallback(
    (correctAnswer: number, slotIndex: number): (() => Promise<void>) | null => {
      // Only collect if vision is enabled and docked
      if (!visionConfig.enabled || !isDockedByUser) return null

      // Create a unique key for this problem to avoid duplicate collection
      const problemKey = `${plan.id}-${slotIndex}`
      if (trainingDataCollectedRef.current.has(problemKey)) return null

      // Get column count from display config (physicalAbacusColumns for vision detection)
      const columnCount = abacusDisplayConfig?.physicalAbacusColumns ?? 5

      // Capture the current column images
      const columns = captureTrainingColumns(columnCount)
      if (!columns || columns.length === 0) {
        return null
      }

      return () => sendVisionTrainingData(problemKey, columns, correctAnswer)
    },
    [visionConfig.enabled, isDockedByUser, plan.id, captureTrainingColumns, abacusDisplayConfig]
  )

  // Send a captured sample to the collection API (fire and forget)
  const sendVisionTrainingData = useCallback(
    async (problemKey: string, columns: unknown[], correctAnswer: number) => {
      if (trainingDataCollectedRef.current.has(problemKey)) return
      // Mark as collected before sending (to avoid race conditions)
      trainingDataCollectedRef.current.add(problemKey)

      // Send to the collection API (fire and forget - don't block the UI)
      try {
        const response = await fetch('/api/vision-training/collect', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            columns,
            correctAnswer,
            playerId: student.id,
            sessionId: plan.id,
          }),
        })
        if (!response.ok) {
          return
        }
      } catch {
        return
      }
    },
    [plan.id, student.id]
  )

  // The item the plan shows, as the shell derived it (the kind's expectedItem
  // over the part's state; it accounts for retry rounds)
  const shownItem = shown?.item as ArithmeticItem | undefined
  const currentProblemInfo = shownItem?.problem
    ? { ...shownItem, problem: shownItem.problem }
    : null

  // Redo mode: the item being redone, by its id
  const isInRedoMode = redo?.isActive ?? false
  const redoItem = useMemo(
    () => (redo?.isActive ? arithmeticSlotOf(plan.parts[redo.partIndex], redo.itemId) : null),
    [redo, plan.parts]
  )
  const redoSlot = redoItem?.slot ?? null

  // LINEAR parts drop the bead-help scaffolding (prefix-sum / disambiguation / help
  // coach): the horizontal number sentence uses free digit entry + a forced submit.
  // The working abacus itself is a SEPARATE concern (see showAbacusDock / useAbacus):
  // it stays ON during the linear-with-abacus ramp and only goes away for mental
  // (post-gate) linear. Keyed off the part of the problem the shell loads (a
  // do-over's part when one is on screen), which matches the on-screen problem
  // even in redo mode.
  const activePartIndex =
    isInRedoMode && redo && redoSlot?.problem ? redo.partIndex : plan.currentPartIndex
  // One source for the layout and the help scaffolding: the part's presentation
  const activePart = plan.parts[activePartIndex]
  const isLinearActive = activePart ? presentationDisplayOf(activePart) === 'linear' : false

  // Digit entry and help, over the phase the shell's lifecycle holds. Called
  // here, in the shell's child, so its effects run before the lifecycle's
  // (practice-kinds A18(2)).
  const {
    helpContext,
    showHelpOverlay,
    prefixSums,
    prefixMatch,
    matchedPrefixIndex,
    shouldAutoSubmit,
    ambiguousHelpTermIndex,
    handleDigit,
    handleBackspace,
    enterHelpMode,
    exitHelpMode,
    clearAnswer,
    setAnswer,
  } = useDigitEntry(state, { disableAbacusScaffolding: isLinearActive })

  const {
    phase,
    attempt,
    outgoingAttempt,
    canAcceptInput,
    showAsCompleted,
    showInputArea,
    showFeedback,
    inputIsFocused,
    isPaused,
    isSubmitting,
    completeTransition,
  } = lifecycle

  // Format of the OUTGOING problem's part (may differ from the current part at a
  // part boundary), so the sliding-away problem keeps its own vertical/linear shape.
  const outgoingPart = outgoingAttempt != null ? plan.parts[outgoingAttempt.partIndex] : undefined
  const outgoingFormat = outgoingPart ? presentationDisplayOf(outgoingPart) : undefined

  // Progressive assistance state machine — subsumes auto-pause timer
  const handleAutoPause = useCallback(
    (info: PauseInfo) => {
      channel.pause(info)
    },
    [channel]
  )

  // Combine historical results from prior sessions with current session results.
  // Historical data provides the baseline for threshold calculation from session start;
  // current session results refine it as the student answers more problems.
  const thresholdResults = useMemo(
    () => [...(historicalResults ?? []), ...plan.results],
    [historicalResults, plan.results]
  )

  const assistance = useProgressiveAssistance({
    attempt: attempt
      ? {
          startTime: attempt.startTime,
          accumulatedPauseMs: attempt.accumulatedPauseMs,
          problem: {
            terms: attempt.problem.terms,
            generationTrace: attempt.problem.generationTrace,
          },
        }
      : null,
    results: thresholdResults,
    problemTermsCount: attempt?.problem?.terms?.length ?? 0,
    isPaused,
    onAutoPause: handleAutoPause,
  })

  // The shell resumes the session (the kid or the teacher): the assistance
  // machine hears it first, as it always has
  handle.current = { onResumed: assistance.onResumed }

  // Sync assistance machine with interaction phase transitions
  const prevPhaseRef = useRef(phase.phase)
  useEffect(() => {
    const prev = prevPhaseRef.current
    const curr = phase.phase
    prevPhaseRef.current = curr

    // Entered help mode
    if (curr === 'helpMode' && prev !== 'helpMode') {
      assistance.onHelpEntered()
    }
    // Exited help mode
    if (prev === 'helpMode' && curr !== 'helpMode') {
      assistance.onHelpExited()
    }
  }, [phase.phase, assistance.onHelpEntered, assistance.onHelpExited])

  // Notify assistance machine when problem changes
  const prevActiveProblemKeyRef = useRef(itemKey)
  useEffect(() => {
    const prevKey = prevActiveProblemKeyRef.current
    const currKey = itemKey
    prevActiveProblemKeyRef.current = currKey

    if (prevKey !== undefined && currKey !== prevKey) {
      assistance.onProblemChanged()
    }
  }, [itemKey, assistance.onProblemChanged])

  // Handle teacher abacus control events
  useEffect(() => {
    if (!teacherControl) return

    // Only handle controls during problem-solving phases
    const isInputPhase =
      phase.phase === 'inputting' ||
      phase.phase === 'awaitingDisambiguation' ||
      phase.phase === 'helpMode'

    if (!isInputPhase || !attempt) {
      onTeacherControlHandled?.()
      return
    }

    switch (teacherControl.type) {
      case 'set-value':
        // Teacher sets the abacus to a specific value
        // Update both the docked abacus value AND the answer input
        setDockedValue(teacherControl.value)
        setAnswer(String(teacherControl.value))
        break
      case 'show-abacus':
        // Request dock with animation (triggers MyAbacus to animate into dock)
        if (!isDockedByUser && dock) {
          requestDock()
        }
        break
      case 'hide-abacus':
        // Undock the MyAbacus
        if (isDockedByUser) {
          undock()
        }
        break
    }

    // Clear the control after handling
    onTeacherControlHandled?.()
  }, [
    teacherControl,
    phase.phase,
    attempt,
    setAnswer,
    setDockedValue,
    isDockedByUser,
    dock,
    requestDock,
    undock,
    onTeacherControlHandled,
  ])

  // Track which help elements have been individually dismissed
  // These reset when entering a new help session (helpContext changes)
  const [helpAbacusDismissed, setHelpAbacusDismissed] = useState(false)
  const [helpPanelDismissed, setHelpPanelDismissed] = useState(false)
  // Track when answer is fading out (for dream sequence)
  const [answerFadingOut, setAnswerFadingOut] = useState(false)
  // The reveal policy the shell captured at submit, so feedback is stable
  // even if the plan advances (before any submit: reveal)
  const showCorrectAnswerOnIncorrect = feedback?.showAnswer ?? true
  // The lifecycle's result for the try in feedback: the screen's verdict,
  // settled to the server's when the reply is in (A23.5); one value for the
  // ✓/✕, the answer box and the slide-off
  const settledResult = phase.phase === 'showingFeedback' ? phase.result : undefined

  const handleDigitWithTimerReset = useCallback(
    (digit: string) => {
      assistance.onDigitTyped()
      handleDigit(digit)
    },
    [handleDigit, assistance.onDigitTyped]
  )

  // Reset dismissed states when help context changes (new help session)
  useEffect(() => {
    if (helpContext) {
      setHelpAbacusDismissed(false)
      setHelpPanelDismissed(false)
      setAnswerFadingOut(false)
    }
  }, [helpContext])

  // Exit help mode when both help elements are dismissed
  useEffect(() => {
    if (showHelpOverlay && helpAbacusDismissed && helpPanelDismissed) {
      exitHelpMode()
    }
  }, [showHelpOverlay, helpAbacusDismissed, helpPanelDismissed, exitHelpMode])

  // The item card: its own scroll box (content taller than the card scrolls)
  const [cardEl, setCardEl] = useState<HTMLDivElement | null>(null)
  // The help panel: the bead bubble keeps off it (A41)
  const [helpPanelEl, setHelpPanelEl] = useState<HTMLDivElement | null>(null)

  // A new item starts at the card's top (the card itself stays mounted from
  // item to item, so its scroll would carry over)
  useLayoutEffect(() => {
    if (cardEl) cardEl.scrollTop = 0
  }, [itemKey, cardEl])

  // When help opens on a card too short for it, scroll once so the row being
  // worked on is at the top of what shows, the help abacus under it; when
  // help closes, back to the top. Layout effect: the help's rows are laid
  // out by now, and the kid never sees the unscrolled frame
  const helpOpen = showHelpOverlay && !!helpContext
  const helpWasOpen = useRef(false)
  useLayoutEffect(() => {
    const opened = helpOpen && !helpWasOpen.current
    const closed = !helpOpen && helpWasOpen.current
    helpWasOpen.current = helpOpen
    if (!cardEl) return
    if (closed) cardEl.scrollTop = 0
    if (!opened || cardEl.scrollHeight <= cardEl.clientHeight) return
    const row = cardEl.querySelector(
      '[data-element="problem-container"] [data-term-status="current"]'
    )
    if (!row) return
    const SCROLL_PADDING = 8
    cardEl.scrollTop +=
      row.getBoundingClientRect().top - cardEl.getBoundingClientRect().top - SCROLL_PADDING
  }, [helpOpen, cardEl])

  // Refs for measuring problem widths during animation
  const outgoingRef = useRef<HTMLDivElement>(null)
  const activeRef = useRef<HTMLDivElement>(null)

  // Store the centering offset value for the animation end
  const centeringOffsetRef = useRef(0)

  // Spring for problem transition animation
  const [trackSpring, trackApi] = useSpring(() => ({
    x: 0,
    outgoingOpacity: 1,
    activeOpacity: 1,
    config: { tension: 200, friction: 26 },
  }))

  // Apply centering offset before paint to prevent jank. The shell sets
  // `slidePending` when it starts a transition to the next problem.
  useLayoutEffect(() => {
    if (slidePending.current && outgoingRef.current) {
      const outgoingWidth = outgoingRef.current.offsetWidth
      const gap = 32 // 2rem gap
      const centeringOffset = (outgoingWidth + gap) / 2
      centeringOffsetRef.current = centeringOffset

      // Set initial position to compensate for flexbox centering
      trackApi.set({
        x: centeringOffset,
        outgoingOpacity: 1,
        activeOpacity: 0,
      })

      slidePending.current = false

      // Start fade-in of new problem
      trackApi.start({
        activeOpacity: 1,
        config: { tension: 200, friction: 26 },
      })

      // Start slide after a brief moment (150ms)
      setTimeout(() => {
        trackApi.start({
          x: -centeringOffset,
          outgoingOpacity: 0,
          config: { tension: 170, friction: 22 },
          onRest: () => {
            // Outgoing is now invisible - complete the transition
            flushSync(() => {
              completeTransition()
            })
            trackApi.set({ x: 0, outgoingOpacity: 1, activeOpacity: 1 })
          },
        })
      }, 150)
    }
  }, [outgoingAttempt, trackApi, completeTransition, slidePending])

  // Current part from the plan; the item on it from the shell (original
  // slots and retry rounds alike)
  const currentPart = plan.parts[plan.currentPartIndex] as SessionPart | undefined
  const regularSlot: ProblemSlot | undefined = currentProblemInfo
    ? {
        slotId: currentProblemInfo.slotId,
        index: currentProblemInfo.originalSlotIndex,
        purpose: currentProblemInfo.purpose,
        problem: currentProblemInfo.problem,
        constraints: {},
      }
    : undefined

  // Use redo slot when in redo mode, otherwise regular slot
  const currentSlot = isInRedoMode && redoSlot ? redoSlot : regularSlot

  // Retry epoch tracking
  const inRetryEpoch = currentProblemInfo ? currentProblemInfo.retryIndex !== null : false
  const retryEpochNumber = currentProblemInfo?.epochNumber ?? 0

  // Auto-trigger help when an unambiguous prefix sum is detected
  // The awaitingDisambiguation phase handles the timer and auto-transitions to helpMode when it expires
  // This effect only handles the inputting phase case for unambiguous matches
  // DISABLED when abacus is docked - user controls when to submit, help triggers on submit if needed
  useEffect(() => {
    // LINEAR parts never auto-trigger bead help (a ramp part keeps the physical
    // abacus, but its help stays bead-free). The hook's enterHelpMode is already
    // a no-op for linear; this avoids the wasted work.
    if (isLinearActive) return
    // Skip auto-help when abacus is docked - user has manual control
    if (isDockedByUser) return

    // Only handle unambiguous prefix matches in inputting phase
    // Ambiguous cases are handled by awaitingDisambiguation phase, which auto-transitions to helpMode
    if (phase.phase !== 'inputting') return

    // Skip ambiguous matches - they should go through awaitingDisambiguation flow
    if (prefixMatch.isAmbiguous) return

    // For unambiguous matches, trigger immediately
    if (matchedPrefixIndex >= 0 && matchedPrefixIndex < prefixSums.length - 1) {
      const newConfirmedCount = matchedPrefixIndex + 1
      if (newConfirmedCount < phase.attempt.problem.terms.length) {
        enterHelpMode(newConfirmedCount)
      }
    }
  }, [
    phase,
    prefixMatch,
    matchedPrefixIndex,
    prefixSums.length,
    enterHelpMode,
    isDockedByUser,
    isLinearActive,
  ])

  // Handle when student reaches target value on help abacus
  // Sequence: show target value → dismiss abacus → show value in answer boxes → fade to empty → exit
  const handleTargetReached = useCallback(() => {
    if (phase.phase !== 'helpMode' || !helpContext) return

    // Notify assistance machine that a help term was completed
    assistance.onHelpTermCompleted(helpContext.termIndex)

    // Step 1: Set the answer to the target value (shows in answer boxes behind abacus)
    setAnswer(String(helpContext.targetValue))

    // Step 2: After a brief moment, dismiss the help abacus to reveal the answer
    setTimeout(() => {
      setHelpAbacusDismissed(true)

      // Step 3: After abacus fades out (300ms), answer boxes are visible with target value
      // Wait 1 second to let user see the result
      setTimeout(() => {
        // Step 4: Start fading out the answer
        setAnswerFadingOut(true)

        // Step 5: After fade-out completes (300ms), clear and exit
        setTimeout(() => {
          clearAnswer()
          setAnswerFadingOut(false)
          exitHelpMode()
        }, 300) // Match fade-out duration
      }, 1000) // Show target value in answer boxes for 1 second
    }, 600) // Brief pause to see success state on abacus
  }, [
    phase.phase,
    helpContext,
    setAnswer,
    clearAnswer,
    exitHelpMode,
    assistance.onHelpTermCompleted,
  ])

  // Handle value change from the docked abacus
  const handleAbacusDockValueChange = useCallback(
    (newValue: number) => {
      // When the abacus shows the correct answer, set it and auto-submit will trigger
      setAnswer(String(newValue))
    },
    [setAnswer]
  )

  // Handle submit: arithmetic's checks, then the shell's submit path (the
  // verdict, the write, the feedback and where the screen goes next)
  const handleSubmit = useCallback(async () => {
    // Allow submitting from inputting, awaitingDisambiguation, or helpMode
    if (
      phase.phase !== 'inputting' &&
      phase.phase !== 'awaitingDisambiguation' &&
      phase.phase !== 'helpMode'
    ) {
      return
    }
    if (!phase.attempt.userAnswer) return

    const attemptData = phase.attempt
    const answerNum = parseInt(attemptData.userAnswer, 10)
    if (Number.isNaN(answerNum)) return

    // ✓ on a running total (an intermediate prefix sum), not already in
    // help: help for that term instead of a submit, docked or not (A40; it
    // was the docked abacus's rule). Linear has no bead help
    // (`enterHelpMode` is a no-op there), so there ✓ sends it as a try.
    // NOTE: We use findMatchedPrefixIndex which correctly handles the case where an
    // intermediate prefix sum equals the final answer (e.g., 65-34-15+33-18=31 where
    // prefixSums = [65, 31, 16, 49, 31] - indexOf(31) would return 1, not 4)
    if (phase.phase !== 'helpMode' && !isLinearActive) {
      const prefixMatch = findMatchedPrefixIndex(attemptData.userAnswer, prefixSums)
      // helpTermIndex >= 0 means this is an intermediate prefix sum, not the final answer
      if (prefixMatch.matchedIndex >= 0 && prefixMatch.helpTermIndex >= 0) {
        enterHelpMode(prefixMatch.helpTermIndex)
        return
      }
    }

    const inHelpMode = phase.phase === 'helpMode'
    let visionSample: (() => Promise<void>) | null = null
    await channel.submit(attemptData, {
      answer: answerNum,
      // The capture-time timing guard (#156) caps at this child's auto-pause threshold
      capMs: assistance.machineState.context.thresholds.autoPauseMs,
      onVerdict: (isCorrect) => {
        // Notify assistance machine of incorrect answer
        if (!isCorrect) {
          assistance.onWrongAnswer()
        }

        // Capture the vision training columns now, whatever the verdict
        visionSample = captureVisionTrainingData(attemptData.problem.answer, attemptData.slotIndex)
      },
      onSettled: (isCorrect) => {
        // Sent on the server's correct, discarded otherwise (fire-and-forget)
        if (isCorrect === true) void visionSample?.()
        visionSample = null
      },
      resultOf: ({ isCorrect, timing, hiddenTimeExcludedMs }) => ({
        // The round tells the server a resubmit from the next try of the same slot
        ...answeredProblemIdentity(plan.parts, attemptData),
        problem: attemptData.problem,
        studentAnswer: answerNum,
        // The screen's own check, for display (the markers). Never sent: the
        // try goes as record_try, and the server is the only judge
        // (practice-kinds K4, amendments A1, A15)
        isCorrect,
        ...timing,
        hiddenTimeExcludedMs,
        skillsExercised: attemptData.problem.skillsRequired,
        usedOnScreenAbacus: inHelpMode,
        incorrectAttempts: assistance.machineState.context.wrongAttemptCount,
        hadHelp: inHelpMode || assistance.machineState.context.helpedTermIndices.size > 0,
      }),
    })
  }, [
    phase,
    channel,
    plan.parts,
    prefixSums,
    enterHelpMode,
    isLinearActive,
    captureVisionTrainingData,
    assistance.onWrongAnswer,
    assistance.machineState.context.wrongAttemptCount,
    assistance.machineState.context.helpedTermIndices,
    assistance.machineState.context.thresholds,
  ])

  // Auto-submit when correct answer is entered
  useEffect(() => {
    if (shouldAutoSubmit) {
      handleSubmit()
    }
  }, [shouldAutoSubmit, handleSubmit])

  // Debug submit: set answer then submit after React commits the state update
  const debugSubmitInFlightRef = useRef(false)
  const handleSubmitRef = useRef(handleSubmit)
  handleSubmitRef.current = handleSubmit
  const debugSubmit = useCallback(
    (value: number) => {
      if (debugSubmitInFlightRef.current) return
      debugSubmitInFlightRef.current = true
      flushSync(() => {
        setAnswer(String(value))
      })
      // Use rAF to ensure React has committed the state before calling handleSubmit
      requestAnimationFrame(() => {
        handleSubmitRef.current()
        // Reset guard after submission completes (allow next submit after delay)
        setTimeout(() => {
          debugSubmitInFlightRef.current = false
        }, 2000)
      })
    },
    [setAnswer]
  )

  // Physical keys: taken whenever the item listens, whether or not the
  // answer pad is on screen (A40)
  useEffect(() => {
    if (!canAcceptInput) return

    const handleKeyDown = (e: KeyboardEvent) => {
      // A text field keeps its own keys (the shared rule, A40)
      if (isTypingTarget(e.target)) return
      // Escape or Delete/Backspace exits help mode when in help mode
      if (e.key === 'Escape') {
        e.preventDefault()
        if (showHelpOverlay) {
          exitHelpMode()
        }
        return
      }
      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault()
        if (showHelpOverlay) {
          exitHelpMode()
        } else {
          handleBackspace()
        }
        return
      }
      if (e.key === 'Enter') {
        e.preventDefault()
        handleSubmit()
      } else if (/^[0-9]$/.test(e.key)) {
        handleDigitWithTimerReset(e.key)
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [
    canAcceptInput,
    handleSubmit,
    handleDigitWithTimerReset,
    handleBackspace,
    showHelpOverlay,
    exitHelpMode,
  ])

  // Auto-pause is now handled by the progressive assistance state machine
  // (useProgressiveAssistance hook, TIMER_AUTO_PAUSE event)

  // Handle skip (from progressive assistance): the shell shows the correct
  // answer, records the skip and moves on (a do-over's skip cancels it)
  const handleSkip = useCallback(async () => {
    if (!attempt) return
    await channel.skip(attempt, {
      // Same capture-time timing guard (#156) as a submit — a skip after a
      // long idle/backgrounded stretch must not store an unbounded response time
      capMs: assistance.machineState.context.thresholds.autoPauseMs,
      // Show the correct answer briefly
      reveal: () => setAnswer(String(attempt.problem.answer)),
      // Record as incorrect with help
      resultOf: ({ timing, hiddenTimeExcludedMs }) => ({
        ...answeredProblemIdentity(plan.parts, attempt),
        problem: attempt.problem,
        studentAnswer: attempt.problem.answer, // Record the correct answer
        // The screen's own check, for display; never sent (K4, amendment A15)
        isCorrect: false,
        // Sent as the envelope's outcome (practice-kinds §3.3)
        outcome: 'skipped' as const,
        ...timing,
        hiddenTimeExcludedMs,
        skillsExercised: attempt.problem.skillsRequired,
        usedOnScreenAbacus: false,
        incorrectAttempts: assistance.machineState.context.wrongAttemptCount,
        hadHelp: true,
        helpTrigger: 'manual' as const,
      }),
    })
  }, [
    attempt,
    channel,
    plan.parts,
    setAnswer,
    assistance.machineState.context.wrongAttemptCount,
    assistance.machineState.context.thresholds,
  ])

  // Handle help requested from progressive assistance UI
  const handleHelpFromAssistance = useCallback(() => {
    // LINEAR parts have no bead help to request (ramp parts included).
    if (isLinearActive) return
    enterHelpMode(0)
  }, [enterHelpMode, isLinearActive])

  // The answer pad (A40): ✓ always there; what a press does is this view's
  // (auto-submit of a right answer and the refusal of wrong digits stay)
  useAnswerPad(
    hidden || !showInputArea || isPaused
      ? null
      : {
          keys: 'full',
          enabled: canAcceptInput && !isSubmitting,
          onDigit: handleDigitWithTimerReset,
          onBackspace: handleBackspace,
          onSubmit: handleSubmit,
        }
  )

  // Loading or browsing: the shell draws its own screen; this view's hooks
  // keep running (the help thresholds are computed once, on mount)
  if (hidden || !currentPart || !attempt) return null

  // Check if we should show the abacus dock. The working abacus shows for abacus mode
  // AND the linear-with-abacus ramp phase — the planner sets useAbacus on ramp-linear
  // parts and clears it for mental (post-gate) linear, so keying off useAbacus covers
  // all three cases (abacus / ramp-linear = on, visualization / mental-linear = off).
  const showAbacusDock = currentPart.useAbacus && !showHelpOverlay
  // The coach's panel (never beside a LINEAR problem: help mode can't be
  // entered for linear, so showHelpOverlay is already false; this
  // hard-guarantees it)
  const showHelpPanel = !isLinearActive && showHelpOverlay && !!helpContext && !helpPanelDismissed
  // The problem's widest row in digits, as VerticalProblem counts it: the
  // panel's room beside the problem depends on the problem's width
  const problemDigits = Math.min(
    6,
    Math.max(
      ...attempt.problem.terms.map((t) => Math.abs(t).toString().length),
      ...prefixSums.map((v) => Math.abs(v).toString().length),
      attempt.userAnswer.length || 1,
      attempt.problem.answer.toString().length
    )
  )
  // The column fills its box (input step 3): its digits sized from the room
  // the card leaves, between 16px and 32px; with the coach's help open, the
  // help's own layout as before
  const isVertical = presentationDisplayOf(currentPart) === 'vertical'
  const fitColumn = isVertical && !showHelpOverlay
  // The floating abacus button's corner kept clear (--fab-clear, the
  // practice page's): beside the dock, the dock's column holds it; a column
  // without the dock keeps out of its side; a sentence keeps above it. With
  // the coach's help open, the help's own layout as before (its panel needs
  // the card's width)
  const fabClear = showAbacusDock || showHelpOverlay ? 'none' : isVertical ? 'x' : 'y'

  return (
    <div
      data-component="active-session"
      data-status={isPaused ? 'paused' : 'active'}
      data-phase={phase.phase}
      data-part-type={currentPart.type}
      data-fit={fitColumn ? 'column' : undefined}
      className={css({
        display: 'flex',
        flexDirection: 'column',
        gap: { base: '0.75rem', md: '1rem' },
        // A packed column: the room is the digits' (input step 3)
        '&[data-fit="column"]': { gap: '0.25rem', paddingTop: '0.25rem', paddingBottom: '0.25rem' },
        padding: { base: '0.5rem', md: '1rem' },
        // The whole box the answer pad leaves (input step 3)
        height: '100%',
        overflow: 'hidden',
        // A phone held sideways (Gitea #54): the box is short, the gaps small
        '@media (orientation: landscape) and (max-height: 500px)': {
          gap: '0.25rem',
          padding: '0.25rem',
        },
      })}
    >
      {/* Problem + Dock row container */}
      <div
        data-section="problem-dock-row"
        className={css({
          display: 'flex',
          flexDirection: 'row',
          gap: '1.5rem',
          flex: 1,
          minHeight: 0,
          alignItems: 'stretch',
        })}
      >
        {/* Problem display */}
        <div
          data-section="problem-area"
          data-fit={fitColumn ? 'column' : undefined}
          data-fab-clear={fabClear}
          ref={setCardEl}
          className={css({
            position: 'relative',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: { base: '0.75rem', md: '1rem' },
            flex: showAbacusDock ? '1 1 60%' : '1 1 100%',
            minHeight: 0,
            minWidth: 0,
            paddingTop: { base: '1rem', md: '2rem' },
            paddingRight: { base: '1rem', md: '2rem' },
            paddingBottom: { base: '1rem', md: '1.5rem' },
            paddingLeft: { base: '1rem', md: '2rem' },
            backgroundColor: isDark ? 'gray.800' : 'white',
            borderRadius: '16px',
            boxShadow: 'md',
            // Content taller than the card (a column at its floor, the
            // coach's panel under the problem on a narrow phone) scrolls from
            // its top; the problem's box (problem-with-help) takes the room
            // the rest leaves, and centres the problem in it
            justifyContent: 'flex-start',
            overflowX: 'hidden',
            overflowY: 'auto',
            // A phone held sideways (Gitea #54): smaller gaps and padding
            '@media (orientation: landscape) and (max-height: 500px)': {
              gap: '0.25rem',
              paddingTop: '0.375rem',
              paddingRight: '0.5rem',
              paddingBottom: '0.375rem',
              paddingLeft: '0.5rem',
            },
            // A packed column (input step 3): little padding, the room is the digits'
            '&[data-fit="column"]': {
              gap: '0.25rem',
              paddingTop: { base: '0.375rem', md: '1.25rem' },
              paddingBottom: { base: '0.25rem', md: '1.25rem' },
            },
            // Clear of the floating abacus button (--fab-clear): a column
            // keeps out of the button's side, both sides so it stays centred
            '&[data-fab-clear="x"]': {
              paddingLeft: 'max(1rem, calc(var(--fab-clear, 0px) - 1rem))',
              paddingRight: 'max(1rem, calc(var(--fab-clear, 0px) - 1rem))',
            },
            // A sentence keeps above it (the skip row under the card is part of the room)
            '&[data-fab-clear="y"]': {
              paddingBottom: 'max(1rem, calc(var(--fab-clear, 0px) - 4rem))',
            },
          })}
        >
          {/* The shell's do-over banner */}
          {banner}

          {/* Purpose badge with tooltip - shows retry indicator when in retry epoch */}
          {currentSlot && !isInRedoMode && (
            <div
              data-element="purpose-retry-container"
              data-place={fitColumn && showAbacusDock ? 'row' : 'corner'}
              // In the card's top-left corner (input step 3), out of the
              // problem's way: a column centred in a wide card passes beside
              // it; beside the dock the card is narrow and the column fills its
              // width, so the tag keeps its own row at the card's top left
              className={css({
                position: 'absolute',
                top: { base: '0.375rem', md: '0.75rem' },
                left: { base: '0.375rem', md: '0.75rem' },
                zIndex: 1,
                display: 'flex',
                alignItems: 'center',
                gap: '0.375rem',
                '&[data-place="row"]': {
                  position: 'static',
                  alignSelf: 'flex-start',
                  flexShrink: 0,
                  marginTop: { base: '-0.125rem', md: '-0.5rem' },
                  marginLeft: { base: '-0.625rem', md: '-1.25rem' },
                },
              })}
            >
              {/* Retry indicator badge */}
              {inRetryEpoch && (
                <div
                  data-element="retry-indicator"
                  data-epoch={retryEpochNumber}
                  className={css({
                    padding: '0.25rem 0.75rem',
                    borderRadius: '20px',
                    fontSize: '0.75rem',
                    fontWeight: 'bold',
                    textTransform: 'uppercase',
                    backgroundColor: isDark ? 'red.900' : 'red.100',
                    color: isDark ? 'red.200' : 'red.700',
                    border: '1px solid',
                    borderColor: isDark ? 'red.700' : 'red.300',
                  })}
                >
                  Retry {retryEpochNumber}/2
                </div>
              )}
              <PurposeBadge purpose={currentSlot.purpose} slot={currentSlot} />
            </div>
          )}

          {/* Problem display - centered, with help panel positioned outside */}
          <div
            data-element="problem-with-help"
            data-fit={fitColumn ? 'column' : undefined}
            style={
              fitColumn
                ? {
                    minHeight: `${verticalFitMinBoxPx(
                      verticalProblemRows(
                        attempt.problem.terms.length,
                        settledResult === 'incorrect' && showCorrectAnswerOnIncorrect
                      )
                    )}px`,
                  }
                : undefined
            }
            className={css({
              display: 'flex',
              justifyContent: 'center',
              // The room the card leaves, the problem centred in it; a column
              // taller than it keeps its top in reach (safe)
              alignItems: 'safe center',
              flex: '1 0 auto',
              width: '100%',
              // Query container for LinearProblem's fit-to-width font size (100cqw).
              containerType: 'inline-size',
              // With the coach's help, the problem at the top, the help under or beside
              '&[data-help="open"]': { alignItems: 'flex-start' },
              // A packed column sizes its digits from this box (VerticalProblem's
              // fit): its height is the room, never its content's; a card
              // shorter than the column at its floor scrolls
              '&[data-fit="column"]': {
                containerType: 'size',
                flex: '1 1 0',
              },
            })}
            data-help={showHelpOverlay ? 'open' : undefined}
          >
            {/* Animated track for problem transitions */}
            <animated.div
              data-element="problem-track"
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                transform: trackSpring.x.to((x) => `translateX(${x}px)`),
              }}
            >
              {/* Outgoing problem (slides left during transition) */}
              {outgoingAttempt && (
                <animated.div
                  ref={outgoingRef}
                  data-element="outgoing-problem"
                  style={{
                    opacity: trackSpring.outgoingOpacity,
                    marginRight: '2rem',
                    position: 'relative' as const,
                  }}
                >
                  {outgoingFormat === 'linear' ? (
                    <LinearProblem
                      terms={outgoingAttempt.problem.terms}
                      userAnswer={outgoingAttempt.userAnswer}
                      isCompleted
                      correctAnswer={outgoingAttempt.problem.answer}
                      verdict={outgoingAttempt.result}
                      showCorrectAnswerOnIncorrect={false}
                      isDark={isDark}
                    />
                  ) : (
                    <VerticalProblem
                      terms={outgoingAttempt.problem.terms}
                      userAnswer={outgoingAttempt.userAnswer}
                      isCompleted={true}
                      correctAnswer={outgoingAttempt.problem.answer}
                      verdict={outgoingAttempt.result}
                      showCorrectAnswerOnIncorrect={showCorrectAnswerOnIncorrect}
                      size="large"
                      fit={fitColumn}
                      generationTrace={outgoingAttempt.problem.generationTrace}
                    />
                  )}
                  {/* Feedback stays with outgoing problem: its settled verdict (G12) */}
                  <SlideOffFeedback
                    result={outgoingAttempt.result}
                    correctAnswer={outgoingAttempt.problem.answer}
                    showAnswer={showCorrectAnswerOnIncorrect}
                    className={css({
                      position: 'absolute',
                      top: '100%',
                      left: '50%',
                      transform: 'translateX(-50%)',
                      marginTop: '0.5rem',
                      whiteSpace: 'nowrap',
                    })}
                  />
                </animated.div>
              )}

              {/* Current problem */}
              <animated.div
                ref={activeRef}
                data-element="problem-container"
                style={{
                  opacity: trackSpring.activeOpacity,
                  position: 'relative' as const,
                }}
                // With the coach's panel, the row is the card's content width
                // (100cqw of problem-with-help) in three columns, the problem
                // in the middle one: the problem is centred in the card, as
                // it is with help open and no panel, and the bead tooltip
                // keeps its room on the left. The panel goes in the right
                // column or under
                className={
                  showHelpPanel
                    ? css({
                        display: 'grid',
                        gridTemplateColumns: 'minmax(0, 1fr) auto minmax(0, 1fr)',
                        alignItems: 'start',
                        gap: '1rem',
                        width: '100cqw',
                        '& > [data-component="vertical-problem"]': {
                          gridColumn: 2,
                          gridRow: 1,
                        },
                      })
                    : undefined
                }
              >
                {presentationDisplayOf(currentPart) === 'vertical' ? (
                  <VerticalProblem
                    terms={attempt.problem.terms}
                    userAnswer={attempt.userAnswer}
                    isFocused={inputIsFocused}
                    isCompleted={showAsCompleted}
                    correctAnswer={attempt.problem.answer}
                    verdict={settledResult}
                    showCorrectAnswerOnIncorrect={showCorrectAnswerOnIncorrect}
                    size="large"
                    fit={fitColumn}
                    currentHelpTermIndex={helpContext?.termIndex}
                    needHelpTermIndex={
                      // Only show "need help?" prompt when not already in help mode
                      !showHelpOverlay && ambiguousHelpTermIndex >= 0
                        ? ambiguousHelpTermIndex
                        : undefined
                    }
                    rejectedDigit={attempt.rejectedDigit}
                    detectedPrefixIndex={
                      // Show vision feedback for prefix sums (not final answer)
                      matchedPrefixIndex >= 0 && matchedPrefixIndex < prefixSums.length - 1
                        ? matchedPrefixIndex
                        : undefined
                    }
                    helpOverlay={
                      // Always render overlay when in help mode (for exit transition)
                      showHelpOverlay && helpContext ? (
                        <PracticeHelpOverlay
                          currentValue={helpContext.currentValue}
                          targetValue={helpContext.targetValue}
                          columns={Math.max(
                            1,
                            Math.max(helpContext.currentValue, helpContext.targetValue).toString()
                              .length
                          )}
                          onTargetReached={handleTargetReached}
                          onDismiss={() => {
                            setHelpAbacusDismissed(true)
                            clearAnswer()
                          }}
                          visible={!helpAbacusDismissed}
                          tooltipBoundary={cardEl}
                          tooltipAvoid={helpPanelEl}
                        />
                      ) : undefined
                    }
                    helpOverlayVisible={showHelpOverlay && !helpAbacusDismissed}
                    helpOverlayTransitionMs={helpAbacusDismissed ? 300 : 1000}
                    onHelpOverlayTransitionEnd={clearAnswer}
                    answerFadingOut={answerFadingOut}
                    generationTrace={attempt.problem.generationTrace}
                    complexityBudget={currentSlot?.constraints?.maxComplexityBudgetPerTerm}
                  />
                ) : (
                  <LinearProblem
                    terms={attempt.problem.terms}
                    userAnswer={attempt.userAnswer}
                    isFocused={inputIsFocused}
                    isCompleted={showAsCompleted}
                    correctAnswer={attempt.problem.answer}
                    verdict={settledResult}
                    isDark={isDark}
                    // Preserve the live player's current behavior: no correct-answer
                    // reveal on an incorrect submit (read-only surfaces opt in via default).
                    showCorrectAnswerOnIncorrect={false}
                    detectedPrefixIndex={
                      SHOW_LINEAR_PREFIX_HINT &&
                      matchedPrefixIndex >= 0 &&
                      matchedPrefixIndex < prefixSums.length - 1
                        ? matchedPrefixIndex
                        : undefined
                    }
                  />
                )}

                {/* Help panel - beside the problem, or under it */}
                {showHelpPanel && helpContext && (
                  <div
                    ref={setHelpPanelEl}
                    data-element="help-panel"
                    data-problem-digits={problemDigits}
                    className={css({
                      position: 'relative',
                      // Under the problem, across the card at a readable
                      // measure
                      gridColumn: '1 / -1',
                      gridRow: 2,
                      justifySelf: 'center',
                      width: '100%',
                      maxWidth: '28rem',
                      // An upright or turned phone: the floating abacus
                      // button sits over the card's bottom right. The card
                      // scrolls the panel's end clear of it. From md up the
                      // card spans the width the pad leaves (input step 3,
                      // no 780px cap), so the button sits over its bottom
                      // right corner there too; the panel, at most 28rem and
                      // centred (or in the right column, beside), ends short
                      // of that corner on the tablets the specs cover
                      marginBottom: { base: '2.5rem', md: 0 },
                      '@media (orientation: landscape) and (max-height: 500px)': {
                        marginBottom: '4rem',
                      },
                      // Beside, in the right column, when both sides of the
                      // centred problem are 14rem wide past the 1rem gaps:
                      // the card's content is then at least the problem's
                      // width + 30rem. The problem measures 56px + 30px per
                      // digit (1.8rem cells, 2px gaps, its padding and
                      // border), so the thresholds are exact. 5 digits and
                      // up always go under: there is no rule for them, though
                      // the card is no longer capped at 780px
                      '&[data-problem-digits="1"]': {
                        '@container (min-width: 35.375rem)': PANEL_BESIDE,
                      },
                      '&[data-problem-digits="2"]': {
                        '@container (min-width: 37.25rem)': PANEL_BESIDE,
                      },
                      '&[data-problem-digits="3"]': {
                        '@container (min-width: 39.125rem)': PANEL_BESIDE,
                      },
                      '&[data-problem-digits="4"]': {
                        '@container (min-width: 41rem)': PANEL_BESIDE,
                      },
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.75rem',
                      padding: '1rem',
                      backgroundColor: isDark ? 'blue.900' : 'blue.50',
                      borderRadius: '12px',
                      border: '2px solid',
                      borderColor: isDark ? 'blue.700' : 'blue.200',
                    })}
                  >
                    {/* Close button for help panel */}
                    <button
                      type="button"
                      data-action="close-help-panel"
                      onClick={() => setHelpPanelDismissed(true)}
                      className={css({
                        position: 'absolute',
                        top: '-8px',
                        right: '-8px',
                        width: '24px',
                        height: '24px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '0.875rem',
                        fontWeight: 'bold',
                        color: isDark ? 'gray.400' : 'gray.500',
                        backgroundColor: isDark ? 'gray.700' : 'gray.200',
                        border: '2px solid',
                        borderColor: isDark ? 'gray.600' : 'gray.300',
                        borderRadius: '50%',
                        cursor: 'pointer',
                        zIndex: 10,
                        _hover: {
                          backgroundColor: isDark ? 'gray.600' : 'gray.300',
                          color: isDark ? 'gray.200' : 'gray.700',
                        },
                      })}
                      aria-label="Close help panel"
                    >
                      ×
                    </button>

                    {/* Coach hint */}
                    {(() => {
                      const hint = generateCoachHint(
                        helpContext.currentValue,
                        helpContext.targetValue
                      )
                      if (!hint) return null
                      return (
                        <div
                          data-element="coach-hint"
                          className={css({
                            padding: '0.5rem 0.75rem',
                            backgroundColor: isDark ? 'gray.800' : 'white',
                            borderRadius: '8px',
                            border: '1px solid',
                            borderColor: isDark ? 'blue.800' : 'blue.100',
                          })}
                        >
                          <p
                            className={css({
                              fontSize: '0.875rem',
                              color: isDark ? 'gray.300' : 'gray.700',
                              lineHeight: '1.4',
                              margin: 0,
                            })}
                          >
                            {hint}
                          </p>
                        </div>
                      )
                    })()}

                    {/* Decomposition display */}
                    <DecompositionProvider
                      startValue={helpContext.currentValue}
                      targetValue={helpContext.targetValue}
                      currentStepIndex={0}
                      abacusColumns={Math.max(
                        1,
                        Math.max(helpContext.currentValue, helpContext.targetValue).toString()
                          .length
                      )}
                    >
                      <DecompositionSection
                        // A step's line wraps between its terms rather than
                        // running past the panel (decomposition.css)
                        className={`decomposition-wrap-lines ${css({
                          padding: '0.5rem 0.75rem',
                          backgroundColor: isDark ? 'gray.800' : 'white',
                          borderRadius: '8px',
                          border: '1px solid',
                          borderColor: isDark ? 'blue.800' : 'blue.100',
                        })}`}
                        labelClassName={css({
                          fontSize: '0.625rem',
                          fontWeight: 'bold',
                          color: isDark ? 'blue.300' : 'blue.600',
                          marginBottom: '0.25rem',
                          textTransform: 'uppercase',
                        })}
                        contentClassName={css({
                          fontFamily: 'monospace',
                          fontSize: '0.875rem',
                          color: isDark ? 'gray.100' : 'gray.800',
                        })}
                      />
                    </DecompositionProvider>
                  </div>
                )}
              </animated.div>
            </animated.div>
          </div>

          {/* The feedback message, only for incorrect */}
          {showFeedback && (
            <PracticeFeedback
              isCorrect={false}
              correctAnswer={attempt.problem.answer}
              showCorrectAnswer={showCorrectAnswerOnIncorrect}
            />
          )}
          {/* The shell's note (a glitch note, the hold line), in its own slot
              under the feedback: a note never replaces the feedback of the
              item on screen (A25 (2)) */}
          {note && (
            <div
              data-element="session-note-slot"
              className={css({
                display: 'flex',
                justifyContent: 'center',
                maxWidth: '100%',
                marginTop: '8px',
              })}
            >
              {note}
            </div>
          )}
        </div>

        {/* Abacus dock - flex sibling of problem-area for proper layout */}
        {showAbacusDock && (
          <AbacusDock
            id="practice-abacus"
            columns={calculateAbacusColumns(attempt.problem.terms)}
            interactive={true}
            showNumbers={false}
            animated={true}
            onValueChange={handleAbacusDockValueChange}
            className={css({
              flex: '0 0 auto',
              // Responsive sizing - constrain both width and height
              // Mobile: smaller (140px-180px), Desktop: larger (up to 240px)
              width: {
                base: 'clamp(140px, 20vw, 180px)',
                md: 'clamp(180px, 18vw, 240px)',
              },
              // Mobile: shorter, Desktop: taller
              height: {
                base: 'clamp(180px, 28vh, 240px)',
                md: 'clamp(220px, 26vh, 300px)',
              },
              alignSelf: 'center',
              // Remove background/shadow - the docked content has its own styling
            })}
          />
        )}
      </div>

      {/* Progressive assistance UI (encouragement, help button, skip) */}
      {showInputArea && !isPaused && (
        <ProgressiveAssistanceUI
          machineState={assistance.machineState}
          showWrongAnswerSuggestion={assistance.showWrongAnswerSuggestion}
          isDark={isDark}
          onHelpRequested={handleHelpFromAssistance}
          onSkip={handleSkip}
          onDismissWrongAnswerSuggestion={assistance.dismissWrongAnswerSuggestion}
          showHelpAffordance={!isLinearActive}
          compact={fitColumn}
        />
      )}

      {/* Debug overlay - submit buttons for automated testing */}
      {debug && attempt?.problem && (
        <DebugOverlay
          correctAnswer={attempt.problem.answer}
          partIndex={attempt.partIndex}
          slotIndex={attempt.slotIndex}
          partType={currentPart?.type ?? 'abacus'}
          purpose={currentSlot?.purpose ?? 'focus'}
          onSubmitCorrect={() => debugSubmit(attempt.problem.answer)}
          onSubmitWrong={() => debugSubmit(attempt.problem.answer + 1)}
        />
      )}

      {/* Debug panel - shows current problem details when visual debug mode is on */}
      {currentSlot?.problem && (
        <ProblemDebugPanel
          problem={currentSlot.problem}
          slot={currentSlot}
          part={currentPart}
          partIndex={attempt.partIndex}
          slotIndex={attempt.slotIndex}
          userInput={attempt.userAnswer}
          phaseName={phase.phase}
        />
      )}

      {/* Assistance debug panel - shows state machine state when visual debug mode is on */}
      <AssistanceDebugPanel machineState={assistance.machineState} />

      {/* Warning when complexity cost data is missing — visible in dev, console.warn in prod */}
      {assistance.complexityCostMissing &&
        (process.env.NODE_ENV === 'production' ? (
          (() => {
            console.warn(
              '[autopause] complexityCostMissing: current problem has no generationTrace.totalComplexityCost — using flat 5-min timeout'
            )
            return null
          })()
        ) : (
          <div
            data-element="complexity-cost-warning"
            className={css({
              position: 'fixed',
              bottom: '4px',
              left: '4px',
              padding: '4px 8px',
              backgroundColor: 'rgba(255, 165, 0, 0.9)',
              color: 'black',
              fontSize: '11px',
              borderRadius: '4px',
              zIndex: 9999,
              pointerEvents: 'none',
            })}
          >
            Missing complexityCost — flat 5min timeout
          </div>
        ))}

      {/* The shell's overlays: the pause modal, the round interlude */}
      {overlays}
    </div>
  )
}
