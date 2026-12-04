'use client'

import { useParams } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { VisionCameraFeed } from '@/components/vision/VisionCameraFeed'
import { usePhoneCamera } from '@/hooks/usePhoneCamera'
import { type SlotCut, useRemoteCameraPhone } from '@/hooks/useRemoteCameraPhone'
import { detectMarkers, initArucoDetector, loadAruco } from '@/lib/vision/arucoDetection'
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
import { virtualQuad } from '@/lib/vision/sorobanCut'
import {
  cameraSettings,
  createPhoneTrialRecorder,
  cropSourceLine,
  finderRunLine,
} from '@/lib/vision/phoneTrialLog'
import { openTrialLog, TRIAL_LOG_ENABLED, type TrialLog } from '@/lib/vision/trialLog'
import type { CalibrationGrid, QuadCorners } from '@/types/vision'
import { css } from '../../../../styled-system/css'

type ConnectionStatus = 'connecting' | 'connected' | 'error' | 'expired'

/** After the column counter's loader gave nothing, how long before asking it again (ms) */
const COUNTER_ASK_AGAIN_MS = 30_000

/**
 * Phone Camera Page
 *
 * Accessed by scanning QR code on desktop.
 * Starts streaming immediately, auto-detects ArUco markers for cropping.
 * Desktop can override with manual calibration.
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

  // Handler for when desktop requests a mode change - defined before hook call
  // This is called BEFORE the React state updates, so we can set the ref immediately
  // to prevent the race condition in the detection loop
  const desktopIsCalibratingRef = useRef(false)
  // NOTE: We use a ref to hold the state setter to avoid recreating the callback
  const setDesktopIsCalibratingRef = useRef<(v: boolean) => void>(() => {})
  const handleDesktopSetMode = useCallback((mode: 'raw' | 'cropped') => {
    if (mode === 'raw') {
      // Desktop requested raw mode - they're calibrating
      // Set the ref IMMEDIATELY so detection loop sees it right away
      desktopIsCalibratingRef.current = true
      // Also set the state for UI (this is async but that's OK for UI)
      setDesktopIsCalibratingRef.current(true)
    }
  }, [])

  // Remote camera connection - pass setTorch for desktop control
  const {
    isConnected,
    isSending,
    frameMode,
    desktopCalibration,
    desktopColumnCount,
    error: connectionError,
    connect,
    disconnect,
    startSending,
    stopSending,
    setFrameMode,
    emitTorchState,
    setDetectedCorners,
    captureAndSendRawFrame,
    captureAndSendCroppedPreviewFrame,
    sendAutoFrame,
  } = useRemoteCameraPhone({
    onTorchRequest: setTorch,
    onDesktopSetMode: handleDesktopSetMode,
  })

  // Auto-detection state
  const [calibration, setCalibration] = useState<CalibrationGrid | null>(null)
  const [markersDetected, setMarkersDetected] = useState(0)
  const [arucoReady, setArucoReady] = useState(false)
  const [isVideoReady, setIsVideoReady] = useState(false)

  // Track if we're using desktop calibration (to show in UI)
  const [usingDesktopCalibration, setUsingDesktopCalibration] = useState(false)

  // Track if desktop is actively calibrating (has requested raw mode)
  // When true, we don't auto-switch to cropped even if markers are detected
  // State is used for UI, the ref (defined above) is used in the detection loop
  // to avoid race conditions
  const [desktopIsCalibrating, setDesktopIsCalibrating] = useState(false)
  // Connect the state setter ref so the callback can update state
  setDesktopIsCalibratingRef.current = setDesktopIsCalibrating

  // The marker-free frame finder (Gitea #62): used only when the markers give no quad. It runs
  // off the detection loop, one run at a time, on a copy of the frame's pixels; its results go
  // through the hold (frameFinderHold.ts), and the held corners are what the phone cuts at.
  const finderRef = useRef<LoadedFrameFinder | null>(null)
  const finderLoadingRef = useRef(false)
  const finderBusyRef = useRef(false)
  const holdRef = useRef<HoldState>(NO_HOLD)
  // What the phone cuts at, for the status line and the trial log (written when it changes)
  const [cropBy, setCropBy] = useState<'markers' | 'finder' | null>(null)
  const cropByRef = useRef<'markers' | 'finder' | null>(null)

  // The column counter (Gitea #68): counts the abacus's columns at the quad in use (markers or
  // the finder's hold). Like the finder it runs off the detection loop, one run at a time, on
  // the frame's pixels; its results go through the count hold (columnCountHold.ts). A held count
  // is what the phone draws its grid at and straightens the frame at (the slot canvas), and
  // travels with the frame. Without one the frame goes as before and the laptop's setting stands.
  // A held soroban count (Gitea #70) is cut on the virtual quad through its rods (sorobanCut.ts),
  // which the phone draws and sends as the corners, so the laptop cuts it as a Studio abacus.
  const counterRef = useRef<LoadedColumnCounter | null>(null)
  const counterLoadingRef = useRef(false)
  // When the loader last gave nothing (none served, or the store unreachable): it is asked again
  // only after COUNTER_ASK_AGAIN_MS, not on every frame
  const counterGaveNothingAtRef = useRef<number | null>(null)
  const counterBusyRef = useRef(false)
  const countHoldRef = useRef<CountHold>(NO_COUNT)
  // Bumped when the count is dropped, so a run started before that is ignored
  const countEpochRef = useRef(0)
  const [countedColumns, setCountedColumns] = useState<number | null>(null)

  // Track previous frame mode to detect changes (not just initial state)
  const prevFrameModeRef = useRef<typeof frameMode | null>(null)

  // Video element ref
  const videoRef = useRef<HTMLVideoElement | null>(null)

  // Holds the one still frame that each detection looks at and Auto mode sends
  const detectionCanvasRef = useRef<HTMLCanvasElement | null>(null)

  // Rate limiter for training data capture (separate from regular frame sending)
  // We capture raw frames with corners for boundary detector training at 200ms intervals
  const lastTrainingCaptureRef = useRef<number>(0)
  const TRAINING_CAPTURE_INTERVAL_MS = 200

  // Rate limiter for cropped preview capture during calibration
  // Capture cropped previews at 100ms intervals (10fps) to show in desktop preview
  const lastPreviewCaptureRef = useRef<number>(0)
  const PREVIEW_CAPTURE_INTERVAL_MS = 100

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

  // Keep desktopIsCalibratingRef in sync with state
  useEffect(() => {
    desktopIsCalibratingRef.current = desktopIsCalibrating
  }, [desktopIsCalibrating])

  // Validate session on mount
  useEffect(() => {
    async function validateSession() {
      console.log('[RemoteCameraPage] Validating session:', sessionId)
      try {
        const response = await fetch(`/api/remote-camera?sessionId=${sessionId}`)
        console.log('[RemoteCameraPage] Session validation response:', response.status)
        if (response.ok) {
          const data = await response.json()
          console.log('[RemoteCameraPage] Session valid:', data)
          setSessionStatus('connected')
        } else if (response.status === 404) {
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

  // Load ArUco library
  useEffect(() => {
    loadAruco()
      .then(() => {
        initArucoDetector()
        setArucoReady(true)
      })
      .catch((err) => {
        console.error('Failed to load ArUco:', err)
      })
  }, [])

  // Connect to session when validated
  useEffect(() => {
    if (sessionStatus === 'connected' && !isConnected) {
      connect(sessionId)
    }
  }, [sessionStatus, isConnected, sessionId, connect])

  // Request camera when connected
  useEffect(() => {
    if (isConnected && !videoStream && !isCameraLoading) {
      startCamera()
    }
  }, [isConnected, videoStream, isCameraLoading, startCamera])

  // Emit torch state to desktop when it changes or when connected
  useEffect(() => {
    if (isConnected) {
      emitTorchState(isTorchOn, isTorchAvailable)
    }
  }, [isConnected, isTorchOn, isTorchAvailable, emitTorchState])

  // Handle video ready - start sending immediately
  const handleVideoReady = useCallback(
    (width: number, height: number) => {
      setIsVideoReady(true)
      // Start sending as soon as video is ready
      if (isConnected && videoRef.current && !isSending) {
        startSending(videoRef.current)
      }
    },
    [isConnected, isSending, startSending]
  )

  // Also try to start sending when connection is established (if video already ready)
  useEffect(() => {
    if (isConnected && isVideoReady && videoRef.current && !isSending) {
      startSending(videoRef.current)
    }
  }, [isConnected, isVideoReady, isSending, startSending])

  // Sync desktop calibration to local state
  useEffect(() => {
    if (desktopCalibration) {
      setCalibration(buildPhoneGrid(desktopCalibration, desktopColumnCount))
      // Only mark as "using desktop calibration" when calibration is COMPLETE.
      // Preview calibrations keep the phone in raw mode - we're still calibrating.
      // This allows the detection loop to keep running and send cropped previews.
      if (frameMode === 'cropped') {
        setUsingDesktopCalibration(true)
        setDesktopIsCalibrating(false)
        desktopIsCalibratingRef.current = false
      }
      // The sending loop's copy is set and cleared by the hook's socket
      // handlers. Setting it here too could undo a clear that came in between.
    } else if (usingDesktopCalibration) {
      // Desktop cleared calibration - go back to auto-detection
      setUsingDesktopCalibration(false)
      setCalibration(null)
    }
  }, [desktopCalibration, desktopColumnCount, frameMode, usingDesktopCalibration])

  // Camera trial log (local servers only): one log per camera stream
  const trialLogRef = useRef<TrialLog | null>(null)
  const trialRecorderRef = useRef<ReturnType<typeof createPhoneTrialRecorder> | null>(null)
  const desktopColumnCountRef = useRef(desktopColumnCount)
  desktopColumnCountRef.current = desktopColumnCount
  useEffect(() => {
    if (!TRIAL_LOG_ENABLED || !videoStream) return
    const log = openTrialLog(sessionId, 'phone')
    log.line({
      ev: 'start',
      camera: cameraSettings(videoStream),
      columns: desktopColumnCountRef.current,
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
  useEffect(() => {
    trialLogRef.current?.line({ ev: 'columns', columns: desktopColumnCount })
  }, [desktopColumnCount])

  // Auto-detect markers (always runs unless using desktop calibration)
  useEffect(() => {
    // Don't run auto-detection if using desktop calibration
    if (usingDesktopCalibration) return
    if (!videoStream || !arucoReady || !videoRef.current) return

    const video = videoRef.current
    detectionCanvasRef.current ??= document.createElement('canvas')
    const frame = detectionCanvasRef.current
    let animationId: number

    const cutBy = (by: 'markers' | 'finder' | null) => {
      if (cropByRef.current === by) return
      cropByRef.current = by
      setCropBy(by)
      trialLogRef.current?.line(cropSourceLine(by))
    }

    const showCount = () => setCountedColumns(countHoldRef.current.count?.count ?? null)
    const dropCount = () => {
      if (countHoldRef.current === NO_COUNT) return
      countHoldRef.current = NO_COUNT
      countEpochRef.current++
      showCount()
    }

    /**
     * Count the columns at this quad in this frame when a run is due (none while the laptop is
     * calibrating), and say what to cut at: the held count's slot canvas and the corners to
     * straighten it from (a soroban's virtual quad, else the quad itself), or nothing (the cut
     * as before, at the laptop's setting).
     */
    const countAt = (
      quad: QuadCorners,
      pixels: ImageData | undefined
    ): { slots: SlotCut; corners: QuadCorners } | undefined => {
      // Not while the laptop calibrates, nor while its manual calibration is in force: those
      // frames are cut by the calibration, not by the count
      if (desktopIsCalibratingRef.current || desktopCalibration || !pixels) return undefined
      // Loaded the first time it is wanted (its loader remembers a missing or failed counter)
      const gaveNothingAt = counterGaveNothingAtRef.current
      if (
        !counterRef.current &&
        !counterLoadingRef.current &&
        (gaveNothingAt === null || performance.now() - gaveNothingAt >= COUNTER_ASK_AGAIN_MS)
      ) {
        counterLoadingRef.current = true
        loadColumnCounter()
          .then((counter) => {
            counterRef.current = counter
            counterGaveNothingAtRef.current = counter ? null : performance.now()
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

    const detectLoop = () => {
      if (video.readyState >= 2) {
        const detectStart = performance.now()
        const result = detectMarkers(video, frame)
        // The finder is wanted only when the markers give no quad and the laptop isn't
        // calibrating (nothing uses it then), so a phone reading a print with markers neither
        // downloads nor runs it. A local trial (trial log on) runs it on every frame, so its log
        // holds marker-labelled frames to score the finder against.
        const finderWanted =
          TRIAL_LOG_ENABLED || (!result.quadCorners && !desktopIsCalibratingRef.current)
        // Loaded the first time it is wanted (its loader remembers a missing or failed finder)
        if (finderWanted && !finderRef.current && !finderLoadingRef.current) {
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
        const finderStarts = finder !== null && !finderBusyRef.current && finderWanted
        const logged = trialRecorderRef.current?.(result, frame, performance.now() - detectStart, {
          finderOn: finder !== null,
          finderStarts,
        })
        setMarkersDetected(result.markersFound)

        // A finder run on this frame: its pixels are copied now, the run finishes later
        if (finderStarts && frame.width > 0 && frame.height > 0) {
          const pixels = frame
            .getContext('2d', { willReadFrequently: true })
            ?.getImageData(0, 0, frame.width, frame.height)
          if (pixels) {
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
        }

        // The quad is known: all four markers, or three and the fourth placed from them
        if (result.quadCorners) {
          // Auto-calibration successful!
          // NOTE: detectMarkers() returns corners swapped for Desk View camera (180° rotated).
          // Phone camera is NOT Desk View, so we need to swap corners back to get correct orientation.
          // detectMarkers maps: marker 2 (physical BR) → topLeft, marker 0 (physical TL) → bottomRight
          // For phone camera we need: marker 0 (physical TL) → topLeft, marker 2 (physical BR) → bottomRight
          const phoneCorners = {
            topLeft: result.quadCorners.bottomRight, // marker 0 (physical TL)
            topRight: result.quadCorners.bottomLeft, // marker 1 (physical TR)
            bottomRight: result.quadCorners.topLeft, // marker 2 (physical BR)
            bottomLeft: result.quadCorners.topRight, // marker 3 (physical BL)
          }
          console.log('[PHONE] Markers detected! phoneCorners:', JSON.stringify(phoneCorners))
          console.log('[PHONE] desktopIsCalibratingRef.current:', desktopIsCalibratingRef.current)
          console.log('[PHONE] isSending:', isSending, 'frameMode:', frameMode)
          const cut = countAt(phoneCorners, result.pixels)
          setCalibration(
            buildPhoneGrid(
              cut?.corners ?? phoneCorners,
              cut?.slots.columns ?? desktopColumnCount,
              cut !== undefined
            )
          )

          // Raw frames carry corners only when all four markers were seen: the laptop saves raw
          // frames with corners as boundary-training labels, and a corner placed from the other
          // three is a few pixels out. The crop and the outline here use the placed one.
          const seen = result.allMarkersFound

          // When desktop is calibrating (raw mode), capture and send frame atomically
          // This ensures the corners and frame are from the exact same video frame
          if (desktopIsCalibratingRef.current && isSending) {
            console.log('[PHONE] Desktop calibrating - capturing atomic frame+corners')
            if (seen) captureAndSendRawFrame(video, phoneCorners)

            // Also send cropped preview frame if desktop has sent calibration corners
            // Rate-limited to 100ms intervals (10fps) to avoid overwhelming socket
            if (desktopCalibration) {
              const now = performance.now()
              if (now - lastPreviewCaptureRef.current >= PREVIEW_CAPTURE_INTERVAL_MS) {
                lastPreviewCaptureRef.current = now
                console.log('[PHONE] Desktop calibrating - also capturing cropped preview')
                captureAndSendCroppedPreviewFrame(video, desktopCalibration)
              }
            }
          } else {
            // Normal mode: just store corners for the regular capture loop
            console.log('[PHONE] Calling setDetectedCorners with phoneCorners')
            setDetectedCorners(seen ? phoneCorners : null)

            // TRAINING DATA CAPTURE: Also send raw frames for boundary detector training
            // Rate-limited to 200ms intervals (5fps) - not every detection frame
            if (isSending && seen) {
              const now = performance.now()
              if (now - lastTrainingCaptureRef.current >= TRAINING_CAPTURE_INTERVAL_MS) {
                lastTrainingCaptureRef.current = now
                captureAndSendRawFrame(video, phoneCorners)
              }
            }
          }

          // Switch to cropped mode and send this frame, cut at its own corners
          // BUT: don't switch to cropped if desktop is actively calibrating (they need raw frames)
          // CRITICAL: Use the ref, not state, to avoid race conditions. The ref is updated
          // immediately when desktop requests raw mode, while state updates asynchronously.
          if (isSending && !desktopIsCalibratingRef.current) {
            setFrameMode('cropped')
            sendAutoFrame(frame, cut?.corners ?? phoneCorners, 'markers', cut?.slots)
          }
          cutBy('markers')
        } else {
          // No markers found - clear detected corners so desktop knows
          setDetectedCorners(null)

          // Even without markers, send cropped preview if desktop is calibrating
          // Rate-limited to 100ms intervals (10fps)
          if (desktopIsCalibratingRef.current && isSending && desktopCalibration) {
            const now = performance.now()
            if (now - lastPreviewCaptureRef.current >= PREVIEW_CAPTURE_INTERVAL_MS) {
              lastPreviewCaptureRef.current = now
              console.log(
                '[PHONE] No markers but desktop has calibration - sending cropped preview'
              )
              captureAndSendCroppedPreviewFrame(video, desktopCalibration)
            }
          }

          // Auto mode: marker corners found in an earlier frame say nothing about
          // this one (the phone or abacus may have moved), so stop cutting and
          // drawing at them until at least three markers are visible again. The
          // frame finder's hold is used instead while it lasts: it follows the
          // abacus and lets go after a while without it (frameFinderHold.ts).
          // Its corners are never training labels: no raw frame carries them.
          // A laptop calibration doesn't depend on markers and stays.
          if (!desktopIsCalibratingRef.current) {
            const expired = expireHold(holdRef.current, performance.now())
            if (expired.dropped) {
              holdRef.current = expired.state
              trialLogRef.current?.line({ ev: 'finder-drop' })
            }
            const held = holdRef.current.held
            if (held) {
              const cut = countAt(held, result.pixels)
              setCalibration(
                buildPhoneGrid(
                  cut?.corners ?? held,
                  cut?.slots.columns ?? desktopColumnCount,
                  cut !== undefined
                )
              )
              if (isSending) {
                setFrameMode('cropped')
                sendAutoFrame(frame, cut?.corners ?? held, 'finder', cut?.slots)
              }
              cutBy('finder')
            } else {
              dropCount()
              if (!desktopCalibration) setCalibration(null)
              if (isSending) sendAutoFrame(frame, null)
              cutBy(null)
            }
          }
        }
      }

      animationId = requestAnimationFrame(detectLoop)
    }

    detectLoop()

    return () => {
      if (animationId) cancelAnimationFrame(animationId)
    }
  }, [
    videoStream,
    arucoReady,
    isSending,
    setFrameMode,
    usingDesktopCalibration,
    setDetectedCorners,
    captureAndSendRawFrame,
    captureAndSendCroppedPreviewFrame,
    sendAutoFrame,
    desktopCalibration,
    desktopColumnCount,
    // NOTE: desktopIsCalibrating state was removed from deps - we use the ref instead
    // to avoid race conditions. The ref (desktopIsCalibratingRef) is accessed directly
    // in the loop and is updated immediately when desktop requests raw mode.
  ])

  // When frameMode CHANGES to 'raw' from 'cropped', mark desktop as calibrating
  // This prevents auto-switching back to cropped when markers are detected
  // We check prevFrameModeRef to avoid triggering on initial render
  useEffect(() => {
    const prevMode = prevFrameModeRef.current
    prevFrameModeRef.current = frameMode

    // Only trigger when changing from cropped to raw (not on initial load)
    if (frameMode === 'raw' && prevMode === 'cropped') {
      // Desktop requested raw mode - they're calibrating
      setDesktopIsCalibrating(true)
      desktopIsCalibratingRef.current = true
      if (usingDesktopCalibration) {
        setUsingDesktopCalibration(false)
        setCalibration(null)
      }
    }
  }, [frameMode, usingDesktopCalibration])

  // Cleanup on unmount only (use refs to avoid stale closures)
  useEffect(() => {
    return () => {
      stopSendingRef.current()
      disconnectRef.current()
      stopCameraRef.current()
    }
  }, [])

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
            <div className={css({ textAlign: 'center' })}>
              <p className={css({ color: 'red.400', mb: 4 })}>{cameraError}</p>
              <button
                type="button"
                onClick={() => startCamera()}
                className={css({
                  px: 4,
                  py: 2,
                  bg: 'blue.600',
                  color: 'white',
                  borderRadius: 'lg',
                  fontWeight: 'medium',
                  border: 'none',
                  cursor: 'pointer',
                })}
              >
                Retry Camera
              </button>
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
        {/* Marker detection status */}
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
          <span className={css({ fontSize: 'lg' })}>
            {usingDesktopCalibration ? '🎯' : markersDetected === 4 ? '✅' : '🔍'}
          </span>
          <div>
            <p className={css({ fontWeight: 'medium' })}>
              {usingDesktopCalibration
                ? 'Using Desktop Calibration'
                : `${markersDetected}/4 Markers Detected`}
            </p>
            <p
              className={css({ fontSize: 'sm', color: 'gray.400' })}
              data-element="crop-status"
              data-crop-by={cropBy ?? 'none'}
            >
              {usingDesktopCalibration
                ? 'Cropping set by desktop'
                : calibration
                  ? cropBy === 'finder'
                    ? 'Auto-cropping at the frame found without markers'
                    : 'Auto-cropping active'
                  : 'Point camera at abacus markers'}
            </p>
            {!usingDesktopCalibration && calibration && countedColumns !== null && (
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
