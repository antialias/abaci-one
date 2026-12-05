'use client'

import { motion, useDragControls } from 'framer-motion'
import type { ReactNode } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useAbacusFrames } from '@/hooks/useAbacusFrames'
import { useColumnClassifier } from '@/hooks/useColumnClassifier'
import { useDeskTrialLog } from '@/hooks/useDeskTrialLog'
import { useDeskViewCamera } from '@/hooks/useDeskViewCamera'
import { useFrameStability } from '@/hooks/useFrameStability'
import { useClaimFrame, useCropReadTrigger } from '@/hooks/usePhoneCropReader'
import { processPhoneFrame } from '@/lib/vision/frameProcessor'
import { DEFAULT_STABILITY_CONFIG } from '@/types/vision'
import { css } from '../../../styled-system/css'
import { RemoteCameraQRCode } from './RemoteCameraQRCode'
import { DockKidPicture } from './DockKidState'
import { VisionCameraFeed } from './VisionCameraFeed'
import { VisionStatusIndicator } from './VisionStatusIndicator'

type CameraSource = 'local' | 'phone'

/**
 * Configuration change payload for onConfigurationChange callback
 */
export interface VisionConfigurationChange {
  /** Camera device ID (for local camera) */
  cameraDeviceId?: string | null
  /** The camera's label (it is found by it when its id changes) */
  cameraLabel?: string | null
  /** Whether the person chose the camera (Desk View is opened only in place of one they didn't) */
  cameraPickedByHand?: boolean
  /** Remote camera session ID (for phone camera) */
  remoteCameraSessionId?: string | null
  /** Active camera source (tracks which camera is in use) */
  activeCameraSource?: CameraSource | null
}

export interface AbacusVisionBridgeProps {
  /** Number of abacus columns to detect */
  columnCount: number
  /** Called when a stable value is detected */
  onValueDetected: (value: number) => void
  /** Called when vision mode is closed */
  onClose: () => void
  /** Called on error */
  onError?: (error: string) => void
  /** Called when configuration changes (camera or remote session) */
  onConfigurationChange?: (config: VisionConfigurationChange) => void
  /** Initial camera source to show (defaults to 'local', but should be 'phone' if remote session is active) */
  initialCameraSource?: CameraSource
  /** Whether to show vision control buttons (enable/disable, clear settings) */
  showVisionControls?: boolean
  /** Whether vision is currently enabled (for showVisionControls) */
  isVisionEnabled?: boolean
  /** Whether vision setup is complete (for showVisionControls) */
  isVisionSetupComplete?: boolean
  /** Called when user toggles vision on/off */
  onToggleVision?: () => void
  /** Called when user clicks clear settings */
  onClearSettings?: () => void
  /** Ref to the container element for drag constraints */
  dragConstraintRef?: React.RefObject<HTMLDivElement>
  /** The camera remembered, opened first (else the default, or a Desk View camera) */
  savedCamera?: { deviceId: string | null; label?: string | null; byHand?: boolean }
}

// ============================================================================
// Component
// ============================================================================

/**
 * AbacusVisionBridge - Main UI for physical abacus detection
 *
 * Provides:
 * - Camera feed with Desk View auto-detection
 * - Real-time detection status
 * - Stable value output to control digital abacus
 *
 * Both cameras are read through one path (useAbacusFrames): the phone cuts the abacus out on the
 * phone, and this computer's camera is cut out here by the same pipeline. Nothing is calibrated.
 */
export function AbacusVisionBridge({
  columnCount,
  onValueDetected,
  onClose,
  onError,
  onConfigurationChange,
  initialCameraSource = 'local',
  showVisionControls = false,
  isVisionEnabled = false,
  isVisionSetupComplete = false,
  onToggleVision,
  onClearSettings,
  dragConstraintRef,
  savedCamera,
}: AbacusVisionBridgeProps): ReactNode {
  const containerRef = useRef<HTMLDivElement>(null)
  const frameImageRef = useRef<HTMLImageElement>(null)

  // Camera source selection
  const [cameraSource, setCameraSource] = useState<CameraSource>(initialCameraSource)
  const [remoteCameraSessionId, setRemoteCameraSessionId] = useState<string | null>(null)
  // Track whether we've checked localStorage for persisted session - prevents race condition
  // where RemoteCameraQRCode creates a new session before we read the persisted one
  const [hasCheckedPersistence, setHasCheckedPersistence] = useState(false)

  // Crop settings expansion state
  const [isCropSettingsExpanded, setIsCropSettingsExpanded] = useState(false)

  // This computer's camera (the dropdown, Desk View, flip and torch)
  const camera = useDeskViewCamera()
  const { requestCamera, stopCamera } = camera
  const selectedDeviceId = camera.currentDevice?.deviceId ?? null
  // The remembered camera, opened when this computer's camera starts. Configs saved before it
  // was recorded who chose the camera count as chosen for the person.
  const savedCameraRef = useRef(savedCamera)
  savedCameraRef.current = savedCamera
  const openSavedCamera = useCallback(() => {
    const saved = savedCameraRef.current
    return saved?.deviceId
      ? requestCamera(saved.deviceId, { label: saved.label, byHand: saved.byHand ?? false })
      : requestCamera()
  }, [requestCamera])

  // The frames read, from either camera, in one shape
  const frames = useAbacusFrames(
    cameraSource === 'phone' ? { kind: 'phone' } : { kind: 'desk', stream: camera.videoStream }
  )
  const {
    frameRate: remoteFrameRate,
    frameMode: remoteFrameMode,
    isTorchOn: remoteIsTorchOn,
    isTorchAvailable: remoteIsTorchAvailable,
    isPhoneConnected: remoteIsPhoneConnected,
    isReconnecting: remoteIsReconnecting,
    subscribe: remoteSubscribe,
    unsubscribe: remoteUnsubscribe,
    setRemoteTorch,
    getPersistedSessionId: remoteGetPersistedSessionId,
    clearSession: remoteClearSession,
  } = frames.remote
  // The frame numbers are read from: the abacus cut out. A raw (full-desk) frame is not read,
  // and with no live cut frame nothing is read.
  const readFrame = frames.latestAbacusFrame
  // Shown: the frame read, or the phone's desk until one arrives
  const viewFrame = readFrame ?? frames.latestFrame

  // Stability over the reads (a new object each render; pushFrame is stable)
  const stability = useFrameStability()
  const { pushFrame, reset: resetStability } = stability
  const claimFrame = useClaimFrame()

  // Frames are read by the trained column reader, as the docked feed reads them; with no
  // trained reader served nothing is read.
  const { isModelLoaded, classifyColumns, preload: preloadClassifier } = useColumnClassifier()
  useEffect(() => {
    preloadClassifier()
  }, [preloadClassifier])
  const isInferringRef = useRef(false)
  const { read: trialRead, stable: trialStable } = useDeskTrialLog(
    // The phone's trial is opened here; this computer's camera's is its own, written into
    frames.source === 'phone' ? frames.trial : null,
    frames.trialLog
  )

  // Track last stable value to avoid duplicate callbacks
  const lastStableValueRef = useRef<number | null>(null)

  // Track last reported configuration to avoid redundant callbacks
  const lastReportedCameraRef = useRef<string | null>(null)
  const lastReportedRemoteSessionRef = useRef<string | null>(null)

  // Initialize remote camera session from localStorage on mount
  // IMPORTANT: Must complete before rendering RemoteCameraQRCode to prevent race condition
  useEffect(() => {
    const persistedSessionId = remoteGetPersistedSessionId()
    if (persistedSessionId) {
      console.log('[AbacusVisionBridge] Found persisted remote session:', persistedSessionId)
      setRemoteCameraSessionId(persistedSessionId)
      // Also notify parent about the persisted session
      // This ensures the parent context stays in sync with localStorage
      onConfigurationChange?.({ remoteCameraSessionId: persistedSessionId })
    }
    // Mark that we've checked - now safe to render RemoteCameraQRCode
    setHasCheckedPersistence(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remoteGetPersistedSessionId]) // onConfigurationChange is intentionally omitted - only run on mount

  // Handle switching camera source
  const handleCameraSourceChange = useCallback(
    (source: CameraSource) => {
      setCameraSource(source)
      // A value seen by one camera says nothing about the other's
      resetStability()
      lastStableValueRef.current = null
      if (source === 'phone') {
        // Stop local camera
        stopCamera()
        // Set active camera source to phone
        // (but keep local config in storage for when we switch back)
        onConfigurationChange?.({ activeCameraSource: 'phone' })
        // Check for persisted session and reuse it
        const persistedSessionId = remoteGetPersistedSessionId()
        if (persistedSessionId) {
          console.log('[AbacusVisionBridge] Reusing persisted remote session:', persistedSessionId)
          setRemoteCameraSessionId(persistedSessionId)
          // Notify parent about the reused session
          onConfigurationChange?.({
            remoteCameraSessionId: persistedSessionId,
          })
        }
        // If no persisted session, RemoteCameraQRCode will create one
      } else {
        // Switching to local camera
        // The remote session still persists in localStorage (via useRemoteCameraDesktop) for when we switch back
        setRemoteCameraSessionId(null)
        onConfigurationChange?.({ activeCameraSource: 'local' })
        openSavedCamera()
      }
    },
    [
      stopCamera,
      openSavedCamera,
      resetStability,
      onConfigurationChange,
      remoteGetPersistedSessionId,
    ]
  )

  // Handle starting a fresh session (clear persisted and create new)
  const handleStartFreshSession = useCallback(() => {
    remoteClearSession()
    setRemoteCameraSessionId(null)
  }, [remoteClearSession])

  // Handle session created by QR code component
  const handleRemoteSessionCreated = useCallback((sessionId: string) => {
    setRemoteCameraSessionId(sessionId)
  }, [])

  // Subscribe to remote camera session when sessionId changes
  useEffect(() => {
    if (remoteCameraSessionId && cameraSource === 'phone') {
      remoteSubscribe(remoteCameraSessionId)
      return () => remoteUnsubscribe()
    }
  }, [remoteCameraSessionId, cameraSource, remoteSubscribe, remoteUnsubscribe])

  // Start camera on mount (only for local source)
  useEffect(() => {
    if (cameraSource === 'local') {
      openSavedCamera()
    }
    return () => stopCamera()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []) // Only run on mount/unmount - camera functions are stable

  // Report errors
  useEffect(() => {
    if (camera.error && onError) {
      onError(camera.error)
    }
  }, [camera.error, onError])

  // Notify about the camera to remember (the one chosen, kept while another stands in for it) and
  // ensure activeCameraSource is set
  const preferredCamera = camera.preferred
  useEffect(() => {
    if (cameraSource !== 'local' || !preferredCamera) return
    const key = `${preferredCamera.deviceId}|${preferredCamera.label}|${preferredCamera.byHand}`
    if (key === lastReportedCameraRef.current) return
    lastReportedCameraRef.current = key
    // Set both the camera and the active camera source
    onConfigurationChange?.({
      cameraDeviceId: preferredCamera.deviceId,
      cameraLabel: preferredCamera.label,
      cameraPickedByHand: preferredCamera.byHand,
      activeCameraSource: 'local',
    })
  }, [cameraSource, preferredCamera, onConfigurationChange])

  // Notify about remote camera session changes
  // Reset the lastReportedRemoteSessionRef when switching away from phone camera
  // so that the next time we switch to phone, we'll notify the parent again
  useEffect(() => {
    if (cameraSource !== 'phone') {
      // When switching away from phone camera, reset the ref
      // This ensures we'll notify the parent again when switching back
      lastReportedRemoteSessionRef.current = null
    } else if (
      remoteCameraSessionId &&
      remoteCameraSessionId !== lastReportedRemoteSessionRef.current
    ) {
      lastReportedRemoteSessionRef.current = remoteCameraSessionId
      onConfigurationChange?.({ remoteCameraSessionId })
    }
  }, [cameraSource, remoteCameraSessionId, onConfigurationChange])

  // Read the abacus frame (either camera's). Each frame is read once, and frames come at most
  // about 10 a second, so no rate limit here.
  const readCutFrame = useCallback(() => {
    if (!frames.connected || !readFrame) {
      return
    }

    // Get image element
    const image = frameImageRef.current
    if (!image || !image.complete || image.naturalWidth === 0) {
      return
    }

    // Nothing is read until the trained reader is loaded
    if (!isModelLoaded) return
    if (isInferringRef.current) return
    if (!claimFrame(readFrame)) return
    const frame = readFrame

    // The frame is already cut out. One that carries a column count is cut on its slots at that
    // count (Gitea #68); otherwise split evenly at the setting.
    const cut = processPhoneFrame(image, frame, columnCount)
    const columnImages = cut.columns
    if (columnImages.length === 0) return

    isInferringRef.current = true
    return classifyColumns(columnImages)
      .then((results) => {
        if (!results || results.digits.length === 0) return
        const { digits, confidences } = results
        trialRead({
          view: 'setup',
          reader: 'model',
          frame,
          columns: cut.count,
          digits,
          confidences,
        })
        const detectedValue = digits.reduce((acc, d) => acc * 10 + d, 0)
        pushFrame(detectedValue, Math.min(...confidences))
      })
      .finally(() => {
        isInferringRef.current = false
      })
  }, [
    frames.connected,
    readFrame,
    columnCount,
    claimFrame,
    pushFrame,
    isModelLoaded,
    classifyColumns,
    trialRead,
  ])
  const triggerRead = useCropReadTrigger(readCutFrame)

  // Notify when the stable value changes
  useEffect(() => {
    if (stability.stableValue !== null && stability.stableValue !== lastStableValueRef.current) {
      lastStableValueRef.current = stability.stableValue
      trialStable('setup', stability.stableValue)
      onValueDetected(stability.stableValue)
    }
  }, [stability.stableValue, onValueDetected, trialStable])

  // Camera selector
  const handleCameraSelect = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      requestCamera(e.target.value)
    },
    [requestCamera]
  )

  // The abacus is cut out: the phone says its frames are cropped; here, a cut frame is on
  const isCropping = cameraSource === 'local' ? readFrame !== null : remoteFrameMode === 'cropped'

  // The picture read (or the phone's desk, to aim it): one element, so the read sees what is shown
  const frameImage = (alt: string) =>
    viewFrame && (
      <img
        // A new element when the view switches between the desk and the abacus, so nothing
        // reads a picture the old one still holds
        key={viewFrame === readFrame ? 'read' : 'view'}
        ref={frameImageRef}
        src={`data:image/jpeg;base64,${viewFrame.imageData}`}
        onLoad={triggerRead}
        alt={alt}
        className={css({
          maxWidth: '100%',
          maxHeight: '100%',
          objectFit: 'contain',
          display: 'block',
        })}
      />
    )

  const statusIndicator = (
    <div
      className={css({
        position: 'absolute',
        top: 2,
        left: 2,
      })}
    >
      <VisionStatusIndicator
        isCalibrated
        isDetecting={frames.latestFrame !== null}
        confidence={stability.currentConfidence}
        handDetected={stability.isHandDetected}
        detectedValue={stability.stableValue}
        consecutiveFrames={stability.consecutiveFrames}
        minFrames={DEFAULT_STABILITY_CONFIG.minConsecutiveFrames}
      />
    </div>
  )

  // Drag controls allow dragging from header even during calibration
  const dragControls = useDragControls()

  return (
    <motion.div
      ref={containerRef}
      data-component="abacus-vision-bridge"
      drag
      dragControls={dragControls}
      dragListener={false}
      dragMomentum={false}
      dragElastic={0.1}
      // Keep modal within parent container bounds
      dragConstraints={dragConstraintRef}
      className={css({
        display: 'flex',
        flexDirection: 'column',
        gap: 2,
        p: 3,
        bg: 'gray.900',
        borderRadius: 'xl',
        maxWidth: '400px',
        width: '100%',
        // Constrain height to fit on small screens (leaving room for buttons)
        // Using dvh for mobile-friendly dynamic viewport, with vh fallback
        maxHeight: 'calc(100dvh - 140px)',
        overflow: 'auto',
      })}
    >
      {/* Header - drag handle for repositioning modal */}
      <div
        data-element="header"
        onPointerDown={(e) => dragControls.start(e)}
        className={css({
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          cursor: 'grab',
          touchAction: 'none',
          _active: { cursor: 'grabbing' },
        })}
      >
        <div className={css({ display: 'flex', alignItems: 'center', gap: 2 })}>
          <span className={css({ fontSize: 'lg' })}>📷</span>
          <span className={css({ color: 'white', fontWeight: 'medium' })}>Abacus Vision</span>
          {cameraSource === 'local' && camera.isDeskViewDetected && (
            <span
              className={css({
                px: 2,
                py: 0.5,
                bg: 'green.900',
                color: 'green.300',
                fontSize: 'xs',
                borderRadius: 'full',
              })}
            >
              Desk View
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className={css({
            width: '32px',
            height: '32px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            bg: 'gray.700',
            color: 'white',
            border: 'none',
            borderRadius: 'full',
            cursor: 'pointer',
            fontSize: 'lg',
            _hover: { bg: 'gray.600' },
          })}
          aria-label="Close"
        >
          ×
        </button>
      </div>

      {/* Camera feed - HERO ELEMENT */}
      <div
        data-element="camera-feed-container"
        className={css({
          position: 'relative',
          // Fixed aspect ratio container - content inside uses object-fit: contain
          aspectRatio: '4/3',
          maxHeight: 'min(40vh, 300px)',
          borderRadius: 'lg',
          overflow: 'hidden',
          bg: 'gray.800',
          transition: 'max-height 0.2s ease-out',
        })}
      >
        {cameraSource === 'local' ? (
          <>
            {/* The camera's whole picture, always: nothing cut away, at its own shape */}
            <VisionCameraFeed videoStream={camera.videoStream} isLoading={camera.isLoading} />

            {/* Where the abacus was found, outlined on the whole picture (the SVG is laid out
                as the video is: contained, centred) */}
            {frames.found && camera.videoStream && (
              <svg
                data-element="found-abacus-outline"
                viewBox={`0 0 ${frames.found.width} ${frames.found.height}`}
                preserveAspectRatio="xMidYMid meet"
                aria-hidden="true"
                className={css({
                  position: 'absolute',
                  inset: 0,
                  width: '100%',
                  height: '100%',
                  pointerEvents: 'none',
                })}
              >
                <polygon
                  points={[
                    frames.found.corners.topLeft,
                    frames.found.corners.topRight,
                    frames.found.corners.bottomRight,
                    frames.found.corners.bottomLeft,
                  ]
                    .map((p) => `${p.x},${p.y}`)
                    .join(' ')}
                  fill="none"
                  stroke="#4ade80"
                  strokeWidth={Math.max(2, frames.found.width / 320)}
                  strokeLinejoin="round"
                />
              </svg>
            )}

            {/* The camera's picture stopped (unplugged, the lid closed): a tap opens it again, as
                do the cameras changing and the page coming back (useDeskViewCamera) */}
            {camera.videoStream && !frames.connected && (
              <button
                type="button"
                data-action="wake-desk-camera"
                aria-label="Start the camera again"
                onClick={() => camera.reopen()}
                className={css({
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  bg: 'rgba(0, 0, 0, 0.6)',
                  border: 'none',
                  cursor: 'pointer',
                })}
              >
                <DockKidPicture state="asleep" camera="desk" />
              </button>
            )}

            {/* The abacus cut out is read, not shown: the image the read takes it from */}
            {readFrame && (
              <div data-element="local-cut-frame" hidden>
                {frameImage('The abacus, cut out')}
              </div>
            )}

            {/* Status indicator */}
            {camera.videoStream && statusIndicator}

            {/* Toolbar docked to feed - local camera */}
            <div
              data-element="feed-toolbar"
              className={css({
                position: 'absolute',
                bottom: 0,
                left: 0,
                right: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 2,
                p: 2,
                bg: 'rgba(0, 0, 0, 0.6)',
                backdropFilter: 'blur(4px)',
              })}
            >
              {/* Camera selector - compact */}
              {camera.availableDevices.length > 0 && (
                <select
                  data-element="camera-selector"
                  value={selectedDeviceId ?? ''}
                  onChange={handleCameraSelect}
                  className={css({
                    flex: 1,
                    py: 1.5,
                    px: 2,
                    bg: 'rgba(255, 255, 255, 0.1)',
                    color: 'white',
                    border: '1px solid',
                    borderColor: 'rgba(255, 255, 255, 0.2)',
                    borderRadius: 'md',
                    fontSize: 'xs',
                    maxWidth: '180px',
                    cursor: 'pointer',
                  })}
                >
                  {camera.availableDevices.map((device) => (
                    <option key={device.deviceId} value={device.deviceId}>
                      {device.label || `Camera ${device.deviceId.slice(0, 8)}`}
                    </option>
                  ))}
                </select>
              )}

              {/* Toolbar buttons */}
              <div className={css({ display: 'flex', gap: 1 })}>
                {/* Flip camera */}
                {camera.availableDevices.length > 1 && (
                  <button
                    type="button"
                    onClick={() => camera.flipCamera()}
                    data-action="flip-camera"
                    className={css({
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      width: '36px',
                      height: '36px',
                      bg: 'rgba(255, 255, 255, 0.15)',
                      color: 'white',
                      border: 'none',
                      borderRadius: 'md',
                      cursor: 'pointer',
                      fontSize: 'md',
                      _hover: { bg: 'rgba(255, 255, 255, 0.25)' },
                    })}
                    title={`Switch to ${camera.facingMode === 'environment' ? 'front' : 'back'} camera`}
                  >
                    🔄
                  </button>
                )}

                {/* Torch toggle */}
                {camera.isTorchAvailable && (
                  <button
                    type="button"
                    onClick={() => camera.toggleTorch()}
                    data-action="toggle-torch"
                    data-status={camera.isTorchOn ? 'on' : 'off'}
                    className={css({
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      width: '36px',
                      height: '36px',
                      bg: camera.isTorchOn ? 'yellow.600' : 'rgba(255, 255, 255, 0.15)',
                      color: 'white',
                      border: 'none',
                      borderRadius: 'md',
                      cursor: 'pointer',
                      fontSize: 'md',
                      _hover: {
                        bg: camera.isTorchOn ? 'yellow.500' : 'rgba(255, 255, 255, 0.25)',
                      },
                    })}
                    title={camera.isTorchOn ? 'Turn off flash' : 'Turn on flash'}
                  >
                    {camera.isTorchOn ? '🔦' : '💡'}
                  </button>
                )}
              </div>
            </div>
          </>
        ) : (
          /* Phone camera feed */
          <div
            data-element="phone-camera-feed"
            className={css({
              position: 'absolute',
              inset: 0,
              bg: 'gray.800',
              borderRadius: 'lg',
              userSelect: 'none',
            })}
          >
            {!hasCheckedPersistence ? (
              /* Still checking localStorage for persisted session - show loading state */
              <div
                className={css({
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'gray.400',
                  fontSize: 'sm',
                })}
              >
                Loading...
              </div>
            ) : !remoteCameraSessionId ? (
              /* Show QR code to connect phone */
              <div
                className={css({
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 2,
                  p: 3,
                })}
              >
                <RemoteCameraQRCode
                  onSessionCreated={handleRemoteSessionCreated}
                  size={120}
                  compact
                />
                <p
                  className={css({
                    color: 'gray.400',
                    fontSize: 'xs',
                    textAlign: 'center',
                  })}
                >
                  Scan with your phone
                </p>
              </div>
            ) : !remoteIsPhoneConnected ? (
              /* Waiting for phone - show QR code with URL for copy/paste */
              <div
                className={css({
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 2,
                  p: 2,
                })}
              >
                <RemoteCameraQRCode
                  onSessionCreated={handleRemoteSessionCreated}
                  existingSessionId={remoteCameraSessionId}
                  size={120}
                  compact
                  showUrl
                />
                <div
                  className={css({
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1.5,
                    color: remoteIsReconnecting ? 'blue.300' : 'gray.400',
                    fontSize: 'xs',
                  })}
                >
                  <span
                    className={css({
                      width: 1.5,
                      height: 1.5,
                      borderRadius: 'full',
                      bg: remoteIsReconnecting ? 'blue.400' : 'gray.500',
                      animation: 'pulse 1.5s infinite',
                    })}
                  />
                  {remoteIsReconnecting ? 'Reconnecting...' : 'Waiting for phone'}
                  <span className={css({ color: 'gray.600' })}>·</span>
                  <button
                    type="button"
                    onClick={handleStartFreshSession}
                    className={css({
                      color: 'gray.500',
                      bg: 'transparent',
                      border: 'none',
                      cursor: 'pointer',
                      fontSize: 'xs',
                      textDecoration: 'underline',
                      _hover: { color: 'gray.300' },
                    })}
                  >
                    new session
                  </button>
                  <style>{`@keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.3; } }`}</style>
                </div>
              </div>
            ) : (
              /* Show camera frames */
              <div
                className={css({
                  position: 'relative',
                  width: '100%',
                  height: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                })}
              >
                {viewFrame ? (
                  frameImage('Remote camera view')
                ) : (
                  <div
                    className={css({
                      width: '100%',
                      height: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: 'gray.400',
                    })}
                  >
                    Waiting for frames...
                  </div>
                )}

                {/* Detection status indicator */}
                {statusIndicator}

                {/* Toolbar docked to feed - phone camera */}
                <div
                  data-element="feed-toolbar"
                  className={css({
                    position: 'absolute',
                    bottom: 0,
                    left: 0,
                    right: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 2,
                    p: 2,
                    bg: 'rgba(0, 0, 0, 0.6)',
                    backdropFilter: 'blur(4px)',
                  })}
                >
                  {/* Connection status */}
                  <div
                    className={css({
                      display: 'flex',
                      alignItems: 'center',
                      gap: 2,
                      fontSize: 'xs',
                      color: 'white',
                    })}
                  >
                    <span
                      className={css({
                        width: 2,
                        height: 2,
                        borderRadius: 'full',
                        bg: 'green.500',
                      })}
                    />
                    {remoteFrameRate} fps
                  </div>

                  {/* Toolbar buttons */}
                  <div className={css({ display: 'flex', gap: 1 })}>
                    {/* Torch toggle - if available on phone */}
                    {remoteIsTorchAvailable && (
                      <button
                        type="button"
                        onClick={() => setRemoteTorch(!remoteIsTorchOn)}
                        data-action="toggle-torch"
                        data-status={remoteIsTorchOn ? 'on' : 'off'}
                        className={css({
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: '36px',
                          height: '36px',
                          bg: remoteIsTorchOn ? 'yellow.600' : 'rgba(255, 255, 255, 0.15)',
                          color: 'white',
                          border: 'none',
                          borderRadius: 'md',
                          cursor: 'pointer',
                          fontSize: 'md',
                          _hover: {
                            bg: remoteIsTorchOn ? 'yellow.500' : 'rgba(255, 255, 255, 0.25)',
                          },
                        })}
                        title={remoteIsTorchOn ? 'Turn off flash' : 'Turn on flash'}
                      >
                        {remoteIsTorchOn ? '🔦' : '💡'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Camera source selector - segmented tabs */}
      <div
        data-element="source-selector"
        className={css({
          display: 'flex',
          gap: 0,
          bg: 'gray.800',
          borderRadius: 'lg',
          p: 1,
        })}
      >
        <button
          type="button"
          data-source="local"
          data-active={cameraSource === 'local' ? 'true' : 'false'}
          onClick={() => handleCameraSourceChange('local')}
          className={css({
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 2,
            py: 2,
            px: 3,
            bg: cameraSource === 'local' ? 'gray.700' : 'transparent',
            color: cameraSource === 'local' ? 'white' : 'gray.400',
            border: 'none',
            borderRadius: 'md',
            cursor: 'pointer',
            fontSize: 'sm',
            fontWeight: cameraSource === 'local' ? 'medium' : 'normal',
            transition: 'all 0.15s',
            _hover: {
              color: 'white',
              bg: cameraSource === 'local' ? 'gray.700' : 'gray.750',
            },
          })}
        >
          <span>💻</span>
          <span>This Device</span>
        </button>
        <button
          type="button"
          data-source="phone"
          data-active={cameraSource === 'phone' ? 'true' : 'false'}
          onClick={() => handleCameraSourceChange('phone')}
          className={css({
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 2,
            py: 2,
            px: 3,
            bg: cameraSource === 'phone' ? 'gray.700' : 'transparent',
            color: cameraSource === 'phone' ? 'white' : 'gray.400',
            border: 'none',
            borderRadius: 'md',
            cursor: 'pointer',
            fontSize: 'sm',
            fontWeight: cameraSource === 'phone' ? 'medium' : 'normal',
            transition: 'all 0.15s',
            _hover: {
              color: 'white',
              bg: cameraSource === 'phone' ? 'gray.700' : 'gray.750',
            },
          })}
        >
          <span>📱</span>
          <span>Phone Camera</span>
        </button>
      </div>

      {/* Crop settings - collapsible (hidden when phone not connected) */}
      {(cameraSource === 'local' || remoteIsPhoneConnected) && (
        <div
          data-element="crop-settings"
          className={css({
            bg: 'gray.800',
            borderRadius: 'md',
          })}
        >
          {/* Collapsible header - shows summary */}
          <button
            type="button"
            onClick={() => setIsCropSettingsExpanded(!isCropSettingsExpanded)}
            data-element="crop-settings-header"
            className={css({
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              p: 2,
              bg: 'transparent',
              border: 'none',
              cursor: 'pointer',
              color: 'white',
              _hover: { bg: 'gray.750' },
            })}
          >
            <div
              className={css({
                display: 'flex',
                alignItems: 'center',
                gap: 2,
              })}
            >
              <span
                className={css({
                  fontSize: 'xs',
                  color: 'gray.400',
                  transition: 'transform 0.15s',
                  transform: isCropSettingsExpanded ? 'rotate(90deg)' : 'rotate(0deg)',
                })}
              >
                ▶
              </span>
              <span className={css({ fontSize: 'sm', fontWeight: 'medium' })}>Crop</span>
              <span className={css({ color: 'gray.400', fontSize: 'sm' })}>·</span>
              {/* Status summary */}
              <span
                className={css({
                  color: isCropping ? 'green.300' : 'yellow.300',
                  fontSize: 'sm',
                })}
              >
                {isCropping ? 'Auto' : 'Looking...'}
              </span>
            </div>
          </button>

          {/* Expanded content */}
          {isCropSettingsExpanded && (
            <div
              data-element="crop-settings-content"
              className={css({
                display: 'flex',
                flexDirection: 'column',
                gap: 2,
                px: 2,
                pb: 2,
                borderTop: '1px solid',
                borderColor: 'gray.700',
              })}
            >
              {/* Auto crop status */}
              <div
                className={css({
                  display: 'flex',
                  alignItems: 'center',
                  gap: 2,
                  pt: 2,
                })}
              >
                <span
                  className={css({
                    width: '8px',
                    height: '8px',
                    borderRadius: 'full',
                    bg: isCropping ? 'green.400' : 'yellow.400',
                  })}
                />
                <span className={css({ color: 'white', fontSize: 'sm' })}>
                  {!isCropping
                    ? 'Looking for the abacus...'
                    : cameraSource === 'local'
                      ? 'Auto-cropping'
                      : 'Phone auto-cropping'}
                </span>
              </div>

              {/* Troubleshooting - clear all settings */}
              {showVisionControls && isVisionSetupComplete && (
                <div
                  className={css({
                    pt: 2,
                    mt: 2,
                    borderTop: '1px solid',
                    borderColor: 'gray.700',
                  })}
                >
                  <button
                    type="button"
                    data-action="clear-settings"
                    onClick={onClearSettings}
                    className={css({
                      fontSize: 'xs',
                      color: 'gray.500',
                      bg: 'transparent',
                      border: 'none',
                      cursor: 'pointer',
                      textDecoration: 'underline',
                      _hover: { color: 'gray.300' },
                    })}
                  >
                    Clear all settings
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Error display */}
      {cameraSource === 'local' && camera.error && (
        <div
          className={css({
            p: 3,
            bg: 'red.900',
            color: 'red.200',
            borderRadius: 'md',
            fontSize: 'sm',
          })}
        >
          {camera.error}
        </div>
      )}

      {/* Vision control buttons (when embedded in modal) */}
      {showVisionControls && (
        <div
          data-element="vision-controls"
          className={css({
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
            pt: 2,
            borderTop: '1px solid',
            borderColor: 'gray.700',
          })}
        >
          {/* Always show button, but disabled with explanation if setup not complete */}
          <button
            type="button"
            onClick={isVisionSetupComplete ? onToggleVision : undefined}
            disabled={!isVisionSetupComplete}
            className={css({
              px: 4,
              py: 2.5,
              bg: !isVisionSetupComplete ? 'gray.600' : isVisionEnabled ? 'red.600' : 'green.600',
              color: 'white',
              borderRadius: 'lg',
              fontWeight: 'semibold',
              fontSize: 'sm',
              border: 'none',
              cursor: isVisionSetupComplete ? 'pointer' : 'not-allowed',
              transition: 'all 0.2s',
              opacity: isVisionSetupComplete ? 1 : 0.7,
              _hover: isVisionSetupComplete
                ? {
                    bg: isVisionEnabled ? 'red.700' : 'green.700',
                    transform: 'scale(1.02)',
                  }
                : {},
            })}
          >
            {isVisionEnabled ? 'Disable Vision' : 'Enable Vision'}
          </button>

          {/* Explanation when setup is not complete */}
          {!isVisionSetupComplete && (
            <p
              data-element="setup-required-message"
              className={css({
                fontSize: 'sm',
                color: 'gray.400',
                textAlign: 'center',
              })}
            >
              {cameraSource === 'local'
                ? 'Waiting for camera access...'
                : !remoteIsPhoneConnected
                  ? 'Connect your phone to enable vision'
                  : 'Setting up camera...'}
            </p>
          )}
        </div>
      )}
    </motion.div>
  )
}

export default AbacusVisionBridge
