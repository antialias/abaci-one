'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { Socket } from 'socket.io-client'
import type { BroadcastState } from '@/components/practice'
import type { SessionFlowState } from '@/db/schema/session-plans'
import type {
  AbacusControlEvent,
  ObserverCoPlayLeaveEvent,
  ObserverCoPlayReadyEvent,
  ObserverPosition,
  PartTransitionCompleteEvent,
  PartTransitionEvent,
  PartTransitionSide,
  PracticeStateEvent,
  SessionFlowStateEvent,
  SessionPausedEvent,
  SessionResumedEvent,
  VisionFrameEvent,
} from '@/lib/classroom/socket-events'
import { kindBroadcastFromScreen } from '@/lib/curriculum/parts/browser-registry'
import type { StoredPart } from '@/lib/curriculum/parts/kind'
import { createSocket } from '@/lib/socket'

/**
 * What the kid's screen broadcasts: the live problem and answer from
 * `ActiveSession` (sub-second state the server does not have), and the
 * position fields observers read, which the page computes from the server's
 * plan (`observerPositionOf`, Phase 5b), never from copies the screen
 * keeps.
 */
export interface BroadcastPracticeState extends BroadcastState {
  position: ObserverPosition
}

/** A part as the transition broadcast names it (the view may carry more; only these are sent) */
function sideOf({ kind, label, emoji }: PartTransitionSide): PartTransitionSide {
  return { kind, label, emoji }
}

/**
 * Abacus control action received from teacher
 */
export type ReceivedAbacusControl =
  | { type: 'show-abacus' }
  | { type: 'hide-abacus' }
  | { type: 'set-value'; value: number }

/**
 * Pause request from teacher
 */
export interface TeacherPauseRequest {
  /** Optional message from teacher to display on pause screen */
  message?: string
}

/**
 * Options for useSessionBroadcast hook
 */
export interface UseSessionBroadcastOptions {
  /** Callback when an abacus control event is received from teacher */
  onAbacusControl?: (control: ReceivedAbacusControl) => void
  /** Callback when teacher pauses the session */
  onTeacherPause?: (request: TeacherPauseRequest) => void
  /** Callback when teacher resumes the session */
  onTeacherResume?: () => void
}

/**
 * Hook to broadcast practice session state to observers via WebSocket
 *
 * Broadcasts to any observer (teacher in classroom or parent at home).
 * Always connects when there's an active session - observers join the channel.
 *
 * @param sessionId - The session plan ID
 * @param playerId - The student's player ID
 * @param state - Current practice state (or null if not in active practice)
 * @param options - Optional callbacks for receiving observer control events
 */
export interface UseSessionBroadcastResult {
  isConnected: boolean
  isBroadcasting: boolean
  /** Whether vision recording is active */
  isRecording: boolean
  /** Recording ID if currently recording */
  recordingId: string | null
  /** Observers who are ready to join game breaks as participants */
  readyObservers: ReadyObserver[]
  /** Send part transition event to observers */
  sendPartTransition: (
    previous: PartTransitionSide | null,
    next: PartTransitionSide,
    countdownStartTime: number,
    countdownDurationMs: number
  ) => void
  /** Send part transition complete event to observers */
  sendPartTransitionComplete: () => void
  /** Send vision frame to observers (when student has vision mode enabled) */
  sendVisionFrame: (
    imageData: string,
    detectedValue: number | null,
    confidence: number,
    meta?: Pick<VisionFrameEvent, 'source' | 'pipeline'>
  ) => void
  /** Start vision recording for this session */
  startVisionRecording: () => void
  /** Stop vision recording for this session */
  stopVisionRecording: () => void
  /** Send a problem marker for timeline synchronization */
  sendProblemMarker: (
    problemNumber: number,
    partIndex: number,
    eventType: 'problem-shown' | 'answer-submitted' | 'feedback-shown',
    isCorrect?: boolean,
    /** Retry context for multi-attempt support */
    retryContext?: {
      epochNumber: number
      attemptNumber: number
      isRetry: boolean
      isManualRedo: boolean
    },
    /** Slot ID identifying this problem (same ID used in answer validation) */
    slotId?: string,
    /** Problem data for problem-shown markers */
    problem?: { terms: number[]; answer: number }
  ) => void
}

/**
 * An observer who is ready to join game breaks as a participant.
 */
export interface ReadyObserver {
  observerId: string
  player: {
    name: string
    emoji: string
    color: string
  }
}

/**
 * Break context for game breaks — passed to broadcastFlowState so observers
 * know which game is being played and in what phase.
 */
export interface BreakContext {
  roomId: string
  gameName: string
  gameId: string
  phase: 'selecting' | 'playing' | 'completed'
}

export function useSessionBroadcast(
  sessionId: string | undefined,
  playerId: string | undefined,
  state: BroadcastPracticeState | null,
  flowState: SessionFlowState,
  breakContext: BreakContext | null,
  options?: UseSessionBroadcastOptions
): UseSessionBroadcastResult {
  const socketRef = useRef<Socket | null>(null)
  const isConnectedRef = useRef(false)
  // Keep state in a ref so socket event handlers can access current state
  const stateRef = useRef<BroadcastPracticeState | null>(null)
  stateRef.current = state

  // Keep options in a ref so socket event handlers can access current callbacks
  const optionsRef = useRef(options)
  optionsRef.current = options

  // Vision recording state
  const isRecordingRef = useRef(false)
  const recordingIdRef = useRef<string | null>(null)

  // Ready observers for co-play
  const [readyObservers, setReadyObservers] = useState<ReadyObserver[]>([])

  // Track current flow state in ref for socket handlers
  const flowStateRef = useRef<SessionFlowState>(flowState)
  flowStateRef.current = flowState

  // Track current break context in ref for socket handlers
  const breakContextRef = useRef<BreakContext | null>(breakContext)
  breakContextRef.current = breakContext

  // Helper to broadcast current flow state (authoritative state for observers)
  const broadcastFlowState = useCallback(() => {
    if (!socketRef.current || !isConnectedRef.current || !sessionId) return

    const event: SessionFlowStateEvent = {
      sessionId,
      flowState: flowStateRef.current,
      breakContext: breakContextRef.current ?? undefined,
    }

    socketRef.current.emit('session-flow-state', event)
    console.log('[SessionBroadcast] Emitted session-flow-state:', {
      flowState: event.flowState,
      hasBreakContext: !!event.breakContext,
    })
  }, [sessionId])

  // Helper to broadcast current state
  const broadcastState = useCallback(() => {
    const currentState = stateRef.current
    if (!socketRef.current || !isConnectedRef.current || !sessionId || !currentState) {
      return
    }

    // The screen's own state, without the plan's position (which rides at the top)
    const { position, ...onScreen } = currentState
    const event: PracticeStateEvent = {
      sessionId,
      currentProblem: currentState.currentProblem,
      phase: currentState.phase,
      studentAnswer: currentState.studentAnswer,
      isCorrect: currentState.isCorrect,
      timing: {
        startedAt: currentState.startedAt,
        elapsed: Date.now() - currentState.startedAt,
      },
      purpose: currentState.purpose,
      complexity: currentState.complexity,
      // Position: from the server's plan and the item on screen (Phase 5b)
      ...position,
      // The item as its kind broadcasts it, and the kid's glitch note (K5b)
      broadcast: kindBroadcastFromScreen((position.sessionParts ?? []) as StoredPart[], onScreen),
      note: currentState.note ?? null,
      holding: currentState.holding ?? false,
    }

    socketRef.current.emit('practice-state', event)
    console.log('[SessionBroadcast] Emitted practice-state:', {
      phase: currentState.phase,
      answer: event.broadcast?.answerText,
      isCorrect: currentState.isCorrect,
    })
  }, [sessionId])

  // Connect to socket and join session channel when there's an active session
  // This enables both teachers (classroom) and parents (home) to observe
  useEffect(() => {
    // Only connect if we have a session
    if (!sessionId || !playerId) {
      // Clean up if we were connected
      if (socketRef.current) {
        console.log('[SessionBroadcast] Disconnecting - session ended')
        socketRef.current.disconnect()
        socketRef.current = null
        isConnectedRef.current = false
      }
      return
    }

    // Create socket connection
    const socket = createSocket({
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionAttempts: 5,
    })
    socketRef.current = socket

    // Handler for when socket connects
    const handleConnect = () => {
      console.log('[SessionBroadcast] Connected, joining session channel:', sessionId)
      isConnectedRef.current = true
      // Join the session channel so we can receive 'observer-joined' events
      // (the server checks `observe` on the player for the socket's verified
      // viewer, as it does for observers)
      socket.emit('join-session', { sessionId, playerId })
      // Broadcast current state immediately so any waiting observers get it
      broadcastFlowState()
      broadcastState()
    }

    socket.on('connect', handleConnect)

    // The live room admitted this screen: the server relays its broadcasts
    // only from now on (Phase 4c), so send the current state again for
    // observers already waiting
    socket.on('session-room-joined', (data: { sessionId: string }) => {
      if (data?.sessionId !== sessionId) return
      broadcastFlowState()
      broadcastState()
    })

    // A refused join of the live room (Phase 4c): say so; no retry
    socket.on('session-room-error', (data: { sessionId: string; error: string }) => {
      console.warn('[SessionBroadcast] Session room join refused:', data.sessionId, data.error)
    })

    // IMPORTANT: If socket is already connected (shared Manager), the 'connect' event
    // won't fire. We need to manually trigger the connect logic in this case.
    if (socket.connected) {
      console.log('[SessionBroadcast] Socket already connected, triggering connect logic')
      handleConnect()
    }

    socket.on('disconnect', () => {
      console.log('[SessionBroadcast] Disconnected')
      isConnectedRef.current = false
    })

    // When an observer joins, re-broadcast current state so they see it immediately
    socket.on('observer-joined', (data: { observerId: string }) => {
      console.log('[SessionBroadcast] Observer joined:', data.observerId, '- re-broadcasting state')
      // Always send authoritative flow state first — this is the primary state signal
      broadcastFlowState()
      // Then send practice state if available (may be null during game breaks)
      broadcastState()
    })

    // Listen for abacus control events from teacher
    socket.on('abacus-control', (data: AbacusControlEvent) => {
      console.log('[SessionBroadcast] Received abacus-control:', data)
      // Only handle controls for our session and the main practice abacus ('hero')
      if (data.sessionId !== sessionId || data.target !== 'hero') {
        return
      }

      // Map the socket event to our ReceivedAbacusControl type
      let control: ReceivedAbacusControl
      switch (data.action) {
        case 'show':
          control = { type: 'show-abacus' }
          break
        case 'hide':
          control = { type: 'hide-abacus' }
          break
        case 'set-value':
          if (data.value === undefined) return // Invalid event
          control = { type: 'set-value', value: data.value }
          break
        default:
          return // Unknown action
      }

      // Call the callback if provided
      optionsRef.current?.onAbacusControl?.(control)
    })

    // Listen for pause events from teacher
    socket.on('session-paused', (data: SessionPausedEvent) => {
      console.log('[SessionBroadcast] Received session-paused:', data)
      if (data.sessionId !== sessionId) return

      optionsRef.current?.onTeacherPause?.({ message: data.message })
    })

    // Listen for resume events from teacher
    socket.on('session-resumed', (data: SessionResumedEvent) => {
      console.log('[SessionBroadcast] Received session-resumed:', data)
      if (data.sessionId !== sessionId) return

      optionsRef.current?.onTeacherResume?.()
    })

    // Listen for recording started event
    socket.on('vision-recording-started', (data: { sessionId: string; recordingId: string }) => {
      console.log('[SessionBroadcast] Recording started:', data.recordingId)
      if (data.sessionId === sessionId) {
        isRecordingRef.current = true
        recordingIdRef.current = data.recordingId
      }
    })

    // Listen for recording stopped event
    socket.on('vision-recording-stopped', (data: { sessionId: string; durationMs: number }) => {
      console.log('[SessionBroadcast] Recording stopped, duration:', data.durationMs)
      if (data.sessionId === sessionId) {
        isRecordingRef.current = false
        recordingIdRef.current = null
      }
    })

    // Listen for observer co-play readiness
    socket.on('observer-coplay-ready', (data: ObserverCoPlayReadyEvent) => {
      if (data.sessionId !== sessionId) return
      console.log('[SessionBroadcast] Observer ready for co-play:', data.observerId)
      setReadyObservers((prev) => {
        // Replace existing entry for same observer, or add new
        const filtered = prev.filter((o) => o.observerId !== data.observerId)
        return [...filtered, { observerId: data.observerId, player: data.player }]
      })
    })

    socket.on('observer-coplay-leave', (data: ObserverCoPlayLeaveEvent) => {
      if (data.sessionId !== sessionId) return
      console.log('[SessionBroadcast] Observer leaving co-play:', data.observerId)
      setReadyObservers((prev) => prev.filter((o) => o.observerId !== data.observerId))
    })

    return () => {
      console.log('[SessionBroadcast] Cleaning up socket connection')
      socket.disconnect()
      socketRef.current = null
      isConnectedRef.current = false
    }
  }, [sessionId, playerId, broadcastState])

  // Broadcast flow state whenever it or break context changes
  useEffect(() => {
    broadcastFlowState()
  }, [broadcastFlowState, flowState, breakContext])

  // A presentation's own state (K8), by value: each change is sent
  const presentationStateKey =
    state?.presentationState === undefined ? undefined : JSON.stringify(state.presentationState)

  // Broadcast practice state changes
  useEffect(() => {
    broadcastState()
  }, [
    broadcastState,
    state?.currentProblem?.answer, // New problem
    state?.phase, // Phase change
    state?.studentAnswer, // Answer submitted
    state?.isCorrect, // Result received
    state?.purpose, // Purpose change
    state?.item.itemId, // Another item (a do-over of a problem with the same answer)
    state?.item.doOver,
    state?.note?.ref,
    state?.note?.saveState,
    state?.note?.placement,
    state?.note?.itemNumber,
    state?.holding,
    presentationStateKey,
  ])

  // Broadcast part transition to observers
  const sendPartTransition = useCallback(
    (
      previous: PartTransitionSide | null,
      next: PartTransitionSide,
      countdownStartTime: number,
      countdownDurationMs: number
    ) => {
      if (!socketRef.current || !isConnectedRef.current || !sessionId) {
        return
      }

      const event: PartTransitionEvent = {
        sessionId,
        // The kinds' names for the parts (Phase 5b)
        previous: previous ? sideOf(previous) : null,
        next: sideOf(next),
        countdownStartTime,
        countdownDurationMs,
      }

      socketRef.current.emit('part-transition', event)
      console.log('[SessionBroadcast] Emitted part-transition:', {
        previous: event.previous,
        next: event.next,
        countdownDurationMs,
      })
    },
    [sessionId]
  )

  // Broadcast part transition complete to observers
  const sendPartTransitionComplete = useCallback(() => {
    if (!socketRef.current || !isConnectedRef.current || !sessionId) {
      return
    }

    const event: PartTransitionCompleteEvent = {
      sessionId,
    }

    socketRef.current.emit('part-transition-complete', event)
    console.log('[SessionBroadcast] Emitted part-transition-complete')
  }, [sessionId])

  // Broadcast vision frame to observers
  const sendVisionFrame = useCallback(
    (
      imageData: string,
      detectedValue: number | null,
      confidence: number,
      meta?: Pick<VisionFrameEvent, 'source' | 'pipeline'>
    ) => {
      if (!socketRef.current || !isConnectedRef.current || !sessionId) {
        return
      }

      const event: VisionFrameEvent = {
        sessionId,
        imageData,
        detectedValue,
        confidence,
        timestamp: Date.now(),
        ...meta,
      }

      socketRef.current.emit('vision-frame', event)
    },
    [sessionId]
  )

  // Start vision recording for this session
  const startVisionRecording = useCallback(() => {
    console.log('[SessionBroadcast] startVisionRecording called', {
      hasSocket: !!socketRef.current,
      isConnected: isConnectedRef.current,
      sessionId,
      playerId,
      isRecording: isRecordingRef.current,
    })

    if (!socketRef.current || !isConnectedRef.current || !sessionId || !playerId) {
      console.warn('[SessionBroadcast] Cannot start recording - not connected or missing IDs')
      return
    }

    if (isRecordingRef.current) {
      console.log('[SessionBroadcast] Recording already active')
      return
    }

    console.log('[SessionBroadcast] Emitting start-vision-recording event')
    socketRef.current.emit('start-vision-recording', { sessionId, playerId })
  }, [sessionId, playerId])

  // Stop vision recording for this session
  const stopVisionRecording = useCallback(() => {
    if (!socketRef.current || !isConnectedRef.current || !sessionId) {
      console.warn('[SessionBroadcast] Cannot stop recording - not connected')
      return
    }

    if (!isRecordingRef.current) {
      console.log('[SessionBroadcast] No recording active')
      return
    }

    console.log('[SessionBroadcast] Stopping vision recording')
    socketRef.current.emit('stop-vision-recording', { sessionId })
  }, [sessionId])

  // Send a problem marker for timeline synchronization
  const sendProblemMarker = useCallback(
    (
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
    ) => {
      if (!socketRef.current || !isConnectedRef.current || !sessionId) {
        return
      }

      // Always send markers - server will capture metadata even without video frames
      // This enables playback of student answers even when camera wasn't enabled

      socketRef.current.emit('vision-problem-marker', {
        sessionId,
        playerId, // Include playerId for auto-starting metadata-only sessions
        problemNumber,
        partIndex,
        eventType,
        isCorrect,
        epochNumber: retryContext?.epochNumber ?? 0,
        attemptNumber: retryContext?.attemptNumber ?? 1,
        isRetry: retryContext?.isRetry ?? false,
        isManualRedo: retryContext?.isManualRedo ?? false,
        slotId,
        problem,
      })
      console.log('[SessionBroadcast] Sent problem marker:', {
        problemNumber,
        partIndex,
        eventType,
        isCorrect,
        retryContext,
      })
    },
    [sessionId, playerId]
  )

  return {
    isConnected: isConnectedRef.current,
    isBroadcasting: isConnectedRef.current && !!state,
    isRecording: isRecordingRef.current,
    recordingId: recordingIdRef.current,
    readyObservers,
    sendPartTransition,
    sendPartTransitionComplete,
    sendVisionFrame,
    startVisionRecording,
    stopVisionRecording,
    sendProblemMarker,
  }
}
