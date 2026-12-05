'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { Socket } from 'socket.io-client'
import { createSocket } from '@/lib/socket'
import type { PhoneFrame } from '@/lib/vision/phonePipeline'

/** Frame mode: raw sends uncropped frames, cropped sends the abacus cut out */
export type FrameMode = 'raw' | 'cropped'

interface UseRemoteCameraPhoneOptions {
  /** Target frame rate (default 10) */
  targetFps?: number
  /** JPEG quality of raw frames (0-1, default 0.8) */
  jpegQuality?: number
  /** Target width for raw frames (default 640) */
  rawWidth?: number
  /** Callback when desktop requests torch change */
  onTorchRequest?: (on: boolean) => void
  /** Callback when the laptop asks for a frame mode (called BEFORE state updates) */
  onDesktopSetMode?: (mode: FrameMode) => void
}

/**
 * A join's payload: the pairing, and its phone token when it has one (a pairing from before
 * tokens has none)
 */
function joinPayload(sessionId: string, phoneToken: string | null) {
  return phoneToken ? { sessionId, phoneToken } : { sessionId }
}

interface UseRemoteCameraPhoneReturn {
  /** Whether connected to the session */
  isConnected: boolean
  /** Whether currently sending frames */
  isSending: boolean
  /** Current frame mode (raw or cropped) */
  frameMode: FrameMode
  /** Error message if any */
  error: string | null
  /** The server refused this phone the pairing (no or a wrong phone token): scan the QR again */
  isRefused: boolean
  /** Connect to a session, with its phone token (from the QR's fragment) when it has one */
  connect: (sessionId: string, phoneToken?: string | null) => void
  /** Disconnect from session */
  disconnect: () => void
  /** Start sending frames */
  startSending: (video: HTMLVideoElement) => void
  /** Stop sending frames */
  stopSending: () => void
  /** Set frame mode locally */
  setFrameMode: (mode: FrameMode) => void
  /** Emit torch state to desktop */
  emitTorchState: (isTorchOn: boolean, isTorchAvailable: boolean) => void
  /**
   * Auto mode: send a frame the page's look already cut and encoded (phonePipeline.ts). Does
   * nothing in raw mode (the send loop sends those).
   */
  sendEncodedFrame: (frame: PhoneFrame) => void
}

/**
 * Hook for sending remote camera frames from phone
 *
 * Handles connecting to a session, capturing video frames,
 * and sending them (raw, or cut by the page's look) to the desktop.
 */
export function useRemoteCameraPhone(
  options: UseRemoteCameraPhoneOptions = {}
): UseRemoteCameraPhoneReturn {
  const {
    targetFps = 10,
    jpegQuality = 0.8,
    rawWidth = 640,
    onTorchRequest,
    onDesktopSetMode,
  } = options

  // Keep callbacks in refs to avoid stale closures
  const onTorchRequestRef = useRef(onTorchRequest)
  useEffect(() => {
    onTorchRequestRef.current = onTorchRequest
  }, [onTorchRequest])

  const onDesktopSetModeRef = useRef(onDesktopSetMode)
  useEffect(() => {
    onDesktopSetModeRef.current = onDesktopSetMode
  }, [onDesktopSetMode])

  const [isSocketConnected, setIsSocketConnected] = useState(false)
  const isSocketConnectedRef = useRef(false)
  const [isConnected, setIsConnected] = useState(false)
  const [isSending, setIsSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isRefused, setIsRefused] = useState(false)
  const [frameMode, setFrameModeState] = useState<FrameMode>('raw')

  // Use refs for values that need to be accessed in animation loop
  // to avoid stale closure issues
  const socketRef = useRef<Socket | null>(null)
  const isConnectedRef = useRef(false)
  const sessionIdRef = useRef<string | null>(null)
  // The pairing's phone token: sent on every join (the first, a socket's rejoin, a visibility
  // rejoin)
  const phoneTokenRef = useRef<string | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const animationFrameRef = useRef<number | null>(null)
  const lastFrameTimeRef = useRef(0)
  const frameModeRef = useRef<FrameMode>('raw')

  // Keep refs in sync with state
  useEffect(() => {
    isConnectedRef.current = isConnected
  }, [isConnected])

  useEffect(() => {
    isSocketConnectedRef.current = isSocketConnected
  }, [isSocketConnected])

  useEffect(() => {
    frameModeRef.current = frameMode
  }, [frameMode])

  // Initialize socket connection with reconnection support
  useEffect(() => {
    console.log('[RemoteCameraPhone] Initializing socket connection...')
    const socketInstance = createSocket({
      autoConnect: true,
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      reconnectionAttempts: 10,
    })

    socketInstance.on('connect', () => {
      console.log('[RemoteCameraPhone] Socket connected! ID:', socketInstance.id)
      setIsSocketConnected(true)

      // Auto-reconnect to session if we have one
      const sessionId = sessionIdRef.current
      if (sessionId) {
        console.log(
          '[RemoteCameraPhone] Auto-reconnecting to session after socket reconnect:',
          sessionId
        )
        socketInstance.emit('remote-camera:join', joinPayload(sessionId, phoneTokenRef.current))
        setIsConnected(true)
        isConnectedRef.current = true
      }
    })

    socketInstance.on('connect_error', (error) => {
      console.error('[RemoteCameraPhone] Socket connect error:', error)
    })

    socketInstance.on('disconnect', (reason) => {
      console.log('[RemoteCameraPhone] Socket disconnected:', reason)
      setIsSocketConnected(false)
      // Don't clear isConnected or sessionIdRef - we want to auto-reconnect
      // Only clear if server explicitly disconnected us
      if (reason === 'io server disconnect') {
        setIsConnected(false)
        isConnectedRef.current = false
      }
    })

    socketRef.current = socketInstance

    return () => {
      socketInstance.disconnect()
    }
  }, [])

  // The page hidden (the phone's screen off, another app in front): tell the laptop the phone is
  // away, so it shows the phone asleep at once instead of a frozen picture. Shown again: join
  // again (a dropped socket rejoins on 'connect' as well; a second join is harmless).
  useEffect(() => {
    const onVisibility = () => {
      const socket = socketRef.current
      const sessionId = sessionIdRef.current
      if (!socket || !sessionId || !isSocketConnectedRef.current) return
      if (document.visibilityState === 'hidden') {
        socket.emit('remote-camera:leave', { sessionId })
      } else if (document.visibilityState === 'visible') {
        socket.emit('remote-camera:join', joinPayload(sessionId, phoneTokenRef.current))
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  // Set up Socket.IO event listeners
  useEffect(() => {
    const socket = socketRef.current
    if (!socket) return

    const handleError = ({ error: errorMsg, code }: { error: string; code?: string }) => {
      setError(errorMsg)
      setIsConnected(false)
      isConnectedRef.current = false
      if (code === 'refused') {
        // Refused: no rejoins (on reconnect or visibility) until a new connect
        sessionIdRef.current = null
        phoneTokenRef.current = null
        setIsRefused(true)
      }
    }

    // Handle mode change from desktop
    const handleSetMode = ({ mode }: { mode: FrameMode }) => {
      // Call callback BEFORE state updates so caller can update refs immediately
      onDesktopSetModeRef.current?.(mode)
      setFrameModeState(mode)
      frameModeRef.current = mode
    }

    // Handle torch command from desktop
    const handleSetTorch = ({ on }: { on: boolean }) => {
      console.log('[RemoteCameraPhone] Desktop requested torch:', on)
      onTorchRequestRef.current?.(on)
    }

    socket.on('remote-camera:error', handleError)
    socket.on('remote-camera:set-mode', handleSetMode)
    socket.on('remote-camera:set-torch', handleSetTorch)

    return () => {
      socket.off('remote-camera:error', handleError)
      socket.off('remote-camera:set-mode', handleSetMode)
      socket.off('remote-camera:set-torch', handleSetTorch)
    }
  }, [isSocketConnected]) // Re-run when socket connects

  /**
   * Capture raw (uncropped) frame as base64 JPEG
   */
  const captureRawFrame = useCallback(
    (video: HTMLVideoElement | HTMLCanvasElement): string | null => {
      try {
        const canvas = document.createElement('canvas')
        const sourceWidth = 'videoWidth' in video ? video.videoWidth : video.width
        const sourceHeight = 'videoHeight' in video ? video.videoHeight : video.height
        // Scale down to target width while maintaining aspect ratio
        const scale = rawWidth / sourceWidth
        canvas.width = rawWidth
        canvas.height = Math.round(sourceHeight * scale)

        const ctx = canvas.getContext('2d')
        if (!ctx) return null

        ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
        const dataUrl = canvas.toDataURL('image/jpeg', jpegQuality)
        // Remove the data:image/jpeg;base64, prefix
        return dataUrl.split(',')[1]
      } catch (err) {
        console.error('[RemoteCameraPhone] Failed to capture raw frame:', err)
        return null
      }
    },
    [rawWidth, jpegQuality]
  )

  /**
   * Raw mode's sender: the whole desk at the target frame rate. In cropped (Auto) mode
   * sendEncodedFrame sends instead. Uses refs to avoid stale closure issues.
   */
  const captureFrame = useCallback(() => {
    const video = videoRef.current
    const sessionId = sessionIdRef.current
    const socket = socketRef.current
    const isConnected = isConnectedRef.current

    if (!video || !sessionId || !socket || !isConnected || frameModeRef.current !== 'raw') {
      animationFrameRef.current = requestAnimationFrame(captureFrame)
      return
    }

    const now = performance.now()
    const frameInterval = 1000 / targetFps

    if (now - lastFrameTimeRef.current < frameInterval) {
      animationFrameRef.current = requestAnimationFrame(captureFrame)
      return
    }

    lastFrameTimeRef.current = now

    const imageData = captureRawFrame(video)
    if (imageData) {
      socket.emit('remote-camera:frame', {
        sessionId,
        imageData,
        timestamp: Date.now(),
        mode: 'raw' as const,
        // The JPEG's dimensions, not the video's
        videoDimensions: {
          width: rawWidth,
          height: Math.round(video.videoHeight * (rawWidth / video.videoWidth)),
        },
        detectedCorners: null,
      })
    }

    animationFrameRef.current = requestAnimationFrame(captureFrame)
  }, [targetFps, captureRawFrame, rawWidth])

  const connect = useCallback((sessionId: string, phoneToken?: string | null) => {
    const socket = socketRef.current
    console.log(
      '[RemoteCameraPhone] Connecting to session:',
      sessionId,
      'socket:',
      !!socket,
      'connected:',
      isSocketConnectedRef.current
    )

    // Save session ID FIRST, so auto-connect handler can use it
    // even if socket isn't connected yet
    sessionIdRef.current = sessionId
    phoneTokenRef.current = phoneToken ?? null
    setError(null)
    setIsRefused(false)

    // Use ref instead of state to avoid callback recreation on socket state changes.
    // This prevents reconnection loops when connection is flaky.
    // Auto-reconnect is handled by the socket's 'connect' event handler.
    if (!socket || !isSocketConnectedRef.current) {
      console.log('[RemoteCameraPhone] Socket not connected yet, will join on connect')
      return
    }

    console.log('[RemoteCameraPhone] Emitting remote-camera:join')
    socket.emit('remote-camera:join', joinPayload(sessionId, phoneTokenRef.current))
    setIsConnected(true)
    isConnectedRef.current = true
  }, [])

  const disconnect = useCallback(() => {
    const socket = socketRef.current
    if (!socket || !sessionIdRef.current) return

    // Stop sending first
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current)
      animationFrameRef.current = null
    }
    setIsSending(false)

    socket.emit('remote-camera:leave', { sessionId: sessionIdRef.current })
    sessionIdRef.current = null
    phoneTokenRef.current = null
    setIsConnected(false)
    isConnectedRef.current = false
    videoRef.current = null
  }, [])

  const startSending = useCallback(
    (video: HTMLVideoElement) => {
      if (!isConnected) {
        setError('Not connected to session')
        return
      }

      videoRef.current = video
      setIsSending(true)

      // Start capture loop
      animationFrameRef.current = requestAnimationFrame(captureFrame)
    },
    [isConnected, captureFrame]
  )

  const setFrameMode = useCallback((mode: FrameMode) => {
    setFrameModeState(mode)
    frameModeRef.current = mode
  }, [])

  const stopSending = useCallback(() => {
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current)
      animationFrameRef.current = null
    }
    setIsSending(false)
  }, [])

  /**
   * Emit torch state to desktop
   */
  const emitTorchState = useCallback((isTorchOn: boolean, isTorchAvailable: boolean) => {
    const socket = socketRef.current
    const sessionId = sessionIdRef.current
    if (!socket || !sessionId) return

    socket.emit('remote-camera:torch-state', {
      sessionId,
      isTorchOn,
      isTorchAvailable,
    })
  }, [])

  /**
   * Auto mode's only sender, called with what the page's look at one still frame made: the
   * abacus cut at the frame finder's held corners, or the whole desk when there are none. The
   * look keeps to the frame rate and encodes; this sends it. Does nothing in raw mode (the send
   * loop sends those).
   *
   * The whole desk is sent without corners because the laptop only drops its last cut-out once
   * newer raw frames arrive (pickAbacusFrame).
   */
  const sendEncodedFrame = useCallback((frame: PhoneFrame) => {
    const socket = socketRef.current
    const sessionId = sessionIdRef.current
    if (!socket || !sessionId || !isConnectedRef.current) return
    if (frameModeRef.current !== 'cropped') return
    socket.emit('remote-camera:frame', {
      sessionId,
      timestamp: Date.now(),
      ...frame,
      ...(frame.mode === 'raw' ? { detectedCorners: null } : {}),
    })
  }, [])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current)
      }
      const socket = socketRef.current
      if (socket && sessionIdRef.current) {
        socket.emit('remote-camera:leave', { sessionId: sessionIdRef.current })
      }
    }
  }, [])

  return {
    isConnected,
    isSending,
    frameMode,
    error,
    isRefused,
    connect,
    disconnect,
    startSending,
    stopSending,
    setFrameMode,
    emitTorchState,
    sendEncodedFrame,
  }
}
