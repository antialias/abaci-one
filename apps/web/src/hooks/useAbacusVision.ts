'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  cleanupArucoDetector,
  detectMarkers,
  initArucoDetector,
  isArucoAvailable,
  loadAruco,
} from '@/lib/vision/arucoDetection'
import { digitsToNumber, processVideoFrame } from '@/lib/vision/frameProcessor'
import type {
  CalibrationGrid,
  CalibrationMode,
  MarkerDetectionStatus,
  UseAbacusVisionReturn,
} from '@/types/vision'
import { useCameraCalibration } from './useCameraCalibration'
import { useColumnClassifier } from './useColumnClassifier'
import { useDeskViewCamera } from './useDeskViewCamera'
import { useFrameStability } from './useFrameStability'
import { DEFAULT_ABACUS_COLUMNS } from '@/lib/vision/frameColumns'

export interface UseAbacusVisionOptions {
  /** Number of abacus columns to detect */
  columnCount?: number
  /** Called when a stable value is detected */
  onValueDetected?: (value: number) => void
  /** Initial calibration mode (default: 'auto') */
  initialCalibrationMode?: CalibrationMode
}

/**
 * useAbacusVision - Primary coordinator hook for abacus vision detection
 *
 * Combines camera management, calibration, and frame processing into
 * a single hook that outputs stable detected values.
 *
 * Usage:
 * ```tsx
 * const vision = useAbacusVision({
 *   columnCount: 5,
 *   onValueDetected: (value) => setDockedValue(value)
 * })
 *
 * return (
 *   <VisionCameraFeed
 *     videoStream={vision.videoStream}
 *     calibration={vision.calibrationGrid}
 *   />
 * )
 * ```
 */
export function useAbacusVision(options: UseAbacusVisionOptions = {}): UseAbacusVisionReturn {
  const {
    columnCount = DEFAULT_ABACUS_COLUMNS,
    onValueDetected,
    initialCalibrationMode = 'auto',
  } = options

  // State
  const [isEnabled, setIsEnabled] = useState(false)
  const [isDetecting, setIsDetecting] = useState(false)
  const [calibrationMode, setCalibrationMode] = useState<CalibrationMode>(initialCalibrationMode)
  const [markerDetection, setMarkerDetection] = useState<MarkerDetectionStatus>({
    isAvailable: false,
    allMarkersFound: false,
    markersFound: 0,
    detectedIds: [],
  })

  // Sub-hooks
  const camera = useDeskViewCamera()
  const calibration = useCameraCalibration()
  const stability = useFrameStability()
  const classifier = useColumnClassifier()

  // Classifier state
  const [columnConfidences, setColumnConfidences] = useState<number[]>([])
  const [isClassifierReady, setIsClassifierReady] = useState(false)

  // Video element ref for frame capture
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const animationFrameRef = useRef<number | null>(null)
  const markerDetectionFrameRef = useRef<number | null>(null)

  // Track previous stable value to avoid duplicate callbacks
  const lastStableValueRef = useRef<number | null>(null)

  // Throttle detection (10fps is plenty)
  const lastInferenceTimeRef = useRef<number>(0)
  const INFERENCE_INTERVAL_MS = 100 // 10fps

  // Ref for calibration functions to avoid infinite loop in auto-calibration effect
  const calibrationRef = useRef(calibration)
  calibrationRef.current = calibration

  // Sync device ID to calibration hook when camera device changes
  useEffect(() => {
    if (camera.currentDevice?.deviceId) {
      calibration.setDeviceId(camera.currentDevice.deviceId)
    }
  }, [camera.currentDevice?.deviceId, calibration])

  // Load and initialize ArUco on mount
  useEffect(() => {
    let cancelled = false

    const initAruco = async () => {
      try {
        await loadAruco()
        if (cancelled) return

        const available = isArucoAvailable()
        setMarkerDetection((prev) => ({ ...prev, isAvailable: available }))
        if (available) {
          initArucoDetector()
        }
      } catch (err) {
        console.error('[ArUco] Failed to load:', err)
      }
    }

    initAruco()
    return () => {
      cancelled = true
    }
  }, [])

  // Cleanup ArUco detector on unmount
  useEffect(() => {
    return () => {
      cleanupArucoDetector()
    }
  }, [])

  // Auto-calibration loop using ArUco markers
  useEffect(() => {
    if (!isEnabled || !camera.videoStream || calibrationMode !== 'auto') {
      if (markerDetectionFrameRef.current) {
        cancelAnimationFrame(markerDetectionFrameRef.current)
        markerDetectionFrameRef.current = null
      }
      return
    }

    // Get video element from stream
    const videoElements = document.querySelectorAll('video')
    let video: HTMLVideoElement | null = null
    for (const el of videoElements) {
      if (el.srcObject === camera.videoStream) {
        video = el
        break
      }
    }

    if (!video) return

    let running = true

    const detectLoop = () => {
      if (!running || !video || video.readyState < 2) {
        if (running) {
          markerDetectionFrameRef.current = requestAnimationFrame(detectLoop)
        }
        return
      }

      const result = detectMarkers(video)

      setMarkerDetection({
        isAvailable: true,
        allMarkersFound: result.allMarkersFound,
        markersFound: result.markersFound,
        detectedIds: Array.from(result.markers.keys()),
      })

      // Auto-update calibration when the quad is known (all four markers, or three and the fourth placed)
      if (result.quadCorners) {
        const grid: CalibrationGrid = {
          roi: {
            x: Math.min(result.quadCorners.topLeft.x, result.quadCorners.bottomLeft.x),
            y: Math.min(result.quadCorners.topLeft.y, result.quadCorners.topRight.y),
            width:
              Math.max(result.quadCorners.topRight.x, result.quadCorners.bottomRight.x) -
              Math.min(result.quadCorners.topLeft.x, result.quadCorners.bottomLeft.x),
            height:
              Math.max(result.quadCorners.bottomLeft.y, result.quadCorners.bottomRight.y) -
              Math.min(result.quadCorners.topLeft.y, result.quadCorners.topRight.y),
          },
          corners: result.quadCorners,
          columnCount,
          columnDividers: Array.from({ length: columnCount - 1 }, (_, i) => (i + 1) / columnCount),
          rotation: 0,
        }
        calibrationRef.current.updateCalibration(grid)
        if (!calibrationRef.current.isCalibrated) {
          calibrationRef.current.finishCalibration()
        }
      }

      markerDetectionFrameRef.current = requestAnimationFrame(detectLoop)
    }

    detectLoop()

    return () => {
      running = false
      if (markerDetectionFrameRef.current) {
        cancelAnimationFrame(markerDetectionFrameRef.current)
        markerDetectionFrameRef.current = null
      }
    }
  }, [isEnabled, camera.videoStream, calibrationMode, columnCount])

  /**
   * Enable vision mode - start camera and detection
   */
  const enable = useCallback(async () => {
    setIsEnabled(true)
    await camera.requestCamera()
  }, [camera])

  /**
   * Disable vision mode - stop camera and detection
   */
  const disable = useCallback(() => {
    setIsEnabled(false)
    setIsDetecting(false)
    camera.stopCamera()
    stability.reset()

    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current)
      animationFrameRef.current = null
    }
  }, [camera, stability])

  /**
   * Start calibration mode
   */
  const startCalibration = useCallback(() => {
    calibration.startCalibration()
  }, [calibration])

  /**
   * Finish calibration
   */
  const finishCalibration = useCallback(
    (grid: CalibrationGrid) => {
      calibration.updateCalibration(grid)
      calibration.finishCalibration()
    },
    [calibration]
  )

  /**
   * Cancel calibration
   */
  const cancelCalibration = useCallback(() => {
    calibration.cancelCalibration()
  }, [calibration])

  /**
   * Select specific camera
   */
  const selectCamera = useCallback(
    (deviceId: string) => {
      camera.requestCamera(deviceId)
    },
    [camera]
  )

  /**
   * Reset calibration
   */
  const resetCalibration = useCallback(() => {
    calibration.resetCalibration()
  }, [calibration])

  // What a read needs, as of the latest render. The read loop reads it through this ref, so the
  // loop itself doesn't depend on objects (stability, classifier) that are new every render.
  const readInputs = {
    videoStream: camera.videoStream,
    isCalibrated: calibration.isCalibrated,
    calibration: calibration.calibration,
    isHandDetected: stability.isHandDetected,
    pushFrame: stability.pushFrame,
    isModelLoaded: classifier.isModelLoaded,
    classifyColumns: classifier.classifyColumns,
  }
  const readInputsRef = useRef(readInputs)
  readInputsRef.current = readInputs
  // One read at a time, across loop restarts
  const isInferringRef = useRef(false)

  /**
   * Read a video frame with the trained column reader, as practice's docked feed does.
   * `isLive` says whether the loop that asked is still running; a late result for a stopped
   * loop is dropped.
   */
  const processFrame = useCallback(async (isLive: () => boolean) => {
    const inputs = readInputsRef.current
    // Nothing is read until the trained reader is loaded
    if (!inputs.isModelLoaded || isInferringRef.current) return

    // Throttle inference for performance (10fps)
    const now = performance.now()
    if (now - lastInferenceTimeRef.current < INFERENCE_INTERVAL_MS) {
      return
    }
    lastInferenceTimeRef.current = now

    // Get video element from camera stream
    const videoElements = document.querySelectorAll('video')
    let video: HTMLVideoElement | null = null
    for (const el of videoElements) {
      if (el.srcObject === inputs.videoStream) {
        video = el
        break
      }
    }

    if (!video || video.readyState < 2) return
    if (!inputs.isCalibrated || !inputs.calibration) return

    // Check if hand is detected (motion) - pause classification during motion
    if (inputs.isHandDetected) return

    // Process video frame into column strips
    const columnImages = processVideoFrame(video, inputs.calibration)
    if (columnImages.length === 0) return

    isInferringRef.current = true
    try {
      const results = await inputs.classifyColumns(columnImages)
      if (!isLive() || !results || results.digits.length === 0) return
      const { digits, confidences } = results

      // Update column confidences
      setColumnConfidences(confidences)

      // Push to stability buffer
      readInputsRef.current.pushFrame(digitsToNumber(digits), Math.min(...confidences))
    } finally {
      isInferringRef.current = false
    }
  }, [])

  // Preload classifier when vision is enabled. Without a served model nothing is read, but the
  // camera and its calibration still work.
  useEffect(() => {
    if (
      isEnabled &&
      !classifier.isModelLoaded &&
      !classifier.isLoading &&
      !classifier.isModelUnavailable
    ) {
      classifier.preload().then((success) => {
        // Set ready regardless - vision can work without ML classifier
        // (manual calibration + frame capture still works)
        setIsClassifierReady(true)
        if (!success) {
          console.log('[useAbacusVision] ML classifier not available - using manual mode only')
        }
      })
    } else if (classifier.isModelUnavailable) {
      // Model doesn't exist - still allow vision in manual mode
      setIsClassifierReady(true)
    }
  }, [isEnabled, classifier])

  // Start/stop detection loop based on state. Each run of this effect owns one loop; its
  // cleanup stops it, and every scheduled frame checks that before reading or rescheduling.
  const shouldDetect =
    isEnabled &&
    calibration.isCalibrated &&
    !calibration.isCalibrating &&
    !!camera.videoStream &&
    isClassifierReady
  useEffect(() => {
    if (!shouldDetect) {
      setIsDetecting(false)
      return
    }
    setIsDetecting(true)

    let running = true
    const isLive = () => running
    const tick = () => {
      if (!running) return
      processFrame(isLive).finally(() => {
        if (running) animationFrameRef.current = requestAnimationFrame(tick)
      })
    }
    tick()

    return () => {
      running = false
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current)
        animationFrameRef.current = null
      }
    }
  }, [shouldDetect, camera.videoStream, processFrame])

  // Notify when stable value changes
  useEffect(() => {
    if (stability.stableValue !== null && stability.stableValue !== lastStableValueRef.current) {
      lastStableValueRef.current = stability.stableValue
      onValueDetected?.(stability.stableValue)
    }
  }, [stability.stableValue, onValueDetected])

  // Create hidden canvas for frame processing
  useEffect(() => {
    if (!canvasRef.current) {
      canvasRef.current = document.createElement('canvas')
    }
  }, [])

  // Cleanup animation frame on unmount (camera cleanup handled by disable())
  useEffect(() => {
    return () => {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current)
      }
      // Note: camera.stopCamera() is called by disable() - don't duplicate
    }
  }, [])

  return {
    // Vision state
    isEnabled,
    isCalibrated: calibration.isCalibrated,
    isDetecting,
    currentDetectedValue: stability.stableValue,
    confidence: stability.currentConfidence,
    columnConfidences,

    // Classifier state
    isClassifierLoading: classifier.isLoading,
    isClassifierReady,
    classifierError: classifier.error,

    // Camera state
    isCameraLoading: camera.isLoading,
    videoStream: camera.videoStream,
    cameraError: camera.error,
    selectedDeviceId: camera.currentDevice?.deviceId ?? null,
    availableDevices: camera.availableDevices,
    isDeskViewDetected: camera.isDeskViewDetected,
    facingMode: camera.facingMode,
    isTorchOn: camera.isTorchOn,
    isTorchAvailable: camera.isTorchAvailable,

    // Calibration state
    calibrationGrid: calibration.calibration,
    isCalibrating: calibration.isCalibrating,
    calibrationMode,
    markerDetection,

    // Stability state
    isHandDetected: stability.isHandDetected,
    consecutiveFrames: stability.consecutiveFrames,

    // Actions
    enable,
    disable,
    startCalibration,
    finishCalibration,
    cancelCalibration,
    selectCamera,
    resetCalibration,
    setCalibrationMode,
    flipCamera: camera.flipCamera,
    toggleTorch: camera.toggleTorch,
  }
}
