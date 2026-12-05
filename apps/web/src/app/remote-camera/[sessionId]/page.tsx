'use client'

import { useParams } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { VisionCameraFeed } from '@/components/vision/VisionCameraFeed'
import { usePhoneCamera } from '@/hooks/usePhoneCamera'
import { type SlotCut, useRemoteCameraPhone } from '@/hooks/useRemoteCameraPhone'
import { useScreenWakeLock } from '@/hooks/useScreenWakeLock'
import { PHONE_TOKEN_HEADER, phoneTokenFromHash } from '@/lib/remote-camera/phone-token'
import {
  type CountHold,
  type Counted,
  NO_COUNT,
  startCount,
  stepCount,
  wantCount,
} from '@/lib/vision/columnCountHold'
import {
  type LoadedColumnCounter,
  loadColumnCounter,
  runColumnCounter,
} from '@/lib/vision/columnCounterNets'
import { rgbaPixels } from '@/lib/vision/cvPort'
import { expireHold, type HoldState, NO_HOLD, stepHold } from '@/lib/vision/frameFinderHold'
import {
  type LoadedFrameFinder,
  loadFrameFinder,
  runFrameFinder,
} from '@/lib/vision/frameFinderNets'
import { buildPhoneGrid } from '@/lib/vision/phoneGrid'
import {
  cameraSettings,
  createPhoneTrialRecorder,
  cropSourceLine,
  finderRunLine,
} from '@/lib/vision/phoneTrialLog'
import { virtualQuad } from '@/lib/vision/sorobanCut'
import { openTrialLog, TRIAL_LOG_ENABLED, type TrialLog } from '@/lib/vision/trialLog'
import type { CalibrationGrid, QuadCorners } from '@/types/vision'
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
    sendAutoFrame,
  } = useRemoteCameraPhone({
    onTorchRequest: setTorch,
    onDesktopSetMode: handleDesktopSetMode,
  })

  // The grid drawn over the video, at the corners the phone cuts at
  const [calibration, setCalibration] = useState<CalibrationGrid | null>(null)
  const [isVideoReady, setIsVideoReady] = useState(false)

  // The frame finder (Gitea #62). It runs off the look loop, one run at a time, on the frame's
  // pixels; its results go through the hold (frameFinderHold.ts), and the held corners are what
  // the phone cuts at.
  const finderRef = useRef<LoadedFrameFinder | null>(null)
  const finderLoadingRef = useRef(false)
  const finderBusyRef = useRef(false)
  const holdRef = useRef<HoldState>(NO_HOLD)
  // Whether the phone cuts at the finder's hold, for the status line and the trial log
  // (written when it changes)
  const [cropBy, setCropBy] = useState<'finder' | null>(null)
  const cropByRef = useRef<'finder' | null>(null)

  // The column counter (Gitea #68): counts the abacus's columns at the held quad. Like the
  // finder it runs off the look loop, one run at a time, on the frame's pixels; its results go
  // through the count hold (columnCountHold.ts). A held count is what the phone draws its grid
  // at and straightens the frame at (the slot canvas), and travels with the frame. Without one
  // the frame goes as the plain 300 × 400 cut and the laptop's setting stands.
  // A held soroban count (Gitea #70) is cut on the virtual quad through its rods (sorobanCut.ts),
  // which the phone draws and sends as the corners, so the laptop cuts it as a Studio abacus.
  const counterRef = useRef<LoadedColumnCounter | null>(null)
  const counterLoadingRef = useRef(false)
  const counterBusyRef = useRef(false)
  const countHoldRef = useRef<CountHold>(NO_COUNT)
  // Bumped when the count is dropped, so a run started before that is ignored
  const countEpochRef = useRef(0)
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
  useEffect(() => {
    if (!TRIAL_LOG_ENABLED || !videoStream) return
    const log = openTrialLog(sessionId, 'phone')
    log.line({
      ev: 'start',
      camera: cameraSettings(videoStream),
      screen: { w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio },
      ua: navigator.userAgent,
    })
    trialLogRef.current = log
    trialRecorderRef.current = createPhoneTrialRecorder(log)
    return () => {
      trialLogRef.current = null
      trialRecorderRef.current = null
      log.line({ ev: 'stop' })
      log.close()
    }
  }, [videoStream, sessionId])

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
    let animationId: number

    const showCount = () => setCountedColumns(countHoldRef.current.count?.count ?? null)
    const dropCount = () => {
      if (countHoldRef.current === NO_COUNT) return
      countHoldRef.current = NO_COUNT
      countEpochRef.current++
      showCount()
    }

    /** Draw the video's current picture into the frame canvas and return its pixels */
    const grab = (): ImageData | null => {
      frame.width = video.videoWidth
      frame.height = video.videoHeight
      const ctx = frame.getContext('2d', { willReadFrequently: true })
      if (!ctx || frame.width === 0 || frame.height === 0) return null
      ctx.drawImage(video, 0, 0)
      return ctx.getImageData(0, 0, frame.width, frame.height)
    }

    /**
     * Count the columns at this quad in this frame when a run is due, and say what to cut at:
     * the held count's slot canvas and the corners to straighten it from (a soroban's virtual
     * quad, else the quad itself), or nothing (the plain cut, at the laptop's setting).
     */
    const countAt = (
      quad: QuadCorners,
      pixels: ImageData
    ): { slots: SlotCut; corners: QuadCorners } | undefined => {
      // Loaded the first time it is wanted; its loader remembers a missing or failed counter for a
      // while and loads again when asked after that (retryingLoader.ts)
      if (!counterRef.current && !counterLoadingRef.current) {
        counterLoadingRef.current = true
        loadColumnCounter()
          .then((counter) => {
            counterRef.current = counter
          })
          .finally(() => {
            counterLoadingRef.current = false
          })
      }
      const counter = counterRef.current
      const now = performance.now()
      if (counter && !counterBusyRef.current && wantCount(countHoldRef.current, quad, now)) {
        counterBusyRef.current = true
        countHoldRef.current = startCount(countHoldRef.current, now)
        const epoch = countEpochRef.current
        runColumnCounter(counter, rgbaPixels(pixels), quad)
          .then((reading) => {
            if (epoch !== countEpochRef.current) return
            // A soroban is counted only when the served reader says how to cut one
            const counted: Counted | null =
              reading.count !== null &&
              reading.kind !== null &&
              (reading.kind === 'studio' || (counter.depth !== null && reading.row !== null))
                ? { kind: reading.kind, count: reading.count, row: reading.row }
                : null
            countHoldRef.current = stepCount(countHoldRef.current, counted, quad)
            showCount()
            trialLogRef.current?.line({
              ev: 'count',
              model: counter.id,
              ms: Math.round(performance.now() - now),
              count: reading.count,
              kind: reading.kind,
              top: reading.top,
              topKind: reading.topKind,
              p: Number(reading.p.toFixed(4)),
              peaks: reading.peaks,
              held: countHoldRef.current.count?.count ?? null,
              heldKind: countHoldRef.current.count?.kind ?? null,
            })
          })
          .catch((err) => console.error('[PHONE] Column counter run failed:', err))
          .finally(() => {
            counterBusyRef.current = false
          })
      }
      const held = countHoldRef.current.count
      if (held === null) return undefined
      const slots: SlotCut = { pixels, columns: held.count, columnsBy: 'counted' }
      if (held.kind === 'studio') return { slots, corners: quad }
      const depth = counterRef.current?.depth
      if (!depth || !held.row) return undefined
      return { slots, corners: virtualQuad(quad, held.row, held.count, depth) }
    }

    const lookLoop = () => {
      // The laptop asked for raw frames: until this effect stops the loop on the next render,
      // look at nothing and send nothing, so a held frame can't switch the phone back to cropped
      if (rawRequestedRef.current) {
        animationId = requestAnimationFrame(lookLoop)
        return
      }
      const grabStart = performance.now()
      const pixels = video.readyState >= 2 ? grab() : null
      if (pixels) {
        // Loaded the first time it is wanted; its loader remembers a missing or failed finder for
        // a while and loads again when asked after that (retryingLoader.ts)
        if (!finderRef.current && !finderLoadingRef.current) {
          finderLoadingRef.current = true
          loadFrameFinder()
            .then((finder) => {
              finderRef.current = finder
            })
            .finally(() => {
              finderLoadingRef.current = false
            })
        }
        const finder = finderRef.current
        const finderStarts = finder !== null && !finderBusyRef.current
        const logged = trialRecorderRef.current?.(frame, performance.now() - grabStart, {
          finderOn: finder !== null,
          finderStarts,
        })

        // A finder run on this frame: the run finishes later, on these pixels
        if (finderStarts) {
          finderBusyRef.current = true
          const takenAt = performance.now()
          runFrameFinder(pixels)
            .then((run) => {
              if (!run) return
              // Stamped when the result arrives, the clock the hold expires on, so a slow
              // phone's back-to-back runs keep a hold alive
              const step = stepHold(
                holdRef.current,
                { corners: run.found.corners, here: run.found.here, t: performance.now() },
                run.finder.threshold
              )
              holdRef.current = step.state
              trialLogRef.current?.line(
                finderRunLine({
                  src: logged ?? { t: Date.now() },
                  model: run.finder.id,
                  ms: performance.now() - takenAt,
                  w: pixels.width,
                  h: pixels.height,
                  found: run.found,
                  step,
                })
              )
            })
            .catch((err) => console.error('[PHONE] Frame finder run failed:', err))
            .finally(() => {
              finderBusyRef.current = false
            })
        }

        // Cut at the finder's hold while it lasts: it follows the abacus and lets go after a
        // while without it (frameFinderHold.ts). Without a hold the whole desk goes.
        const expired = expireHold(holdRef.current, performance.now())
        if (expired.dropped) {
          holdRef.current = expired.state
          trialLogRef.current?.line({ ev: 'finder-drop' })
        }
        const held = holdRef.current.held
        if (held) {
          const cut = countAt(held, pixels)
          setFramesCounted(cut !== undefined)
          setCalibration(
            buildPhoneGrid(cut?.corners ?? held, cut?.slots.columns ?? null, cut !== undefined)
          )
          if (isSending) {
            setFrameMode('cropped')
            sendAutoFrame(frame, cut?.corners ?? held, 'finder', cut?.slots)
          }
          cutBy('finder')
        } else {
          dropCount()
          setFramesCounted(false)
          setCalibration(null)
          if (isSending) sendAutoFrame(frame, null)
          cutBy(null)
        }
      }

      animationId = requestAnimationFrame(lookLoop)
    }

    lookLoop()

    return () => {
      if (animationId) cancelAnimationFrame(animationId)
    }
  }, [videoStream, rawRequested, isSending, setFrameMode, sendAutoFrame, cutBy])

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
