'use client'

import type React from 'react'
import {
  createContext,
  type MutableRefObject,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react'

/**
 * Camera source type for vision
 */
export type CameraSourceType = 'local' | 'phone'

/**
 * Configuration for abacus vision (camera-based input)
 */
export interface VisionConfig {
  /** Whether vision mode is enabled */
  enabled: boolean
  /** Selected camera device ID */
  cameraDeviceId: string | null
  /**
   * The selected camera's label: the camera is found by it when its id is gone (Safari can give
   * a camera a new id). Absent in configs saved by older pages.
   */
  cameraLabel?: string | null
  /**
   * Whether the person chose the camera (the dropdown, flip). A Desk View camera is opened in
   * place of one that was only chosen for them. Absent in older configs: taken as chosen for them.
   */
  cameraPickedByHand?: boolean
  /** Remote phone camera session ID (for phone-as-camera mode) */
  remoteCameraSessionId: string | null
  /** Currently active camera source - tracks which camera is in use */
  activeCameraSource: CameraSourceType | null
  /** Whether to show digital abacus mirror instead of rectified video (persisted preference) */
  showMirrorMode?: boolean
}

const DEFAULT_VISION_CONFIG: VisionConfig = {
  enabled: false,
  cameraDeviceId: null,
  remoteCameraSessionId: null,
  activeCameraSource: null,
}

const VISION_CONFIG_STORAGE_KEY = 'abacus-vision-config'

/**
 * Load vision config from localStorage
 */
function loadVisionConfig(): VisionConfig {
  if (typeof window === 'undefined') return DEFAULT_VISION_CONFIG
  try {
    const stored = localStorage.getItem(VISION_CONFIG_STORAGE_KEY)
    if (stored) {
      // A config saved by an older page may hold a `calibration` grid: marker calibration is
      // gone (both cameras find the abacus themselves), so it is read and dropped
      const { calibration: _calibration, ...parsed } = JSON.parse(stored)
      // Infer activeCameraSource if not set but we have camera config
      // This handles configs saved before activeCameraSource was added
      let activeCameraSource = parsed.activeCameraSource ?? null
      if (activeCameraSource === null) {
        if (parsed.remoteCameraSessionId) {
          activeCameraSource = 'phone'
        } else if (parsed.cameraDeviceId) {
          activeCameraSource = 'local'
        }
      }
      return {
        ...DEFAULT_VISION_CONFIG,
        ...parsed,
        activeCameraSource,
        // Remembered per device: a camera switched on stays on across page loads. Nothing asks
        // for camera permission on load: the dock shows the feed only once setup is complete,
        // and the desk camera starts by itself only when permission is already granted
        // (DockedVisionFeed); the phone path asks on the phone.
        enabled: parsed.enabled === true,
      }
    }
  } catch (e) {
    console.error('[MyAbacusContext] Failed to load vision config:', e)
  }
  return DEFAULT_VISION_CONFIG
}

/**
 * Save vision config to localStorage
 */
function saveVisionConfig(config: VisionConfig): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(VISION_CONFIG_STORAGE_KEY, JSON.stringify(config))
  } catch (e) {
    console.error('[MyAbacusContext] Failed to save vision config:', e)
  }
}

/**
 * Configuration for a docked abacus
 * Props align with AbacusReact from @soroban/abacus-react
 */
export interface DockConfig {
  /** The DOM element to render the abacus into */
  element: HTMLElement
  /** Optional identifier for debugging */
  id?: string
  /** Number of columns (default: 5) */
  columns?: number
  /** Whether the abacus is interactive (default: true) */
  interactive?: boolean
  /** Whether to show numbers below columns (default: true) */
  showNumbers?: boolean
  /** Whether to animate bead movements (default: true) */
  animated?: boolean
  /** Scale factor for the abacus (default: auto-fit to container) */
  scaleFactor?: number
  /** Whether the dock is currently visible in the viewport */
  isVisible?: boolean
  /** Controlled value - when provided, dock controls the abacus value */
  value?: number
  /** Default value for uncontrolled mode */
  defaultValue?: number
  /** Callback when value changes (for controlled mode) */
  onValueChange?: (newValue: number) => void
  /** Hide the undock button (default: false) */
  hideUndock?: boolean
  /**
   * The abacus renders here whenever the dock is registered, whether or not
   * the user docked it (the answer pad's abacus face, A44)
   */
  autoDock?: boolean
}

/**
 * Animation state for dock transitions
 */
export interface DockAnimationState {
  phase: 'docking' | 'undocking'
  /** Viewport rect of the starting position */
  fromRect: { x: number; y: number; width: number; height: number }
  /** Viewport rect of the target position */
  toRect: { x: number; y: number; width: number; height: number }
  /** Scale of the abacus at start */
  fromScale: number
  /** Scale of the abacus at end */
  toScale: number
}

/** What is remembered with a camera's id */
export interface VisionCameraDetails {
  label?: string | null
  pickedByHand?: boolean
}

/**
 * Vision frame data for broadcasting
 */
export interface VisionFrameData {
  /** Base64-encoded JPEG image data */
  imageData: string
  /** Detected abacus value (null if not yet detected) */
  detectedValue: number | null
  /** Detection confidence (0-1) */
  confidence: number
  /** Which camera the frame came from: the phone, or the computer's own (desk) camera */
  source?: 'phone' | 'desk'
  /** Where the desk camera's pipeline ran (the phone's runs on the phone) */
  pipeline?: 'worker' | 'page'
}

/**
 * Callback type for vision frame broadcasting
 */
export type VisionFrameCallback = (frame: VisionFrameData) => void

/**
 * Storybook-only state override for testing mirror mode layout.
 * Only used when testing - production code should not use this.
 */
export interface VisionStorybookState {
  /** Force mirror mode on */
  showAbacusMirror: true
  /** Fake detected digits */
  columnDigits: number[]
  /** Fake detected value */
  detectedValue: number
  /** Fake confidence */
  confidence: number
  /** Fake video stream to display in PIP */
  videoStream: MediaStream | null
}

interface MyAbacusContextValue {
  isOpen: boolean
  open: () => void
  close: () => void
  toggle: () => void
  /**
   * Hide the floating button (the practice session's screen, whose answer
   * pad has the abacus, A44); a docked abacus still shows
   */
  isHidden: boolean
  setIsHidden: (hidden: boolean) => void
  /** Opt-in to show the abacus while in a game (games hide it by default) */
  showInGame: boolean
  setShowInGame: (show: boolean) => void
  /** Currently registered dock (if any) */
  dock: DockConfig | null
  /** Register a dock for the abacus to render into */
  registerDock: (config: DockConfig) => void
  /** Unregister a dock (should be called on unmount) */
  unregisterDock: (element: HTMLElement) => void
  /** Update dock visibility status */
  updateDockVisibility: (element: HTMLElement, isVisible: boolean) => void
  /** Update dock configuration without re-registering */
  updateDockConfig: (element: HTMLElement, config: Partial<Omit<DockConfig, 'element'>>) => void
  /** Whether the abacus is currently docked (user chose to dock it) */
  isDockedByUser: boolean
  /** Dock the abacus into the current dock */
  dockInto: () => void
  /** Undock the abacus (return to button mode) */
  undock: () => void
  /** Current dock animation state (null when not animating) */
  dockAnimationState: DockAnimationState | null
  /** Ref to the button element for measuring position */
  buttonRef: MutableRefObject<HTMLDivElement | null>
  /** Start the docking animation (called internally by MyAbacus when it measures rects) */
  startDockAnimation: (animState: DockAnimationState) => void
  /** Complete the docking animation (switches to docked state) */
  completeDockAnimation: () => void
  /** Start the undocking animation (called internally by MyAbacus when it measures rects) */
  startUndockAnimation: (animState: DockAnimationState) => void
  /** Complete the undocking animation (switches to button state) */
  completeUndockAnimation: () => void
  /** Request to dock with animation (like clicking the MyAbacus button) */
  requestDock: () => void
  /** Pending dock request flag (MyAbacus watches this) */
  pendingDockRequest: boolean
  /** Clear the pending dock request (called by MyAbacus after handling) */
  clearDockRequest: () => void
  /** Set the value on the docked abacus (only works when docked) */
  setDockedValue: (value: number) => void
  /** Current abacus value (for reading) */
  abacusValue: number
  // Vision-related state
  /** Current vision configuration */
  visionConfig: VisionConfig
  /** Whether vision setup is complete (has camera and calibration) */
  isVisionSetupComplete: boolean
  /** Set whether vision is enabled */
  setVisionEnabled: (enabled: boolean) => void
  /** Set the selected camera device ID */
  setVisionCamera: (deviceId: string | null, details?: VisionCameraDetails) => void
  /** Set the remote camera session ID */
  setVisionRemoteSession: (sessionId: string | null) => void
  /** Set the active camera source */
  setVisionCameraSource: (source: CameraSourceType | null) => void
  /** Set whether to show digital abacus mirror instead of rectified video */
  setVisionMirrorMode: (showMirror: boolean) => void
  /** Whether the vision setup modal is open */
  isVisionSetupOpen: boolean
  /** Open the vision setup modal */
  openVisionSetup: () => void
  /** Close the vision setup modal */
  closeVisionSetup: () => void
  /** Set a callback for receiving vision frames (for broadcasting to observers) */
  setVisionFrameCallback: (callback: VisionFrameCallback | null) => void
  /** Emit a vision frame (called by DockedVisionFeed) */
  emitVisionFrame: (frame: VisionFrameData) => void
}

const MyAbacusContext = createContext<MyAbacusContextValue | undefined>(undefined)

export function MyAbacusProvider({ children }: { children: React.ReactNode }) {
  const [isOpen, setIsOpen] = useState(false)
  const [isHidden, setIsHidden] = useState(false)
  const [showInGame, setShowInGame] = useState(false)
  const [dock, setDock] = useState<DockConfig | null>(null)
  const [isDockedByUser, setIsDockedByUser] = useState(false)
  const [dockAnimationState, setDockAnimationState] = useState<DockAnimationState | null>(null)
  const buttonRef = useRef<HTMLDivElement | null>(null)
  const [pendingDockRequest, setPendingDockRequest] = useState(false)
  const [abacusValue, setAbacusValue] = useState(0)

  // Ref to track dock existence for stable requestDock callback
  const dockRef = useRef<DockConfig | null>(null)
  useEffect(() => {
    dockRef.current = dock
  }, [dock])

  // Vision state
  const [visionConfig, setVisionConfig] = useState<VisionConfig>(DEFAULT_VISION_CONFIG)
  const [isVisionSetupOpen, setIsVisionSetupOpen] = useState(false)

  // Load vision config from localStorage on mount
  useEffect(() => {
    const loaded = loadVisionConfig()
    setVisionConfig(loaded)
  }, [])

  const open = useCallback(() => setIsOpen(true), [])
  const close = useCallback(() => setIsOpen(false), [])
  const toggle = useCallback(() => setIsOpen((prev) => !prev), [])

  const registerDock = useCallback((config: DockConfig) => {
    setDock(config)
  }, [])

  const unregisterDock = useCallback((element: HTMLElement) => {
    setDock((current) => {
      if (current?.element === element) {
        // NOTE: Do NOT set isDockedByUser to false here!
        // This gets called during React re-renders when AbacusDock unmounts/remounts.
        // Setting isDockedByUser=false would cause unwanted undocking during problem transitions.
        // Users should only be undocked via explicit undock() call.
        return null
      }
      return current
    })
  }, [])

  const updateDockVisibility = useCallback((element: HTMLElement, isVisible: boolean) => {
    setDock((current) => {
      if (current?.element === element) {
        return { ...current, isVisible }
      }
      return current
    })
  }, [])

  const updateDockConfig = useCallback(
    (element: HTMLElement, config: Partial<Omit<DockConfig, 'element'>>) => {
      setDock((current) => {
        if (current?.element === element) {
          return { ...current, ...config }
        }
        return current
      })
    },
    []
  )

  const dockInto = useCallback(() => {
    if (dock) {
      setIsDockedByUser(true)
      setIsOpen(false)
    }
  }, [dock])

  const undock = useCallback(() => {
    setIsDockedByUser(false)
  }, [])

  // Animation callbacks
  const startDockAnimation = useCallback((animState: DockAnimationState) => {
    setDockAnimationState(animState)
  }, [])

  const completeDockAnimation = useCallback(() => {
    setDockAnimationState(null)
    setIsDockedByUser(true)
    setIsOpen(false)
  }, [])

  const startUndockAnimation = useCallback((animState: DockAnimationState) => {
    setDockAnimationState(animState)
    setIsDockedByUser(false) // Remove from portal immediately so we can animate the overlay
  }, [])

  const completeUndockAnimation = useCallback(() => {
    setDockAnimationState(null)
  }, [])

  // Request to dock with animation (triggers MyAbacus to animate into dock)
  // Uses ref to avoid recreating callback when dock config changes
  const requestDock = useCallback(() => {
    if (dockRef.current) {
      setPendingDockRequest(true)
    }
  }, [])

  // Clear the pending dock request after MyAbacus handles it
  const clearDockRequest = useCallback(() => {
    setPendingDockRequest(false)
  }, [])

  // Set the value on the docked abacus
  const setDockedValue = useCallback((value: number) => {
    setAbacusValue(value)
  }, [])

  // Vision callbacks
  // Setup is complete if an active camera source is set and configured:
  // - Local camera: has camera device (calibration is optional - auto-crop works without it)
  // - Remote camera: has remote session ID (phone handles calibration)
  const isVisionSetupComplete =
    visionConfig.activeCameraSource !== null &&
    ((visionConfig.activeCameraSource === 'local' && visionConfig.cameraDeviceId !== null) ||
      (visionConfig.activeCameraSource === 'phone' && visionConfig.remoteCameraSessionId !== null))

  const setVisionEnabled = useCallback((enabled: boolean) => {
    setVisionConfig((prev) => {
      const updated = { ...prev, enabled }
      saveVisionConfig(updated)
      return updated
    })
  }, [])

  const setVisionCamera = useCallback((deviceId: string | null, details?: VisionCameraDetails) => {
    setVisionConfig((prev) => {
      const updated: VisionConfig =
        deviceId === null
          ? { ...prev, cameraDeviceId: null, cameraLabel: null, cameraPickedByHand: undefined }
          : {
              ...prev,
              cameraDeviceId: deviceId,
              ...(details?.label !== undefined ? { cameraLabel: details.label } : {}),
              ...(details?.pickedByHand !== undefined
                ? { cameraPickedByHand: details.pickedByHand }
                : {}),
            }
      saveVisionConfig(updated)
      return updated
    })
  }, [])

  const setVisionRemoteSession = useCallback((sessionId: string | null) => {
    setVisionConfig((prev) => {
      const updated = { ...prev, remoteCameraSessionId: sessionId }
      saveVisionConfig(updated)
      return updated
    })
  }, [])

  const setVisionCameraSource = useCallback((source: CameraSourceType | null) => {
    setVisionConfig((prev) => {
      const updated = { ...prev, activeCameraSource: source }
      saveVisionConfig(updated)
      return updated
    })
  }, [])

  const setVisionMirrorMode = useCallback((showMirror: boolean) => {
    setVisionConfig((prev) => {
      const updated = { ...prev, showMirrorMode: showMirror }
      saveVisionConfig(updated)
      return updated
    })
  }, [])

  const openVisionSetup = useCallback(() => {
    setIsVisionSetupOpen(true)
  }, [])
  const closeVisionSetup = useCallback(() => {
    setIsVisionSetupOpen(false)
  }, [])

  // Vision frame broadcasting
  const visionFrameCallbackRef = useRef<VisionFrameCallback | null>(null)

  const setVisionFrameCallback = useCallback((callback: VisionFrameCallback | null) => {
    visionFrameCallbackRef.current = callback
  }, [])

  const emitVisionFrame = useCallback((frame: VisionFrameData) => {
    visionFrameCallbackRef.current?.(frame)
  }, [])

  return (
    <MyAbacusContext.Provider
      value={{
        isOpen,
        open,
        close,
        toggle,
        isHidden,
        setIsHidden,
        showInGame,
        setShowInGame,
        dock,
        registerDock,
        unregisterDock,
        updateDockVisibility,
        updateDockConfig,
        isDockedByUser,
        dockInto,
        undock,
        dockAnimationState,
        buttonRef,
        startDockAnimation,
        completeDockAnimation,
        startUndockAnimation,
        completeUndockAnimation,
        requestDock,
        pendingDockRequest,
        clearDockRequest,
        setDockedValue,
        abacusValue,
        // Vision
        visionConfig,
        isVisionSetupComplete,
        setVisionEnabled,
        setVisionCamera,
        setVisionRemoteSession,
        setVisionCameraSource,
        setVisionMirrorMode,
        isVisionSetupOpen,
        openVisionSetup,
        closeVisionSetup,
        setVisionFrameCallback,
        emitVisionFrame,
      }}
    >
      {children}
    </MyAbacusContext.Provider>
  )
}

export function useMyAbacus() {
  const context = useContext(MyAbacusContext)
  if (!context) {
    throw new Error('useMyAbacus must be used within MyAbacusProvider')
  }
  return context
}
