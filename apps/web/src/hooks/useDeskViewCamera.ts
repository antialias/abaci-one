'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { DESK_VIEW_PATTERNS } from '@/types/vision'

/** A camera to open again: its id, its label (ids can change, labels don't), and who chose it */
export interface CameraPick {
  deviceId: string
  label: string
  /** Chosen by the person (the dropdown, flip), not for them (Desk View, the default) */
  byHand: boolean
}

export interface RequestCameraOptions {
  /** The remembered camera's label, found by when its id is gone (Safari can give new ids) */
  label?: string | null
  /**
   * Whether the camera asked for was chosen by the person. Desk View wins only over a camera
   * that was not. Default: true when a device id is given (the dropdown), false when not.
   */
  byHand?: boolean
}

export interface UseDeskViewCameraReturn {
  /** Whether camera is currently loading */
  isLoading: boolean
  /** Error message if camera failed */
  error: string | null
  /** Active video stream */
  videoStream: MediaStream | null
  /** Currently selected device */
  currentDevice: MediaDeviceInfo | null
  /** All available video input devices, a Desk View camera first */
  availableDevices: MediaDeviceInfo[]
  /** Whether the open camera is a Desk View camera */
  isDeskViewDetected: boolean
  /**
   * The camera to remember: the one asked for (with its id brought up to date when it was found
   * by its label), kept while another stands in for it; or the one chosen for the person
   */
  preferred: CameraPick | null
  /** Current facing mode */
  facingMode: 'user' | 'environment'
  /** Whether torch is currently on */
  isTorchOn: boolean
  /** Whether torch is available on current device */
  isTorchAvailable: boolean

  /**
   * Open a camera: the one asked for (by id, else by label), or the default when it is not
   * there; then, with the cameras' labels known, switch to the camera that should be open
   * (chooseCamera)
   */
  requestCamera: (deviceId?: string, options?: RequestCameraOptions) => Promise<void>
  /** Stop camera stream */
  stopCamera: () => void
  /** Open the camera again if its picture stopped (a camera unplugged, the lid closed) */
  reopen: () => void
  /** Refresh device list */
  enumerateDevices: () => Promise<MediaDeviceInfo[]>
  /** Flip between front and back camera */
  flipCamera: () => Promise<void>
  /** Toggle torch on/off */
  toggleTorch: () => Promise<void>
}

/** Whether a camera is a Desk View camera (by its label, known once a camera has been opened) */
export function isDeskViewDevice(device: Pick<MediaDeviceInfo, 'label'>): boolean {
  const label = device.label.toLowerCase()
  return DESK_VIEW_PATTERNS.some((pattern) => label.includes(pattern))
}

/**
 * The camera that should be open, from the cameras listed (labels known) and the one asked for:
 * the asked-for camera (by id, else by label) when the person chose it; else a Desk View camera
 * (the one open, when it is one); else the asked-for camera; else null (keep the one open).
 */
export function chooseCamera(
  devices: MediaDeviceInfo[],
  wanted: { deviceId?: string | null; label?: string | null; byHand?: boolean },
  openId?: string
): MediaDeviceInfo | null {
  const asked =
    (wanted.deviceId ? devices.find((d) => d.deviceId === wanted.deviceId) : undefined) ??
    (wanted.label ? devices.find((d) => d.label === wanted.label) : undefined) ??
    null
  if (asked && wanted.byHand) return asked
  const deskViews = devices.filter(isDeskViewDevice)
  return deskViews.find((d) => d.deviceId === openId) ?? deskViews[0] ?? asked
}

/**
 * Whether getUserMedia failed because the asked-for camera is not there (unplugged, or a device
 * id from another machine or an older session), as opposed to a denial or a busy camera
 */
export function isCameraGone(err: unknown): boolean {
  const name = (err as { name?: unknown } | null)?.name
  return (
    name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'DevicesNotFoundError'
  )
}

/** The id of the camera a stream came from */
function streamDeviceId(stream: MediaStream): string | undefined {
  return stream.getVideoTracks()[0]?.getSettings().deviceId
}

/** Whether a stream's picture has stopped (its camera unplugged or closed) */
function hasEnded(stream: MediaStream | null): boolean {
  const track = stream?.getVideoTracks()[0]
  return !track || track.readyState === 'ended'
}

function stopStream(stream: MediaStream | null) {
  if (!stream) return
  for (const track of stream.getTracks()) track.stop()
}

/** A Desk View camera first, the rest as listed */
function deskViewFirst(devices: MediaDeviceInfo[]): MediaDeviceInfo[] {
  return [...devices.filter(isDeskViewDevice), ...devices.filter((d) => !isDeskViewDevice(d))]
}

/** What one open asks for */
interface Want {
  deviceId?: string
  label?: string | null
  byHand: boolean
  /** Open by facing mode, as asked (flip): no switch after */
  facing?: boolean
}

/**
 * Hook for managing camera access with Desk View auto-detection
 *
 * The cameras' labels are hidden until a camera has been opened (Safari), so it opens first (the
 * remembered camera, or the default) and lists after, then switches to the camera that should be
 * open: the one the person chose, else a Desk View camera, else the remembered one.
 *
 * A camera whose picture stops (unplugged, the lid closed) is opened again when the cameras
 * change, when the page is shown again, or on reopen(); no timers.
 */
export function useDeskViewCamera(): UseDeskViewCameraReturn {
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [videoStream, setVideoStream] = useState<MediaStream | null>(null)
  const [currentDevice, setCurrentDevice] = useState<MediaDeviceInfo | null>(null)
  const [availableDevices, setAvailableDevices] = useState<MediaDeviceInfo[]>([])
  const [isDeskViewDetected, setIsDeskViewDetected] = useState(false)
  const [preferred, setPreferred] = useState<CameraPick | null>(null)
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('environment')
  const [isTorchOn, setIsTorchOn] = useState(false)
  const [isTorchAvailable, setIsTorchAvailable] = useState(false)

  const streamRef = useRef<MediaStream | null>(null)
  const requestIdRef = useRef(0) // Track request ID to ignore stale completions
  const facingModeRef = useRef<'user' | 'environment'>('environment')
  // A camera is wanted (opened and not stopped): what to open again when its picture stops
  const wantRef = useRef<Want | null>(null)
  const preferredRef = useRef<CameraPick | null>(null)
  const openingRef = useRef(false)
  // Cameras a switch to failed on this page: not switched to again (each change of the cameras
  // would try them again, and fail again)
  const failedRef = useRef(new Set<string>())

  /**
   * Enumerate available video input devices
   */
  const enumerateDevices = useCallback(async (): Promise<MediaDeviceInfo[]> => {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices()
      const videoInputs = deskViewFirst(devices.filter((d) => d.kind === 'videoinput'))
      setAvailableDevices(videoInputs)
      return videoInputs
    } catch (err) {
      console.error('Failed to enumerate devices:', err)
      return []
    }
  }, [])

  /**
   * Check if torch is available on a video track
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
      console.warn('[DeskViewCamera] Failed to apply torch:', err)
      return false
    }
  }, [])

  /** getUserMedia for one camera, or for the default (by facing mode) */
  const getStream = useCallback(
    (deviceId?: string): Promise<MediaStream> =>
      navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1920 },
          height: { ideal: 1440 },
          // Prefer widest angle lens (zoom: 1 = no zoom = widest)
          // @ts-expect-error - zoom is valid but not in TS types
          zoom: { ideal: 1 },
          // Try to disable face-tracking auto-focus (not all cameras support this)
          focusMode: 'continuous',
          ...(deviceId
            ? { deviceId: { exact: deviceId } }
            : { facingMode: { ideal: facingModeRef.current } }),
        },
        audio: false,
      }),
    []
  )

  /**
   * Open a camera (see requestCamera). `quiet`: a camera opened again after its picture stopped;
   * when none will open, nothing is said (the caller still shows the camera asleep)
   */
  const open = useCallback(
    async (want: Want, quiet = false): Promise<void> => {
      const thisRequestId = ++requestIdRef.current
      const stale = () => thisRequestId !== requestIdRef.current
      wantRef.current = want
      openingRef.current = true
      setIsLoading(true)
      if (!quiet) setError(null)

      try {
        // Stop any existing stream
        stopStream(streamRef.current)
        streamRef.current = null

        // 1. Open: the camera asked for, or the default when it is not there. Until a camera is
        //    open the cameras' labels are hidden (Safari), so this comes before the list.
        let stream: MediaStream
        if (want.deviceId) {
          try {
            stream = await getStream(want.deviceId)
          } catch (err) {
            if (!isCameraGone(err)) throw err
            if (stale()) return
            stream = await getStream()
          }
        } else {
          stream = await getStream()
        }
        if (stale()) {
          stopStream(stream)
          return
        }

        // 2. List, with labels now
        const devices = await enumerateDevices()
        if (stale()) {
          stopStream(stream)
          return
        }

        // 3. Switch to the camera that should be open, if another is (not one a switch failed
        //    to before). A switch that fails opens the first camera again, to stand in.
        const firstId = streamDeviceId(stream)
        const choice = want.facing
          ? null
          : chooseCamera(
              devices.filter((d) => !failedRef.current.has(d.deviceId)),
              want,
              firstId
            )
        if (choice && choice.deviceId !== firstId) {
          stopStream(stream)
          try {
            stream = await getStream(choice.deviceId)
          } catch (err) {
            if (stale()) return
            failedRef.current.add(choice.deviceId)
            console.warn(
              `[DeskViewCamera] "${choice.label}" did not open, so the first camera stays:`,
              err instanceof Error ? `${err.name}: ${err.message}` : err
            )
            stream = await getStream(firstId)
          }
          if (stale()) {
            stopStream(stream)
            return
          }
        }

        streamRef.current = stream
        setVideoStream(stream)
        const opened = devices.find((d) => d.deviceId === streamDeviceId(stream)) ?? null
        setCurrentDevice(opened)
        setIsDeskViewDetected(opened !== null && isDeskViewDevice(opened))

        // What to remember: the camera asked for by the person (its id brought up to date when
        // found by its label; kept as asked while another stands in), else the one open
        const asked =
          want.byHand && !want.facing
            ? ((want.deviceId ? devices.find((d) => d.deviceId === want.deviceId) : undefined) ??
              (want.label ? devices.find((d) => d.label === want.label) : undefined))
            : undefined
        const pick: CameraPick | null = asked
          ? { deviceId: asked.deviceId, label: asked.label, byHand: true }
          : want.byHand && want.deviceId && !want.facing
            ? { deviceId: want.deviceId, label: want.label ?? '', byHand: true }
            : opened
              ? { deviceId: opened.deviceId, label: opened.label, byHand: want.byHand }
              : null
        preferredRef.current = pick
        setPreferred((prev) =>
          prev &&
          pick &&
          prev.deviceId === pick.deviceId &&
          prev.label === pick.label &&
          prev.byHand === pick.byHand
            ? prev
            : pick
        )

        // Check torch availability
        const videoTrack = stream.getVideoTracks()[0]
        const settings = videoTrack?.getSettings() ?? {}
        // For a trial: whether the camera open is the one listed (getSettings' id, the list's)
        console.info('[vision] camera', {
          chosen: opened?.deviceId ?? null,
          settingsDeviceId: settings.deviceId ?? null,
          label: opened?.label ?? null,
          width: settings.width ?? null,
          height: settings.height ?? null,
          frameRate: settings.frameRate ?? null,
          byHand: pick?.byHand ?? want.byHand,
        })
        if (videoTrack) {
          setIsTorchAvailable(checkTorchAvailability(videoTrack))
          setIsTorchOn(false)
        }
        setError(null)
        setIsLoading(false)
      } catch (err) {
        if (stale()) return
        setIsLoading(false)
        if (quiet) return
        console.error('[DeskViewCamera] Failed to access camera:', err)
        setError(err instanceof Error ? err.message : 'Failed to access camera')
      } finally {
        if (!stale()) openingRef.current = false
      }
    },
    [enumerateDevices, getStream, checkTorchAvailability]
  )

  /**
   * Request camera access
   */
  const requestCamera = useCallback(
    (deviceId?: string, options: RequestCameraOptions = {}): Promise<void> =>
      open({
        deviceId,
        label: options.label,
        byHand: options.byHand ?? deviceId !== undefined,
      }),
    [open]
  )

  /**
   * Stop the camera stream
   */
  const stopCamera = useCallback(() => {
    requestIdRef.current++
    wantRef.current = null
    openingRef.current = false
    stopStream(streamRef.current)
    streamRef.current = null
    setVideoStream(null)
    setCurrentDevice(null)
    setError(null)
    setIsLoading(false)
    setIsTorchOn(false)
    setIsTorchAvailable(false)
  }, [])

  /** The camera wanted, open again if its picture stopped */
  const reopen = useCallback(() => {
    const want = wantRef.current
    if (!want || openingRef.current || !hasEnded(streamRef.current)) return
    const pick = preferredRef.current
    open(
      pick && !want.facing
        ? { deviceId: pick.deviceId, label: pick.label, byHand: pick.byHand }
        : want,
      true
    )
  }, [open])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      wantRef.current = null
      stopStream(streamRef.current)
    }
  }, [])

  // The cameras changed (an iPhone or a USB camera came or went): list them again; open the
  // camera again if its picture stopped; switch to the camera that should be open, if it came
  useEffect(() => {
    // Guard against SSR or unsupported environments
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.addEventListener) {
      return
    }

    const handleDeviceChange = async () => {
      const devices = await enumerateDevices()
      const want = wantRef.current
      if (!want || openingRef.current) return
      if (hasEnded(streamRef.current)) {
        reopen()
        return
      }
      if (want.facing) return
      // The camera that should be open now: the person's camera come back, or a Desk View camera
      // come when they chose none
      const pick = preferredRef.current
      const byHand = pick?.byHand ?? want.byHand
      const stream = streamRef.current
      const openId = stream ? streamDeviceId(stream) : undefined
      const target = chooseCamera(
        devices.filter((d) => !failedRef.current.has(d.deviceId)),
        pick ? { ...pick, byHand } : want,
        openId
      )
      if (target && stream && target.deviceId !== openId) {
        // The person's pick is asked for again, as it is: a camera standing in for it (Desk View
        // too) never takes its place
        open(
          byHand && pick
            ? { deviceId: pick.deviceId, label: pick.label, byHand: true }
            : { deviceId: target.deviceId, label: target.label, byHand: false }
        )
      }
    }

    navigator.mediaDevices.addEventListener('devicechange', handleDeviceChange)
    return () => {
      navigator.mediaDevices.removeEventListener('devicechange', handleDeviceChange)
    }
  }, [enumerateDevices, reopen, open])

  // The page is shown again (a laptop woken, a tab come back to): open the camera again if its
  // picture stopped meanwhile
  useEffect(() => {
    if (typeof document === 'undefined') return
    const handleVisible = () => {
      if (document.visibilityState === 'visible') reopen()
    }
    document.addEventListener('visibilitychange', handleVisible)
    return () => document.removeEventListener('visibilitychange', handleVisible)
  }, [reopen])

  /**
   * Flip between front and back camera
   */
  const flipCamera = useCallback(async () => {
    const newFacingMode = facingMode === 'user' ? 'environment' : 'user'
    facingModeRef.current = newFacingMode
    setFacingMode(newFacingMode)
    // Open by the new facing mode: the person's choice, so nothing switches after it
    await open({ byHand: true, facing: true })
  }, [facingMode, open])

  /**
   * Toggle torch on/off
   */
  const toggleTorch = useCallback(async () => {
    if (!streamRef.current || !isTorchAvailable) return

    const videoTrack = streamRef.current.getVideoTracks()[0]
    if (!videoTrack) return

    const newState = !isTorchOn
    const success = await applyTorch(videoTrack, newState)
    if (success) {
      setIsTorchOn(newState)
    }
  }, [isTorchAvailable, isTorchOn, applyTorch])

  return {
    isLoading,
    error,
    videoStream,
    currentDevice,
    availableDevices,
    isDeskViewDetected,
    preferred,
    facingMode,
    isTorchOn,
    isTorchAvailable,
    requestCamera,
    stopCamera,
    reopen,
    enumerateDevices,
    flipCamera,
    toggleTorch,
  }
}
