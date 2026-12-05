'use client'

import { useParams } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { VisionCameraFeed } from '@/components/vision/VisionCameraFeed'
import { usePhoneCamera } from '@/hooks/usePhoneCamera'
import { type FrameMode, useRemoteCameraPhone } from '@/hooks/useRemoteCameraPhone'
import { useScreenWakeLock } from '@/hooks/useScreenWakeLock'
import { PHONE_TOKEN_HEADER, phoneTokenFromHash } from '@/lib/remote-camera/phone-token'
import { buildPhoneGrid } from '@/lib/vision/phoneGrid'
import type { LookResult, SendWanted } from '@/lib/vision/phonePipeline'
import {
  createPhonePipelineClient,
  type PhonePipelineClient,
} from '@/lib/vision/phonePipelineClient'
import {
  cameraSettings,
  createPhoneTrialRecorder,
  cropSourceLine,
  finderRunLine,
} from '@/lib/vision/phoneTrialLog'
import { openTrialLog, TRIAL_LOG_ENABLED, type TrialLog } from '@/lib/vision/trialLog'
import type { CalibrationGrid } from '@/types/vision'
import { css } from '../../../../styled-system/css'

type ConnectionStatus = 'connecting' | 'connected' | 'error' | 'expired'

/**
 * Phone Camera Page
 *
 * Accessed by scanning QR code on desktop.
 * Starts streaming immediately, finds the abacus with the frame finder and cuts it out.
 */
export default function RemoteCameraPage() {
  const params = useParams<{ sessionId: string }>()
  const sessionId = params.sessionId

  // Session validation state
  const [sessionStatus, setSessionStatus] = useState<ConnectionStatus>('connecting')
  const [sessionError, setSessionError] = useState<string | null>(null)

  // Camera state - defaults to back camera (environment)
  const {
    isLoading: isCameraLoading,
    error: cameraError,
    isPermissionDenied: isCameraDenied,
    stream: videoStream,
    facingMode,
    isTorchOn,
    isTorchAvailable,
    availableDevices,
    start: startCamera,
    stop: stopCamera,
    flipCamera,
    toggleTorch,
    setTorch,
  } = usePhoneCamera({ initialFacingMode: 'environment' })

  // The laptop asked for raw frames (an admin capture page): the phone then stops finding and
  // cutting the abacus, and the hook's send loop sends the whole picture. Set from the socket
  // handler BEFORE the hook's state updates, so the loop sees it on its next frame.
  const rawRequestedRef = useRef(false)
  const [rawRequested, setRawRequested] = useState(false)
  const handleDesktopSetMode = useCallback((mode: 'raw' | 'cropped') => {
    rawRequestedRef.current = mode === 'raw'
    setRawRequested(mode === 'raw')
  }, [])

  // Remote camera connection - pass setTorch for desktop control
  const {
    isConnected,
    isSending,
    frameMode,
    error: connectionError,
    isRefused,
    connect,
    disconnect,
    startSending,
    stopSending,
    setFrameMode,
    emitTorchState,
    sendEncodedFrame,
  } = useRemoteCameraPhone({
    onTorchRequest: setTorch,
    onDesktopSetMode: handleDesktopSetMode,
  })

  // The grid drawn over the video, at the corners the phone cuts at
  const [calibration, setCalibration] = useState<CalibrationGrid | null>(null)
  const [isVideoReady, setIsVideoReady] = useState(false)

  // The look at each frame (phonePipeline.ts): the frame finder (Gitea #62) and its hold, the
  // column counter (Gitea #68, #70) and its count hold, the cut and the JPEG, in a worker when the
  // browser can (phonePipelineClient.ts). One per page, so the holds outlive the loop's restarts.
  // One look at a time: the next frame is grabbed when the last look has answered.
  const pipelineRef = useRef<PhonePipelineClient | null>(null)
  const lookingRef = useRef<Promise<void> | null>(null)
  // When the next frame is worth grabbing (phonePipeline.ts's nextInMs and wake): woken by a run
  // or a load ending, or at `dueAt` (this page's clock). Checked on the loop's animation frames.
  const nextLookRef = useRef({ woken: true, dueAt: 0 })
  // Each finder run's picture in the trial log (its `det` line), by the look it started on
  const finderSrcRef = useRef(new Map<number, { t: number; frame?: string }>())
  // The hook's frame mode, for the look loop: the whole desk goes from the look only once the
  // frames are cropped (before that the hook's send loop sends it)
  const frameModeRef = useRef<FrameMode>(frameMode)
  useEffect(() => {
    frameModeRef.current = frameMode
  }, [frameMode])
  // Whether the phone cuts at the finder's hold, for the status line and the trial log
  // (written when it changes)
  const [cropBy, setCropBy] = useState<'finder' | null>(null)
  const cropByRef = useRef<'finder' | null>(null)
  // The count the frames are cut at, shown under the picture
  const [countedColumns, setCountedColumns] = useState<number | null>(null)
  // Whether the frames going out now are counted (cut on the counter's slots): the laptop reads
  // only those, so the phone shows "found" only then, and "looking" before
  const [framesCounted, setFramesCounted] = useState(false)

  // Video element ref
  const videoRef = useRef<HTMLVideoElement | null>(null)

  // Holds the one still frame that each look takes and Auto mode sends
  const frameCanvasRef = useRef<HTMLCanvasElement | null>(null)

  // Refs for cleanup functions (to avoid stale closures in unmount effect)
  const stopSendingRef = useRef(stopSending)
  const disconnectRef = useRef(disconnect)
  const stopCameraRef = useRef(stopCamera)

  // Keep refs in sync
  useEffect(() => {
    stopSendingRef.current = stopSending
    disconnectRef.current = disconnect
    stopCameraRef.current = stopCamera
  }, [stopSending, disconnect, stopCamera])

  // The pairing's phone token, from the QR's fragment (never sent in a URL to the server)
  const phoneTokenRef = useRef<string | null>(null)

  // Validate session on mount
  useEffect(() => {
    async function validateSession() {
      try {
        phoneTokenRef.current = phoneTokenFromHash(window.location.hash)
        const response = await fetch(`/api/remote-camera?sessionId=${sessionId}`, {
          headers: phoneTokenRef.current ? { [PHONE_TOKEN_HEADER]: phoneTokenRef.current } : {},
        })
        if (response.ok) {
          setSessionStatus('connected')
        } else if (response.status === 404 || response.status === 403) {
          // Gone, or not this phone's (no or a wrong token): scan the QR again
          setSessionStatus('expired')
          setSessionError('Session not found or expired')
        } else {
          setSessionStatus('error')
          const data = await response.json()
          setSessionError(data.error || 'Failed to validate session')
        }
      } catch (err) {
        console.error('[RemoteCameraPage] Session validation error:', err)
        setSessionStatus('error')
        setSessionError('Network error')
      }
    }

    validateSession()
  }, [sessionId])

  // Connect to session when validated
  useEffect(() => {
    if (sessionStatus === 'connected' && !isConnected && !isRefused) {
      connect(sessionId, phoneTokenRef.current)
    }
  }, [sessionStatus, isConnected, isRefused, sessionId, connect])

  // The server refused the join (no or a wrong token): scan the QR again, the camera off
  useEffect(() => {
    if (isRefused) {
      stopSendingRef.current()
      stopCameraRef.current()
      setSessionStatus('expired')
      setSessionError('Session not found or expired')
    }
  }, [isRefused])

  // Request camera when connected. Once only: after a failure (a permission denial above all) it
  // is not asked again by itself, which would loop on getUserMedia; the retry button asks again.
  // A camera that dies later (the phone slept) is restarted by usePhoneCamera on visibility.
  useEffect(() => {
    if (isConnected && !videoStream && !isCameraLoading && !cameraError) {
      startCamera()
    }
  }, [isConnected, videoStream, isCameraLoading, cameraError, startCamera])

  // Keep the screen on while streaming (taken again whenever the page is shown)
  useScreenWakeLock(isSending && videoStream !== null)

  // Emit torch state to desktop when it changes or when connected
  useEffect(() => {
    if (isConnected) {
      emitTorchState(isTorchOn, isTorchAvailable)
    }
  }, [isConnected, isTorchOn, isTorchAvailable, emitTorchState])

  // Handle video ready - start sending immediately
  const handleVideoReady = useCallback(() => {
    setIsVideoReady(true)
    // Start sending as soon as video is ready
    if (isConnected && videoRef.current && !isSending) {
      startSending(videoRef.current)
    }
  }, [isConnected, isSending, startSending])

  // Also try to start sending when connection is established (if video already ready)
  useEffect(() => {
    if (isConnected && isVideoReady && videoRef.current && !isSending) {
      startSending(videoRef.current)
    }
  }, [isConnected, isVideoReady, isSending, startSending])

  // Camera trial log (local servers only): one log per camera stream
  const trialLogRef = useRef<TrialLog | null>(null)
  const trialRecorderRef = useRef<ReturnType<typeof createPhoneTrialRecorder> | null>(null)

  /** The page's pipeline, made when first wanted; a worker that fails later is logged */
  const pipelineClient = useCallback((): PhonePipelineClient => {
    pipelineRef.current ??= createPhonePipelineClient({
      onFallback: ({ pipeline, reason }) => {
        // The page's pipeline numbers its looks from 1 again
        finderSrcRef.current.clear()
        // The worker's wakes are gone with it: the page's pipeline looks on the next frame
        nextLookRef.current.woken = true
        trialLogRef.current?.line({ ev: 'pipeline', pipeline, reason })
      },
      onWake: () => {
        nextLookRef.current.woken = true
      },
    })
    return pipelineRef.current
  }, [])

  // The worker (and its models) go with the page
  useEffect(
    () => () => {
      pipelineRef.current?.close()
      pipelineRef.current = null
    },
    []
  )

  useEffect(() => {
    if (!TRIAL_LOG_ENABLED || !videoStream) return
    const log = openTrialLog(sessionId, 'phone')
    let started = false
    let open = true
    // The log starts once the pipeline knows where it runs; no look answers before that
    pipelineClient().chosen.then(({ pipeline, reason }) => {
      if (!open) return
      started = true
      log.line({
        ev: 'start',
        camera: cameraSettings(videoStream),
        screen: { w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio },
        ua: navigator.userAgent,
        pipeline,
        pipelineReason: reason,
      })
      trialLogRef.current = log
      trialRecorderRef.current = createPhoneTrialRecorder(log)
    })
    return () => {
      open = false
      trialLogRef.current = null
      trialRecorderRef.current = null
      if (started) log.line({ ev: 'stop' })
      log.close()
    }
  }, [videoStream, sessionId, pipelineClient])

  // Whether the phone cuts at the finder's hold: the status line and the trial log
  const cutBy = useCallback((by: 'finder' | null) => {
    if (cropByRef.current === by) return
    cropByRef.current = by
    setCropBy(by)
    trialLogRef.current?.line(cropSourceLine(by))
  }, [])

  // Find the abacus and cut it out (always runs unless the laptop asked for raw frames)
  useEffect(() => {
    if (rawRequested) {
      setFramesCounted(false)
      setCalibration(null)
      cutBy(null)
      return
    }
    if (!videoStream || !videoRef.current) return

    const video = videoRef.current
    frameCanvasRef.current ??= document.createElement('canvas')
    const frame = frameCanvasRef.current
    const pipeline = pipelineClient()
    let stopped = false
    let animationId = 0

    /** Draw the video's current picture into the frame canvas and return its pixels */
    const grab = (): ImageData | null => {
      frame.width = video.videoWidth
      frame.height = video.videoHeight
      const ctx = frame.getContext('2d', { willReadFrequently: true })
      if (!ctx || frame.width === 0 || frame.height === 0) return null
      ctx.drawImage(video, 0, 0)
      return ctx.getImageData(0, 0, frame.width, frame.height)
    }

    /** What one look made: the trial log, then (while this loop runs) the grid, state and frame */
    const apply = (result: LookResult, grabMs: number) => {
      // The frame canvas still holds the picture looked at: the next is grabbed after this
      const logged = trialRecorderRef.current?.(frame, grabMs, {
        finderOn: result.finderOn,
        finderStarts: result.finderStarted,
      })
      const sources = finderSrcRef.current
      if (logged && result.finderStarted) sources.set(result.look, logged)
      for (const entry of result.log) {
        if (entry.kind === 'line') {
          trialLogRef.current?.line(entry.line)
          continue
        }
        const { look, ...run } = entry.run
        const src = sources.get(look)
        sources.delete(look)
        trialLogRef.current?.line(finderRunLine({ src: src ?? { t: Date.now() }, ...run }))
      }
      // A run starts only after the last one ended, whose line came by this look at the latest
      if (result.finderStarted) {
        for (const look of sources.keys()) if (look < result.look) sources.delete(look)
      }

      // The loop was stopped while looking, or the laptop asked for raw frames: until the effect
      // stops the loop on the next render, nothing is drawn or sent, so a held frame can't switch
      // the phone back to cropped
      if (stopped || rawRequestedRef.current) return
      setCountedColumns(result.count)
      if (result.cut) {
        setFramesCounted(result.cut.counted)
        setCalibration(buildPhoneGrid(result.cut.corners, result.cut.columns, result.cut.counted))
        if (isSending) {
          setFrameMode('cropped')
          frameModeRef.current = 'cropped'
        }
        cutBy('finder')
      } else {
        setFramesCounted(false)
        setCalibration(null)
        cutBy(null)
      }
      if (result.frame) sendEncodedFrame(result.frame)
    }

    const lookLoop = () => {
      if (stopped) return
      // The laptop asked for raw frames: until this effect stops the loop on the next render,
      // look at nothing and send nothing
      if (rawRequestedRef.current) {
        animationId = requestAnimationFrame(lookLoop)
        return
      }
      // Grab only a frame a look will use: the finder is free, or a frame, a count or the hold's
      // end is due
      const next = nextLookRef.current
      if (!next.woken && performance.now() < next.dueAt) {
        animationId = requestAnimationFrame(lookLoop)
        return
      }
      const grabStart = performance.now()
      const pixels = video.readyState >= 2 ? grab() : null
      if (!pixels) {
        animationId = requestAnimationFrame(lookLoop)
        return
      }
      const grabMs = performance.now() - grabStart
      // A wake from here on is for the next look
      next.woken = false
      const send: SendWanted = !isSending
        ? 'none'
        : frameModeRef.current === 'cropped'
          ? 'any'
          : 'cut'
      // The next frame is grabbed once this look has answered. In a worker the pixels are moved
      // there; the frame canvas keeps the picture for the trial log. A look that fails, or a
      // result that fails to apply, is logged and the loop goes on: `looking` always settles, so
      // a restarted loop that waits on it starts too
      const looking: Promise<void> = pipeline
        .look(pixels, send)
        .then((result) => {
          next.dueAt =
            result.nextInMs === null
              ? Number.POSITIVE_INFINITY
              : performance.now() + result.nextInMs
          apply(result, grabMs)
        })
        .catch((err) => {
          // Look again on the next frame: a failed look may leave no due time and no wake coming
          // (a stopped loop asks for no next frame, so a closed pipeline still ends it)
          next.woken = true
          // A look the page's own leaving cut short (the pipeline closed) is no failure
          if (!stopped) console.error('[PHONE] Look failed:', err)
        })
      lookingRef.current = looking
      looking.then(() => {
        if (lookingRef.current === looking) lookingRef.current = null
        if (!stopped) animationId = requestAnimationFrame(lookLoop)
      })
    }

    // A new loop looks at once
    nextLookRef.current.woken = true
    // A look still running from before this effect ran again: the loop starts when it answers
    if (lookingRef.current) lookingRef.current.then(lookLoop)
    else lookLoop()

    return () => {
      stopped = true
      if (animationId) cancelAnimationFrame(animationId)
    }
  }, [videoStream, rawRequested, isSending, setFrameMode, sendEncodedFrame, cutBy, pipelineClient])

  // Cleanup on unmount only (use refs to avoid stale closures)
  useEffect(() => {
    return () => {
      stopSendingRef.current()
      disconnectRef.current()
      stopCameraRef.current()
    }
  }, [])

  // Found (✅) only once the frames are counted, as the laptop reads only those; before that the
  // abacus is held but the columns are still being counted (the laptop shows "looking" too)
  const phoneState: PhonePictureState = rawRequested
    ? 'raw'
    : !calibration
      ? 'point'
      : framesCounted
        ? 'found'
        : 'looking'

  // Render based on session status
  if (sessionStatus === 'connecting') {
    return (
      <div
        className={css({
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          bg: 'gray.900',
          color: 'white',
        })}
      >
        <div className={css({ textAlign: 'center' })}>
          <div
            className={css({
              width: 10,
              height: 10,
              border: '3px solid',
              borderColor: 'gray.600',
              borderTopColor: 'blue.400',
              borderRadius: 'full',
              mx: 'auto',
              mb: 4,
            })}
            style={{ animation: 'spin 1s linear infinite' }}
          />
          <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
          <p>Connecting to session...</p>
        </div>
      </div>
    )
  }

  if (sessionStatus === 'expired' || sessionStatus === 'error') {
    return (
      <div
        className={css({
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          bg: 'gray.900',
          color: 'white',
          px: 4,
        })}
      >
        <div className={css({ textAlign: 'center', maxWidth: '400px' })}>
          <div className={css({ fontSize: '4xl', mb: 4 })}>
            {sessionStatus === 'expired' ? '⏰' : '❌'}
          </div>
          <h1 className={css({ fontSize: 'xl', fontWeight: 'bold', mb: 2 })}>
            {sessionStatus === 'expired' ? 'Session Expired' : 'Connection Error'}
          </h1>
          <p className={css({ color: 'gray.400', mb: 4 })}>
            {sessionError || 'Please scan the QR code again on your desktop.'}
          </p>
        </div>
      </div>
    )
  }

  return (
    <div
      className={css({
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        bg: 'gray.900',
        color: 'white',
      })}
      data-component="remote-camera-page"
    >
      {/* Header */}
      <header
        className={css({
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          px: 4,
          py: 3,
          borderBottom: '1px solid',
          borderColor: 'gray.800',
        })}
      >
        <h1 className={css({ fontSize: 'lg', fontWeight: 'semibold' })}>Remote Camera</h1>
        <div
          className={css({
            display: 'flex',
            alignItems: 'center',
            gap: 3,
          })}
        >
          {/* Camera controls */}
          {videoStream && (
            <div
              className={css({
                display: 'flex',
                alignItems: 'center',
                gap: 2,
              })}
            >
              {/* Flip camera button - only show if multiple cameras available */}
              {availableDevices.length > 1 && (
                <button
                  type="button"
                  onClick={flipCamera}
                  className={css({
                    p: 2,
                    bg: 'gray.700',
                    borderRadius: 'full',
                    border: 'none',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    _hover: { bg: 'gray.600' },
                  })}
                  title={`Switch to ${facingMode === 'environment' ? 'front' : 'back'} camera`}
                  data-action="flip-camera"
                >
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M11 19H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5" />
                    <path d="M13 5h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-5" />
                    <circle cx="12" cy="12" r="3" />
                    <path d="m18 22-3-3 3-3" />
                    <path d="m6 2 3 3-3 3" />
                  </svg>
                </button>
              )}

              {/* Torch button - only show if available */}
              {isTorchAvailable && (
                <button
                  type="button"
                  onClick={toggleTorch}
                  className={css({
                    p: 2,
                    bg: isTorchOn ? 'yellow.500' : 'gray.700',
                    borderRadius: 'full',
                    border: 'none',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: isTorchOn ? 'gray.900' : 'white',
                    _hover: { bg: isTorchOn ? 'yellow.400' : 'gray.600' },
                  })}
                  title={isTorchOn ? 'Turn off flash' : 'Turn on flash'}
                  data-action="toggle-torch"
                >
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill={isTorchOn ? 'currentColor' : 'none'}
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
                  </svg>
                </button>
              )}
            </div>
          )}

          {/* Status indicator */}
          <div
            className={css({
              display: 'flex',
              alignItems: 'center',
              gap: 2,
              fontSize: 'sm',
            })}
          >
            <span
              className={css({
                width: 2,
                height: 2,
                borderRadius: 'full',
                bg: isConnected ? (isSending ? 'green.500' : 'yellow.500') : 'red.500',
              })}
            />
            <span className={css({ color: 'gray.400' })}>
              {isConnected
                ? isSending
                  ? frameMode === 'raw' || !calibration
                    ? 'Streaming (Raw)'
                    : 'Streaming (Cropped)'
                  : 'Connected'
                : 'Connecting...'}
            </span>
          </div>
        </div>
      </header>

      {/* Camera Feed */}
      <div
        className={css({
          flex: 1,
          position: 'relative',
          minHeight: '300px',
        })}
      >
        <VisionCameraFeed
          videoStream={videoStream}
          isLoading={isCameraLoading}
          calibration={calibration}
          showCalibrationGrid={!!calibration}
          videoRef={(el) => {
            videoRef.current = el
          }}
          onVideoReady={handleVideoReady}
        />

        {/* Camera error overlay */}
        {cameraError && (
          <div
            className={css({
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              bg: 'rgba(0, 0, 0, 0.8)',
              p: 4,
            })}
          >
            <div
              className={css({
                textAlign: 'center',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 3,
              })}
              data-element="camera-error"
              data-camera-denied={isCameraDenied ? 'true' : undefined}
            >
              <PhonePicture state={isCameraDenied ? 'denied' : 'camera-error'} />
              <button
                type="button"
                data-action="retry-camera"
                aria-label="Try the camera again"
                onClick={() => startCamera()}
                className={css({
                  px: 5,
                  py: 3,
                  bg: 'blue.600',
                  color: 'white',
                  borderRadius: 'full',
                  fontSize: '2xl',
                  lineHeight: 1,
                  border: 'none',
                  cursor: 'pointer',
                })}
              >
                <span aria-hidden="true">🔄</span>
              </button>
              {/* For grown-ups */}
              <p className={css({ color: 'gray.400', fontSize: 'xs', maxWidth: '280px' })}>
                {isCameraDenied
                  ? 'The camera is blocked. Allow it for this site (on an iPhone: Settings › Safari › Camera), then tap 🔄.'
                  : cameraError}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Status Footer */}
      <div
        className={css({
          px: 4,
          py: 3,
          borderTop: '1px solid',
          borderColor: 'gray.800',
        })}
      >
        {/* Whether the abacus is found */}
        <div
          className={css({
            display: 'flex',
            alignItems: 'center',
            gap: 2,
            p: 3,
            bg: 'gray.800',
            borderRadius: 'lg',
          })}
        >
          <PhonePicture state={phoneState} />
          <div>
            <p className={css({ fontWeight: 'medium' })}>{PHONE_PICTURES[phoneState].label}</p>
            <p
              className={css({ fontSize: 'sm', color: 'gray.400' })}
              data-element="crop-status"
              data-crop-by={cropBy ?? 'none'}
            >
              {rawRequested
                ? 'Requested by the laptop'
                : calibration
                  ? 'Auto-cropping active'
                  : 'Point the camera at the abacus'}
            </p>
            {calibration && countedColumns !== null && (
              <p
                className={css({ fontSize: 'sm', color: 'green.300' })}
                data-element="column-count"
                data-columns={countedColumns}
              >
                {countedColumns} columns counted
              </p>
            )}
          </div>
        </div>

        {/* Connection error */}
        {connectionError && (
          <p className={css({ color: 'red.400', fontSize: 'sm', mt: 2 })}>{connectionError}</p>
        )}
      </div>
    </div>
  )
}

type PhonePictureState = 'point' | 'looking' | 'found' | 'denied' | 'camera-error' | 'raw'

/**
 * What the phone is doing, as a picture: the kids can't read. The words beside it are for
 * grown-ups.
 */
const PHONE_PICTURES: Record<PhonePictureState, { icon: string; label: string }> = {
  point: { icon: '👉🧮', label: 'Looking for the abacus' },
  looking: { icon: '🔍🧮', label: 'Counting the columns' },
  found: { icon: '✅🧮', label: 'Abacus found' },
  denied: { icon: '📷🚫', label: 'Camera blocked' },
  'camera-error': { icon: '📷⚠️', label: 'Camera problem' },
  raw: { icon: '🖼️', label: 'Sending the whole picture' },
}

function PhonePicture({ state }: { state: PhonePictureState }) {
  const picture = PHONE_PICTURES[state]
  return (
    <span
      data-element="phone-state"
      data-phone-state={state}
      role="img"
      aria-label={picture.label}
      className={css({
        fontSize: '3xl',
        lineHeight: 1,
        flexShrink: 0,
        animation: state === 'point' ? 'pulse' : undefined,
      })}
    >
      {picture.icon}
    </span>
  )
}
