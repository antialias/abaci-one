'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

export interface UsePhoneCameraOptions {
  /** Initial facing mode (default: "environment" for back camera) */
  initialFacingMode?: 'user' | 'environment'
  /** Whether to attempt enabling torch when available */
  enableTorch?: boolean
}

export interface UsePhoneCameraReturn {
  /** The video stream */
  stream: MediaStream | null
  /** Whether the camera is loading */
  isLoading: boolean
  /** Error message if camera failed */
  error: string | null
  /**
   * Camera permission was refused. Nothing asks again by itself after that (no
   * getUserMedia loop): only start() (the retry button) does.
   */
  isPermissionDenied: boolean
  /** Current facing mode */
  facingMode: 'user' | 'environment'
  /** Whether torch is currently on */
  isTorchOn: boolean
  /** Whether torch is available on this device */
  isTorchAvailable: boolean
  /** Available camera devices */
  availableDevices: MediaDeviceInfo[]
  /** Start the camera */
  start: () => Promise<void>
  /** Stop the camera */
  stop: () => void
  /** Flip between front and back camera */
  flipCamera: () => Promise<void>
  /** Toggle torch on/off */
  toggleTorch: () => Promise<void>
  /** Set torch state explicitly */
  setTorch: (on: boolean) => Promise<void>
}

/**
 * True when there is no stream or its video track has ended (the phone slept, the OS took it).
 * With `mutedIsDead`, a muted track counts too: iOS may mute the camera's track while the page is
 * hidden rather than end it, and a track still muted once the page is shown again gives no
 * pictures. (Asked only when the page is shown, never on a timer.)
 */
export function isStreamDead(stream: MediaStream | null, mutedIsDead = false): boolean {
  if (!stream) return true
  const tracks = stream.getVideoTracks()
  return (
    tracks.length === 0 ||
    tracks.every((track) => track.readyState === 'ended' || (mutedIsDead && track.muted))
  )
}

/**
 * Hook for managing phone camera with flip and torch support
 *
 * Designed for mobile devices, defaults to back-facing camera.
 */
export function usePhoneCamera(options: UsePhoneCameraOptions = {}): UsePhoneCameraReturn {
  const { initialFacingMode = 'environment', enableTorch = false } = options

  const [stream, setStream] = useState<MediaStream | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>(initialFacingMode)
  const [isTorchOn, setIsTorchOn] = useState(false)
  const [isTorchAvailable, setIsTorchAvailable] = useState(false)
  const [availableDevices, setAvailableDevices] = useState<MediaDeviceInfo[]>([])
  const [isPermissionDenied, setIsPermissionDenied] = useState(false)

  // For the restart on visibility and track end, which run outside React's render
  const streamRef = useRef<MediaStream | null>(null)
  const loadingRef = useRef(false)
  const deniedRef = useRef(false)
  const facingModeRef = useRef(facingMode)
  /** The camera was started (and not stopped): a dead track is then brought back */
  const wantedRef = useRef(false)
  useEffect(() => {
    streamRef.current = stream
  }, [stream])
  useEffect(() => {
    facingModeRef.current = facingMode
  }, [facingMode])

  // Track if component is mounted
  const isMountedRef = useRef(true)

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
    }
  }, [])

  /**
   * Stop all tracks in the current stream
   */
  const stopStream = useCallback(() => {
    if (stream) {
      stream.getTracks().forEach((track) => track.stop())
      setStream(null)
      setIsTorchOn(false)
    }
  }, [stream])

  /**
   * Check if torch is available on the current track
   */
  const checkTorchAvailability = useCallback((track: MediaStreamTrack): boolean => {
    try {
      const capabilities = track.getCapabilities() as MediaTrackCapabilities & {
        torch?: boolean
      }
      return capabilities.torch === true
    } catch {
      return false
    }
  }, [])

  /**
   * Apply torch setting to track
   */
  const applyTorch = useCallback(async (track: MediaStreamTrack, on: boolean): Promise<boolean> => {
    try {
      await track.applyConstraints({
        advanced: [{ torch: on } as MediaTrackConstraintSet],
      })
      return true
    } catch (err) {
      console.warn('[usePhoneCamera] Failed to apply torch:', err)
      return false
    }
  }, [])

  /**
   * Start camera with specified facing mode
   */
  const startCamera = useCallback(
    async (targetFacingMode: 'user' | 'environment') => {
      wantedRef.current = true
      loadingRef.current = true
      setIsLoading(true)
      setError(null)

      try {
        // Stop any existing stream (the ref: a restart may come from an event between renders)
        const previous = streamRef.current ?? stream
        if (previous) {
          previous.getTracks().forEach((track) => track.stop())
        }

        // Request camera with specified facing mode
        // Prefer widest angle lens (zoom: 1 = no zoom = widest)
        const constraints: MediaStreamConstraints = {
          video: {
            facingMode: { ideal: targetFacingMode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
            // @ts-expect-error - zoom is valid but not in TS types
            zoom: { ideal: 1 },
          },
          audio: false,
        }

        const newStream = await navigator.mediaDevices.getUserMedia(constraints)

        if (!isMountedRef.current) {
          newStream.getTracks().forEach((track) => track.stop())
          return
        }

        // Check torch availability
        const videoTrack = newStream.getVideoTracks()[0]
        const torchAvailable = videoTrack ? checkTorchAvailability(videoTrack) : false
        setIsTorchAvailable(torchAvailable)

        // Apply initial torch setting if requested and available
        if (enableTorch && torchAvailable && videoTrack) {
          const success = await applyTorch(videoTrack, true)
          setIsTorchOn(success)
        } else {
          setIsTorchOn(false)
        }

        // Enumerate devices for UI
        const devices = await navigator.mediaDevices.enumerateDevices()
        const videoDevices = devices.filter((device) => device.kind === 'videoinput')
        setAvailableDevices(videoDevices)

        streamRef.current = newStream
        deniedRef.current = false
        setIsPermissionDenied(false)
        setStream(newStream)
        setFacingMode(targetFacingMode)
        setError(null)
      } catch (err) {
        console.error('[usePhoneCamera] Failed to start camera:', err)

        if (!isMountedRef.current) return

        if (err instanceof Error) {
          if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
            deniedRef.current = true
            setIsPermissionDenied(true)
            setError('Camera permission denied. Please allow camera access.')
          } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
            setError('No camera found on this device.')
          } else if (err.name === 'NotReadableError' || err.name === 'TrackStartError') {
            setError('Camera is in use by another application.')
          } else if (err.name === 'OverconstrainedError') {
            // If the facing mode constraint failed, try without it
            try {
              const fallbackStream = await navigator.mediaDevices.getUserMedia({
                video: true,
                audio: false,
              })

              if (!isMountedRef.current) {
                fallbackStream.getTracks().forEach((track) => track.stop())
                return
              }

              const videoTrack = fallbackStream.getVideoTracks()[0]
              const torchAvailable = videoTrack ? checkTorchAvailability(videoTrack) : false
              setIsTorchAvailable(torchAvailable)

              streamRef.current = fallbackStream
              setStream(fallbackStream)
              setError(null)
              return
            } catch {
              setError('Could not access any camera.')
            }
          } else {
            setError(`Camera error: ${err.message}`)
          }
        } else {
          setError('Unknown camera error occurred.')
        }
      } finally {
        loadingRef.current = false
        if (isMountedRef.current) {
          setIsLoading(false)
        }
      }
    },
    [stream, checkTorchAvailability, applyTorch, enableTorch]
  )

  /**
   * Start the camera with current facing mode
   */
  const start = useCallback(async () => {
    await startCamera(facingMode)
  }, [startCamera, facingMode])

  /**
   * Stop the camera
   */
  const stop = useCallback(() => {
    wantedRef.current = false
    stopStream()
    setError(null)
  }, [stopStream])

  /**
   * Bring the camera back when its track is dead and the page is shown: after the phone slept or
   * another app took the camera. Never after a permission denial (that waits for start()). On the
   * page being shown, a muted track counts as dead too (`mutedIsDead`).
   */
  const restartIfDead = useCallback(
    (mutedIsDead = false) => {
      if (!isMountedRef.current || !wantedRef.current) return
      if (loadingRef.current || deniedRef.current) return
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
      if (!isStreamDead(streamRef.current, mutedIsDead)) return
      void startCamera(facingModeRef.current)
    },
    [startCamera]
  )
  const restartIfDeadRef = useRef(restartIfDead)
  useEffect(() => {
    restartIfDeadRef.current = restartIfDead
  }, [restartIfDead])

  // The video track ends when the OS takes the camera (the phone locked, a call): restart it,
  // now if the page is shown, else when it is shown again (below)
  useEffect(() => {
    const track = stream?.getVideoTracks()[0]
    if (!track) return
    const onEnded = () => restartIfDeadRef.current()
    track.addEventListener('ended', onEnded)
    return () => track.removeEventListener('ended', onEnded)
  }, [stream])

  // The page shown again (the phone woke, the tab came back): restart a dead camera, or one whose
  // track iOS left muted
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible') restartIfDeadRef.current(true)
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  /**
   * Flip between front and back camera
   */
  const flipCamera = useCallback(async () => {
    const newFacingMode = facingMode === 'user' ? 'environment' : 'user'
    await startCamera(newFacingMode)
  }, [facingMode, startCamera])

  /**
   * Toggle torch on/off
   */
  const toggleTorch = useCallback(async () => {
    if (!stream || !isTorchAvailable) return

    const videoTrack = stream.getVideoTracks()[0]
    if (!videoTrack) return

    const newState = !isTorchOn
    const success = await applyTorch(videoTrack, newState)
    if (success) {
      setIsTorchOn(newState)
    }
  }, [stream, isTorchAvailable, isTorchOn, applyTorch])

  /**
   * Set torch state explicitly
   */
  const setTorch = useCallback(
    async (on: boolean) => {
      if (!stream || !isTorchAvailable) return

      const videoTrack = stream.getVideoTracks()[0]
      if (!videoTrack) return

      const success = await applyTorch(videoTrack, on)
      if (success) {
        setIsTorchOn(on)
      }
    },
    [stream, isTorchAvailable, applyTorch]
  )

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (stream) {
        stream.getTracks().forEach((track) => track.stop())
      }
    }
  }, [stream])

  return {
    stream,
    isLoading,
    error,
    isPermissionDenied,
    facingMode,
    isTorchOn,
    isTorchAvailable,
    availableDevices,
    start,
    stop,
    flipCamera,
    toggleTorch,
    setTorch,
  }
}
