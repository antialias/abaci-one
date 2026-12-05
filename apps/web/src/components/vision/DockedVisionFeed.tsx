'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { AbacusReact } from '@soroban/abacus-react'
import { useMyAbacus } from '@/contexts/MyAbacusContext'
import { useFrameStability } from '@/hooks/useFrameStability'
import { useAbacusFrames } from '@/hooks/useAbacusFrames'
import { useClaimFrame, useCropReadTrigger } from '@/hooks/usePhoneCropReader'
import { useColumnClassifier } from '@/hooks/useColumnClassifier'
import { useDeskTrialLog } from '@/hooks/useDeskTrialLog'
import { useDeskViewCamera } from '@/hooks/useDeskViewCamera'
import {
  DEFAULT_ABACUS_COLUMNS,
  type FrameColumnsBy,
  isCountedFrame,
} from '@/lib/vision/frameColumns'
import { digitsToNumber, processPhoneFrame } from '@/lib/vision/frameProcessor'
import { DockKidPicture, dockKidState, readerState } from './DockKidState'
import { VisionCameraFeed } from './VisionCameraFeed'
import { css } from '../../../styled-system/css'

interface DockedVisionFeedProps {
  /** Called when a stable value is detected */
  onValueDetected?: (value: number) => void
  /** The desk camera's column count (the setting; the phone path uses the phone's count) */
  columnCount?: number
  /** Called when user wants to undock the abacus */
  onUndock?: () => void
}

/**
 * Renders the processed camera feed in place of the docked abacus
 *
 * When vision is enabled in MyAbacusContext, this component:
 * - For the local camera: opens the saved camera; the pipeline on this computer finds the abacus
 *   and cuts it out (useLocalAbacusFrames), as the phone does
 * - For the remote camera: receives the phone's cut frames
 * - Reads both kinds of frame through one path, and shows the feed with the kid's picture states
 */
export function DockedVisionFeed({
  onValueDetected,
  columnCount = DEFAULT_ABACUS_COLUMNS,
  onUndock,
}: DockedVisionFeedProps) {
  const {
    visionConfig,
    setDockedValue,
    setVisionEnabled,
    setVisionCamera,
    setVisionCameraSource,
    setVisionRemoteSession,
    setVisionMirrorMode,
    openVisionSetup,
    emitVisionFrame,
  } = useMyAbacus()

  const frameImageRef = useRef<HTMLImageElement>(null)
  const lastBroadcastTimeRef = useRef<number>(0)
  const isInferringRef = useRef(false) // Prevent concurrent inference

  // The phone's connection (this computer's camera has its own, below)
  const [isLoading, setIsLoading] = useState(true)
  const [connectionTimedOut, setConnectionTimedOut] = useState(false)
  const [detectedValue, setDetectedValue] = useState<number | null>(null)
  const [confidence, setConfidence] = useState(0)
  const [columnDigits, setColumnDigits] = useState<number[]>([])
  // The column count the phone's last frame carried (Gitea #68) and where it came from, or null
  // for a frame without one (read at the setting, as before: nothing shown); kept as the same
  // object while it doesn't change
  const [readColumns, setReadColumnsState] = useState<{ count: number; by: FrameColumnsBy } | null>(
    null
  )
  const setReadColumns = useCallback((next: { count: number; by: FrameColumnsBy } | null) => {
    setReadColumnsState((prev) =>
      prev === next || (prev && next && prev.count === next.count && prev.by === next.by)
        ? prev
        : next
    )
  }, [])
  // Use persisted mirror mode from context (survives component remounts)
  const showAbacusMirror = visionConfig.showMirrorMode ?? false
  const setShowAbacusMirror = setVisionMirrorMode
  // Show a subtle recommendation to try mirror mode when detection is working well
  const [showMirrorHint, setShowMirrorHint] = useState(false)
  // Track if user has dismissed the hint or engaged with mirror mode
  const hintDismissedRef = useRef(false)

  // ML column classifier hook
  const classifier = useColumnClassifier()

  // Preload the ML model when component mounts
  useEffect(() => {
    classifier.preload()
  }, [classifier])

  // Stability tracking for detected values (hook must be called unconditionally)
  const stability = useFrameStability()
  // `stability` and `classifier` are new objects each render; these are stable
  const { pushFrame } = stability
  const { isModelLoaded, classifyColumns, preload: preloadModel } = classifier
  const claimFrame = useClaimFrame()

  // Determine camera source from explicit activeCameraSource field
  const isLocalCamera = visionConfig.activeCameraSource === 'local'
  const isRemoteCamera = visionConfig.activeCameraSource === 'phone'

  // This computer's camera: the remembered one (by id, else by label), else a Desk View camera,
  // else the default; opened again when its picture stops and the cameras change or the page is
  // shown again (useDeskViewCamera). A camera that is gone never turns vision off.
  const deskCamera = useDeskViewCamera()
  const {
    requestCamera: openDeskCamera,
    stopCamera: stopDeskCamera,
    reopen: reopenDeskCamera,
  } = deskCamera
  const videoStream = isLocalCamera ? deskCamera.videoStream : null
  const error = isLocalCamera ? deskCamera.error : null

  // The frames read: the phone's over the socket, or this computer's camera's through the
  // pipeline here; one shape, one reading path
  const frames = useAbacusFrames(
    isRemoteCamera
      ? { kind: 'phone' }
      : { kind: 'desk', stream: isLocalCamera ? videoStream : null }
  )
  const {
    isPhoneConnected: remoteIsPhoneConnected,
    subscribe: remoteSubscribe,
    unsubscribe: remoteUnsubscribe,
    expiredSessionId: remoteExpiredSessionId,
  } = frames.remote
  const { read: trialRead, stable: trialStable } = useDeskTrialLog(
    // The phone's trial is opened here; this computer's camera's is its own, written into
    isRemoteCamera ? visionConfig.remoteCameraSessionId : null,
    isLocalCamera ? frames.trialLog : null
  )
  // The picture shown: the abacus frame, or the phone's full-desk frame only until the first
  // abacus frame arrives (so it can be aimed; the desk camera shows its own video then). Reading,
  // column pictures and observers use the abacus frame alone.
  const abacusFrame = frames.latestAbacusFrame
  const shownFrame = abacusFrame ?? frames.latestFrame

  // The desk camera starts by itself only when camera permission is already granted, so a page
  // load (vision is remembered on) never brings up a permission prompt; otherwise it waits for a
  // tap. Null while that is being checked.
  const [deskCameraAllowed, setDeskCameraAllowed] = useState<boolean | null>(null)
  useEffect(() => {
    if (!visionConfig.enabled || !isLocalCamera || deskCameraAllowed !== null) return
    let cancelled = false
    cameraPermissionGranted().then((granted) => {
      if (!cancelled) setDeskCameraAllowed(granted)
    })
    return () => {
      cancelled = true
    }
  }, [visionConfig.enabled, isLocalCamera, deskCameraAllowed])
  const deskNeedsTap = isLocalCamera && deskCameraAllowed === false

  // The remembered camera, read when the camera opens (saving a refreshed id must not reopen it).
  // Configs saved before it was recorded who chose the camera count as chosen for the person.
  const savedCameraRef = useRef({
    deviceId: visionConfig.cameraDeviceId,
    label: visionConfig.cameraLabel ?? null,
    byHand: visionConfig.cameraPickedByHand ?? false,
  })
  savedCameraRef.current = {
    deviceId: visionConfig.cameraDeviceId,
    label: visionConfig.cameraLabel ?? null,
    byHand: visionConfig.cameraPickedByHand ?? false,
  }

  // Start local camera when component mounts (only for local camera), once allowed
  useEffect(() => {
    if (!visionConfig.enabled || !isLocalCamera || !deskCameraAllowed) return
    const saved = savedCameraRef.current
    openDeskCamera(saved.deviceId ?? undefined, { label: saved.label, byHand: saved.byHand })
    return () => stopDeskCamera()
  }, [visionConfig.enabled, isLocalCamera, deskCameraAllowed, openDeskCamera, stopDeskCamera])

  // Remember the camera: a new id found by its label, or the camera chosen for the person when
  // they chose none
  const preferredDeskCamera = deskCamera.preferred
  useEffect(() => {
    if (!isLocalCamera || !preferredDeskCamera) return
    const saved = savedCameraRef.current
    if (
      saved.deviceId === preferredDeskCamera.deviceId &&
      (saved.label ?? '') === preferredDeskCamera.label &&
      saved.byHand === preferredDeskCamera.byHand
    ) {
      return
    }
    setVisionCamera(preferredDeskCamera.deviceId, {
      label: preferredDeskCamera.label,
      pickedByHand: preferredDeskCamera.byHand,
    })
  }, [isLocalCamera, preferredDeskCamera, setVisionCamera])

  // A camera picked elsewhere (the setup, open over the dock) is opened here too: when the saved
  // camera changes to one other than the dock's own (by id, or by who chose it). The dock's own
  // saves (a refreshed id, a camera chosen for the person) match it, so they reopen nothing.
  const preferredDeskCameraRef = useRef(preferredDeskCamera)
  preferredDeskCameraRef.current = preferredDeskCamera
  const savedDeviceId = visionConfig.cameraDeviceId
  const savedByHand = visionConfig.cameraPickedByHand ?? false
  useEffect(() => {
    const preferred = preferredDeskCameraRef.current
    if (!isLocalCamera || !preferred || !savedDeviceId) return
    if (preferred.deviceId === savedDeviceId && preferred.byHand === savedByHand) return
    openDeskCamera(savedDeviceId, {
      label: savedCameraRef.current.label,
      byHand: savedByHand,
    })
  }, [isLocalCamera, savedDeviceId, savedByHand, openDeskCamera])

  // Until the camera's first picture: checking permission, or opening. A camera whose picture
  // stopped keeps its stream, so the dock shows it asleep, not loading.
  const localLoading =
    deskCameraAllowed === null ||
    (deskCameraAllowed === true && videoStream === null && error === null)

  // Subscribe to remote camera session
  useEffect(() => {
    if (!visionConfig.enabled || !isRemoteCamera || !visionConfig.remoteCameraSessionId) {
      return
    }

    setIsLoading(true)
    remoteSubscribe(visionConfig.remoteCameraSessionId)

    return () => {
      remoteUnsubscribe()
    }
  }, [
    visionConfig.enabled,
    isRemoteCamera,
    visionConfig.remoteCameraSessionId,
    remoteSubscribe,
    remoteUnsubscribe,
  ])

  // The server says the pairing is gone (expired or invalid): forget it, so setup is incomplete,
  // this dock goes away and the kid gets the on-screen abacus back. A grown-up pairs again from
  // setup.
  useEffect(() => {
    if (remoteExpiredSessionId && remoteExpiredSessionId === visionConfig.remoteCameraSessionId) {
      setVisionRemoteSession(null)
    }
  }, [remoteExpiredSessionId, visionConfig.remoteCameraSessionId, setVisionRemoteSession])

  // Update loading state when remote camera connects
  useEffect(() => {
    if (isRemoteCamera && remoteIsPhoneConnected) {
      setIsLoading(false)
      setConnectionTimedOut(false)
    }
  }, [isRemoteCamera, remoteIsPhoneConnected])

  // Connection timeout for remote camera - show remediation options after 15 seconds
  useEffect(() => {
    if (!isRemoteCamera || !isLoading || remoteIsPhoneConnected) {
      return
    }

    const timeoutId = setTimeout(() => {
      setConnectionTimedOut(true)
    }, 15000) // 15 seconds

    return () => clearTimeout(timeoutId)
  }, [isRemoteCamera, isLoading, remoteIsPhoneConnected])

  // Read the abacus frame (the phone's, or this computer's camera's) as a number. Each frame is
  // read once, and frames come at most about 10 a second, so no rate limit here.
  const readCrop = useCallback(() => {
    // Skip detection while the model is not ready. A frame is the lazy moment to ask again
    // for a model that was unavailable (preload answers from memory within its retry interval)
    if (!isModelLoaded) {
      void preloadModel()
      return
    }

    if (!frames.connected || !abacusFrame) {
      return
    }

    const image = frameImageRef.current
    if (!image || !image.complete || image.naturalWidth === 0) {
      return
    }

    // One column count: the phone's counter's. Until it has a settled count the frame carries
    // none, and nothing is read (no even split at the setting); the feed shows it is looking.
    if (!isCountedFrame(abacusFrame)) {
      setReadColumns(null)
      return
    }

    // Prevent concurrent inference
    if (isInferringRef.current) return
    if (!claimFrame(abacusFrame)) return

    // Frames come cut on their slots at the counted column count
    const cut = processPhoneFrame(image, abacusFrame, columnCount)
    setReadColumns({ count: cut.count, by: cut.by })
    const columnImages = cut.columns
    if (columnImages.length === 0) return

    // Use ML-based digit classification (async)
    isInferringRef.current = true
    return classifyColumns(columnImages)
      .then((results) => {
        if (!results || results.digits.length === 0) return

        // Extract digits and minimum confidence
        const { digits, confidences } = results
        const minConfidence = Math.min(...confidences)

        trialRead({
          view: 'docked',
          reader: 'model',
          frame: abacusFrame,
          columns: cut.count,
          digits,
          confidences,
        })

        // Store column digits for AbacusMirror display
        setColumnDigits(digits)

        // Convert to number
        const value = digitsToNumber(digits)

        // Push to stability buffer
        pushFrame(value, minConfidence)
      })
      .finally(() => {
        isInferringRef.current = false
      })
  }, [
    frames.connected,
    abacusFrame,
    columnCount,
    isModelLoaded,
    preloadModel,
    classifyColumns,
    claimFrame,
    pushFrame,
    trialRead,
    setReadColumns,
  ])
  const triggerRead = useCropReadTrigger(readCrop)

  // Handle stable value changes
  useEffect(() => {
    if (stability.stableValue !== null && stability.stableValue !== detectedValue) {
      trialStable('docked', stability.stableValue)
      setDetectedValue(stability.stableValue)
      setConfidence(stability.currentConfidence)
      setDockedValue(stability.stableValue)
      onValueDetected?.(stability.stableValue)
    }
  }, [
    stability.stableValue,
    stability.currentConfidence,
    detectedValue,
    setDockedValue,
    onValueDetected,
    trialStable,
  ])

  // Show a subtle hint to try mirror mode when detection has been stable
  // Once shown, keep it visible until dismissed or mirror mode enabled
  // This prevents flashing when stability temporarily drops
  useEffect(() => {
    if (!classifier.isModelLoaded) return
    if (hintDismissedRef.current) return // Don't show again if dismissed this session
    if (showAbacusMirror) return // Already in mirror mode, no need to suggest it
    if (showMirrorHint) return // Already showing, don't re-evaluate

    // Only SET to true when stable, never set back to false (sticky once shown)
    const isStable = stability.consecutiveFrames >= 3
    if (isStable && columnDigits.length > 0) {
      setShowMirrorHint(true)
    }
  }, [
    stability.consecutiveFrames,
    classifier.isModelLoaded,
    showAbacusMirror,
    columnDigits.length,
    showMirrorHint,
  ])

  // Broadcast vision frames to observers (5fps to save bandwidth)
  const BROADCAST_INTERVAL_MS = 200
  useEffect(() => {
    if (!visionConfig.enabled) return

    let running = true

    const broadcastLoop = () => {
      if (!running) return

      const now = performance.now()
      if (now - lastBroadcastTimeRef.current >= BROADCAST_INTERVAL_MS) {
        lastBroadcastTimeRef.current = now

        // The abacus frame, from either camera, is already a base64 JPEG
        if (abacusFrame) {
          emitVisionFrame({
            imageData: abacusFrame.imageData,
            detectedValue,
            confidence,
            source: frames.source,
            ...(frames.pipeline ? { pipeline: frames.pipeline.pipeline } : {}),
          })
        }
      }

      requestAnimationFrame(broadcastLoop)
    }

    broadcastLoop()

    return () => {
      running = false
    }
  }, [
    visionConfig.enabled,
    abacusFrame,
    frames.source,
    frames.pipeline,
    detectedValue,
    confidence,
    emitVisionFrame,
  ])

  // What the kid sees the camera doing (a picture each; see DockKidState). "No reader" only once
  // the reader is known to be none or unavailable, not while it loads.
  const reader = readerState(classifier)
  const camera = isRemoteCamera ? 'phone' : 'desk'
  const kidState = dockKidState({
    needsTap: deskNeedsTap,
    cameraFailed: error !== null,
    connected: frames.connected,
    // The desk camera's own video is its picture until the abacus is cut out
    hasPicture: shownFrame !== null || (isLocalCamera && videoStream !== null),
    reader,
    hasAbacusFrame: abacusFrame !== null,
    counted: abacusFrame !== null && isCountedFrame(abacusFrame),
  })

  const handleDisableVision = (e: React.MouseEvent) => {
    e.stopPropagation()
    setVisionEnabled(false)
    stopDeskCamera()
  }

  if (error) {
    // The camera would not open: a picture for the kid, the off switch for a grown-up
    return (
      <div
        data-component="docked-vision-feed"
        data-status="error"
        data-kid-state="no-camera"
        title={error}
        className={css({
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 2,
          p: 3,
          bg: 'gray.800/50',
          borderRadius: 'lg',
          color: 'gray.300',
        })}
      >
        <DockKidPicture state="no-camera" camera="desk" />
        <button
          type="button"
          onClick={handleDisableVision}
          className={css({
            px: 2,
            py: 0.5,
            bg: 'transparent',
            color: 'gray.500',
            fontSize: '10px',
            border: 'none',
            cursor: 'pointer',
          })}
        >
          Turn off camera
        </button>
      </div>
    )
  }

  if (deskNeedsTap) {
    return (
      <div
        data-component="docked-vision-feed"
        data-status="needs-tap"
        data-kid-state="tap"
        className={css({
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 2,
          p: 3,
          bg: 'gray.800/50',
          borderRadius: 'lg',
          color: 'gray.300',
        })}
      >
        <button
          type="button"
          data-action="start-desk-camera"
          aria-label="Start the camera"
          onClick={(e) => {
            e.stopPropagation()
            setDeskCameraAllowed(true)
          }}
          className={css({
            p: 3,
            bg: 'blue.600',
            borderRadius: 'full',
            border: 'none',
            cursor: 'pointer',
            _hover: { bg: 'blue.500' },
          })}
        >
          <DockKidPicture state="tap" caption={false} />
        </button>
        <button
          type="button"
          onClick={handleDisableVision}
          className={css({
            px: 2,
            py: 0.5,
            bg: 'transparent',
            color: 'gray.500',
            fontSize: '10px',
            border: 'none',
            cursor: 'pointer',
          })}
        >
          Turn off camera
        </button>
      </div>
    )
  }

  if (isLocalCamera ? localLoading : isLoading) {
    return (
      <div
        data-component="docked-vision-feed"
        data-status="loading"
        data-timed-out={connectionTimedOut ? 'true' : undefined}
        className={css({
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 2,
          p: 3,
          bg: 'gray.800/50',
          borderRadius: 'lg',
          color: 'gray.400',
        })}
      >
        {isRemoteCamera ? (
          // The kid's picture: waiting for the phone. The words below are for grown-ups.
          <DockKidPicture state="waiting" />
        ) : (
          <span className={css({ fontSize: 'xl' })}>📷</span>
        )}
        <span className={css({ fontSize: '10px', textAlign: 'center', color: 'gray.500' })}>
          {isRemoteCamera
            ? connectionTimedOut
              ? 'Phone not connecting'
              : 'Connecting to phone...'
            : 'Starting camera...'}
        </span>

        {/* Remote camera: Always show session info and controls */}
        {isRemoteCamera && (
          <div
            data-element="connection-info"
            className={css({
              display: 'flex',
              flexDirection: 'column',
              gap: 2,
              mt: 1,
              width: '100%',
            })}
          >
            {/* Show session ID so user can verify phone is scanning the right code */}
            {visionConfig.remoteCameraSessionId && (
              <div
                className={css({
                  fontSize: '10px',
                  color: 'gray.500',
                  textAlign: 'center',
                  fontFamily: 'mono',
                  wordBreak: 'break-all',
                })}
              >
                Session: {visionConfig.remoteCameraSessionId.substring(0, 8)}...
              </div>
            )}

            {/* Helpful hint when waiting */}
            {!connectionTimedOut && (
              <div
                className={css({
                  fontSize: '10px',
                  color: 'gray.500',
                  textAlign: 'center',
                  lineHeight: '1.4',
                })}
              >
                Scan the QR code on your phone
              </div>
            )}

            {/* Timeout message with explanation */}
            {connectionTimedOut && (
              <div
                className={css({
                  fontSize: '10px',
                  color: 'orange.400',
                  textAlign: 'center',
                  lineHeight: '1.4',
                  mb: 1,
                })}
              >
                Phone may have scanned a different session or disconnected
              </div>
            )}

            {/* Action buttons - always visible for remote camera */}
            <div
              data-element="connection-actions"
              className={css({
                display: 'flex',
                flexDirection: 'column',
                gap: 1.5,
                width: '100%',
              })}
            >
              <button
                type="button"
                onClick={() => {
                  setConnectionTimedOut(false)
                  remoteUnsubscribe()
                  if (visionConfig.remoteCameraSessionId) {
                    remoteSubscribe(visionConfig.remoteCameraSessionId)
                  }
                }}
                className={css({
                  px: 3,
                  py: 1.5,
                  bg: connectionTimedOut ? 'blue.600' : 'gray.700',
                  color: 'white',
                  borderRadius: 'md',
                  fontSize: 'xs',
                  fontWeight: 'medium',
                  border: 'none',
                  cursor: 'pointer',
                  _hover: { bg: connectionTimedOut ? 'blue.500' : 'gray.600' },
                })}
              >
                {connectionTimedOut ? 'Retry Connection' : 'Refresh'}
              </button>
              <button
                type="button"
                onClick={() => {
                  openVisionSetup()
                }}
                className={css({
                  px: 3,
                  py: 1.5,
                  bg: 'gray.700',
                  color: 'white',
                  borderRadius: 'md',
                  fontSize: 'xs',
                  fontWeight: 'medium',
                  border: 'none',
                  cursor: 'pointer',
                  _hover: { bg: 'gray.600' },
                })}
              >
                New Session
              </button>
              <button
                type="button"
                onClick={handleDisableVision}
                className={css({
                  px: 3,
                  py: 1,
                  bg: 'transparent',
                  color: 'gray.500',
                  borderRadius: 'md',
                  fontSize: '10px',
                  border: 'none',
                  cursor: 'pointer',
                  _hover: { color: 'gray.300' },
                })}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <div
      data-component="docked-vision-feed"
      data-status="active"
      data-source={isRemoteCamera ? 'remote' : 'local'}
      data-kid-state={kidState}
      className={css({
        display: 'flex',
        flexDirection: 'column',
        borderRadius: 'lg',
        bg: 'black',
        width: '100%',
        height: '100%',
        minHeight: 0, // Allow flex shrinking
      })}
    >
      {/* Main content area - takes available space above status bar */}
      <div
        data-element="vision-content"
        className={css({
          flex: '1 1 auto',
          minHeight: 0, // Allow shrinking
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
          position: 'relative',
        })}
      >
        {/* AbacusReact mirror mode - shows detected values */}
        {showAbacusMirror && columnDigits.length > 0 ? (
          <div
            data-element="abacus-mirror"
            className={css({
              width: '100%',
              height: '100%',
              display: 'flex',
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              bg: 'gray.900',
              p: '8px',
            })}
          >
            {/* Main AbacusReact display - takes available space */}
            <div
              data-element="abacus-main"
              className={css({
                flex: '1 1 auto',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                minWidth: 0,
                height: '100%',
              })}
            >
              <AbacusReact
                value={detectedValue ?? 0}
                columns={columnDigits.length}
                interactive={false}
                animated={true}
                showNumbers={true}
                scaleFactor={1.2}
              />
            </div>

            {/* Video preview - fixed width sidebar */}
            <div
              data-element="video-preview"
              className={css({
                flex: '0 0 auto',
                width: '60px',
                height: '80px',
                borderRadius: 'md',
                overflow: 'hidden',
                border: '2px solid rgba(255,255,255,0.6)',
                boxShadow: '0 2px 8px rgba(0,0,0,0.4)',
                bg: 'black',
              })}
            >
              {shownFrame ? (
                <img
                  // A new element when the first abacus frame replaces the desk view,
                  // so nothing reads a desk picture still held by the old one
                  key={abacusFrame ? 'abacus' : 'desk'}
                  ref={frameImageRef}
                  src={`data:image/jpeg;base64,${shownFrame.imageData}`}
                  onLoad={triggerRead}
                  alt="Camera view"
                  // A frame cut on its slots (Gitea #68) grows with the count (up to 1388 × 410
                  // at 21): shown whole. Other frames are cropped to fill, as before.
                  className={
                    shownFrame.columns !== undefined
                      ? css({ width: '100%', height: '100%', objectFit: 'contain' })
                      : css({ width: '100%', height: '100%', objectFit: 'cover' })
                  }
                />
              ) : (
                isLocalCamera && <VisionCameraFeed videoStream={videoStream} />
              )}
            </div>
          </div>
        ) : (
          <>
            {/* The abacus frame, from either camera (or the phone's desk view to aim it) */}
            {shownFrame && (
              <img
                key={abacusFrame ? 'abacus' : 'desk'}
                ref={frameImageRef}
                src={`data:image/jpeg;base64,${shownFrame.imageData}`}
                onLoad={triggerRead}
                alt="Camera view"
                className={css({
                  width: '100%',
                  height: 'auto',
                  objectFit: 'contain',
                })}
              />
            )}

            {/* The desk camera's own video, to aim it, until the abacus is cut out */}
            {isLocalCamera && !shownFrame && <VisionCameraFeed videoStream={videoStream} />}

            {/* No picture from the phone yet: room for the waiting picture */}
            {isRemoteCamera && !shownFrame && (
              <div className={css({ width: '100%', aspectRatio: '2/1' })} />
            )}
          </>
        )}

        {/* The kid's picture of what the camera is doing, over the feed. Asleep and waiting
            cover it (the picture is old or absent); looking and no-model sit in a corner so the
            abacus can still be aimed. Reading needs none: the number below says it. */}
        {kidState !== 'reading' && (
          <div
            data-element="kid-state-overlay"
            className={css(
              kidState === 'asleep' || kidState === 'waiting'
                ? {
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    bg: 'rgba(0, 0, 0, 0.6)',
                    pointerEvents: 'none',
                  }
                : {
                    position: 'absolute',
                    top: 1,
                    left: 1,
                    p: 1,
                    bg: 'rgba(0, 0, 0, 0.55)',
                    borderRadius: 'md',
                    pointerEvents: 'none',
                  }
            )}
          >
            {isLocalCamera && kidState === 'asleep' ? (
              // A tap opens the camera again (as do the cameras changing and the page coming back)
              <button
                type="button"
                data-action="wake-desk-camera"
                aria-label="Start the camera again"
                onClick={(e) => {
                  e.stopPropagation()
                  reopenDeskCamera()
                }}
                className={css({
                  bg: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  pointerEvents: 'auto',
                })}
              >
                <DockKidPicture state={kidState} camera={camera} size="big" />
              </button>
            ) : (
              <DockKidPicture
                state={kidState}
                camera={camera}
                size={kidState === 'asleep' || kidState === 'waiting' ? 'big' : 'small'}
              />
            )}
          </div>
        )}
      </div>

      {/* Unified status bar - combines detection info, mode toggle, and close button */}
      <div
        data-element="vision-status-bar"
        className={css({
          flex: '0 0 auto', // Don't grow, don't shrink
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          px: 2,
          py: 1.5,
          bg: 'rgba(0, 0, 0, 0.85)',
          borderTop: '1px solid rgba(255, 255, 255, 0.1)',
        })}
      >
        {/* Left side: Status (detected value or loading message) */}
        <div
          className={css({
            display: 'flex',
            alignItems: 'center',
            gap: 2,
            minWidth: 0,
          })}
        >
          {reader === 'loading' ? (
            <DockKidPicture state="loading" size="small" />
          ) : reader === 'none' ? (
            <DockKidPicture state="no-model" size="small" />
          ) : (
            <>
              {/* Detected value */}
              <span
                className={css({
                  fontSize: 'md',
                  fontWeight: 'bold',
                  color: 'white',
                  fontFamily: 'mono',
                })}
              >
                {detectedValue !== null ? detectedValue : '---'}
              </span>
              {/* Columns read: counted by the phone from the picture, or the setting */}
              {readColumns && (
                <span
                  data-element="column-count"
                  data-columns={readColumns.count}
                  data-columns-by={readColumns.by}
                  title={
                    readColumns.by === 'counted'
                      ? 'Columns counted from the picture'
                      : 'Columns from the column-count setting'
                  }
                  className={css({
                    fontSize: 'xs',
                    color: readColumns.by === 'counted' ? 'green.300' : 'gray.400',
                    whiteSpace: 'nowrap',
                  })}
                >
                  {readColumns.count} cols · {readColumns.by}
                </span>
              )}
              {/* Stability dots - show detection stability */}
              {stability.consecutiveFrames > 0 && (
                <div
                  className={css({
                    display: 'flex',
                    gap: '2px',
                    alignItems: 'center',
                  })}
                  title={`Stability: ${stability.consecutiveFrames}/3`}
                >
                  {Array.from({ length: 3 }).map((_, i) => (
                    <div
                      key={i}
                      className={css({
                        w: '5px',
                        h: '5px',
                        borderRadius: 'full',
                        bg: i < stability.consecutiveFrames ? 'green.400' : 'gray.600',
                      })}
                    />
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        {/* Center: Mode toggle with text labels */}
        <div
          className={css({
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            position: 'relative',
          })}
        >
          {columnDigits.length > 0 && (
            <>
              <div
                data-element="mode-toggle"
                className={css({
                  display: 'flex',
                  bg: 'rgba(255, 255, 255, 0.1)',
                  borderRadius: 'md',
                  p: '2px',
                })}
              >
                <button
                  type="button"
                  data-action="show-video"
                  onClick={() => setShowAbacusMirror(false)}
                  title="Show camera feed"
                  className={css({
                    px: 2,
                    py: 0.5,
                    borderRadius: 'sm',
                    border: 'none',
                    fontSize: 'xs',
                    fontWeight: 'medium',
                    cursor: 'pointer',
                    transition: 'all 0.15s',
                    bg: !showAbacusMirror ? 'blue.500' : 'transparent',
                    color: !showAbacusMirror ? 'white' : 'gray.400',
                    _hover: {
                      color: 'white',
                    },
                  })}
                >
                  Video
                </button>
                <button
                  type="button"
                  data-action="show-mirror"
                  onClick={() => {
                    hintDismissedRef.current = true
                    setShowMirrorHint(false)
                    setShowAbacusMirror(true)
                  }}
                  title="Show digital abacus mirror"
                  className={css({
                    px: 2,
                    py: 0.5,
                    borderRadius: 'sm',
                    border: 'none',
                    fontSize: 'xs',
                    fontWeight: 'medium',
                    cursor: 'pointer',
                    transition: 'all 0.15s',
                    bg: showAbacusMirror ? 'blue.500' : 'transparent',
                    color: showAbacusMirror ? 'white' : 'gray.400',
                    _hover: {
                      color: 'white',
                    },
                  })}
                >
                  Mirror
                </button>
              </div>

              {/* Subtle hint when detection is working well */}
              {showMirrorHint && !showAbacusMirror && (
                <div
                  data-element="mirror-hint"
                  className={css({
                    position: 'absolute',
                    top: '-22px',
                    left: '50%',
                    transform: 'translateX(-50%)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '2px',
                    bg: 'green.600',
                    borderRadius: 'full',
                    whiteSpace: 'nowrap',
                    animation: 'pulse 2s ease-in-out infinite',
                  })}
                >
                  {/* Main clickable area - enables mirror mode */}
                  <button
                    type="button"
                    onClick={() => {
                      hintDismissedRef.current = true
                      setShowMirrorHint(false)
                      setShowAbacusMirror(true)
                    }}
                    className={css({
                      px: 2,
                      py: 0.5,
                      bg: 'transparent',
                      border: 'none',
                      color: 'white',
                      fontSize: '10px',
                      fontWeight: 'medium',
                      cursor: 'pointer',
                      _hover: {
                        bg: 'green.500',
                      },
                      borderRadius: 'full',
                      borderTopRightRadius: 0,
                      borderBottomRightRadius: 0,
                    })}
                  >
                    ✨ Try Mirror
                  </button>
                  {/* Dismiss button */}
                  <button
                    type="button"
                    data-action="dismiss-mirror-hint"
                    onClick={(e) => {
                      e.stopPropagation()
                      hintDismissedRef.current = true
                      setShowMirrorHint(false)
                    }}
                    title="Dismiss"
                    className={css({
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      w: '16px',
                      h: '16px',
                      mr: '2px',
                      bg: 'transparent',
                      border: 'none',
                      color: 'green.200',
                      fontSize: '10px',
                      cursor: 'pointer',
                      borderRadius: 'full',
                      _hover: {
                        bg: 'green.700',
                        color: 'white',
                      },
                    })}
                  >
                    ✕
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {/* Right side: Undock + Close buttons */}
        <div className={css({ display: 'flex', alignItems: 'center', gap: 1 })}>
          {onUndock && (
            <button
              type="button"
              data-action="undock-abacus"
              onClick={(e) => {
                e.stopPropagation()
                onUndock()
              }}
              title="Undock abacus"
              className={css({
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                w: '24px',
                h: '24px',
                bg: 'transparent',
                border: '1px solid rgba(255, 255, 255, 0.3)',
                borderRadius: 'md',
                color: 'gray.400',
                fontSize: 'xs',
                cursor: 'pointer',
                transition: 'all 0.15s',
                _hover: {
                  bg: 'blue.600',
                  borderColor: 'blue.600',
                  color: 'white',
                },
              })}
            >
              ↗
            </button>
          )}
          <button
            type="button"
            data-action="disable-vision"
            onClick={handleDisableVision}
            title="Turn off camera"
            className={css({
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              w: '24px',
              h: '24px',
              bg: 'transparent',
              border: '1px solid rgba(255, 255, 255, 0.3)',
              borderRadius: 'md',
              color: 'gray.400',
              fontSize: 'xs',
              cursor: 'pointer',
              transition: 'all 0.15s',
              _hover: {
                bg: 'red.600',
                borderColor: 'red.600',
                color: 'white',
              },
            })}
          >
            ✕
          </button>
        </div>
      </div>
    </div>
  )
}

/** Whether camera permission is already granted here (false when it can't be told). */
async function cameraPermissionGranted(): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) return false
    const status = await navigator.permissions.query({ name: 'camera' as PermissionName })
    return status.state === 'granted'
  } catch {
    return false
  }
}
