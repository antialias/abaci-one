/**
 * Which phone frame the docked feed shows, reads and sends to observers.
 *
 * The phone sends cut-out (cropped) abacus frames and, about five times a
 * second, full-desk (raw) frames kept only as boundary-training data. A raw
 * frame must never be read as numbers, saved as column pictures or sent to
 * observers; it goes only to the boundary-training capture.
 */
import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Frame = {
  imageData: string
  timestamp: number
  mode?: 'raw' | 'cropped'
  videoDimensions?: { width: number; height: number }
  detectedCorners?: Record<string, { x: number; y: number }> | null
}

const h = vi.hoisted(() => ({
  remote: {} as Record<string, unknown>,
  emitVisionFrame: vi.fn(),
  maybeCapture: vi.fn(),
  processImageFrame: vi.fn(),
  visionSourceRef: { current: null as unknown },
}))

vi.mock('@/contexts/MyAbacusContext', () => ({
  useMyAbacus: () => ({
    visionConfig: {
      enabled: true,
      activeCameraSource: 'phone',
      remoteCameraSessionId: 'camera-session',
      cameraDeviceId: null,
      calibration: null,
      showMirrorMode: false,
    },
    setDockedValue: vi.fn(),
    setVisionEnabled: vi.fn(),
    setVisionCalibration: vi.fn(),
    setVisionCameraSource: vi.fn(),
    setVisionMirrorMode: vi.fn(),
    openVisionSetup: vi.fn(),
    emitVisionFrame: h.emitVisionFrame,
    visionSourceRef: h.visionSourceRef,
  }),
}))
vi.mock('@/hooks/useRemoteCameraDesktop', () => ({
  useRemoteCameraDesktop: () => h.remote,
}))
vi.mock('@/hooks/usePassiveBoundaryCapture', () => ({
  usePassiveBoundaryCapture: () => ({ maybeCapture: h.maybeCapture }),
}))
vi.mock('@/hooks/useFrameStability', () => ({
  useFrameStability: () => ({
    pushFrame: vi.fn(),
    stableValue: null,
    currentConfidence: 0,
    consecutiveFrames: 0,
    isHandDetected: false,
  }),
}))
vi.mock('@/hooks/useMarkerDetection', () => ({
  useMarkerDetection: () => ({ markersFound: 0 }),
}))
const classifier = {
  isModelLoaded: true,
  preload: vi.fn(),
  classifyColumns: vi.fn(() => Promise.resolve(null)),
}
vi.mock('@/hooks/useColumnClassifier', () => ({
  useColumnClassifier: () => classifier,
}))
vi.mock('@/lib/vision/frameProcessor', () => ({
  processImageFrame: h.processImageFrame,
  processVideoFrame: vi.fn(() => []),
  digitsToNumber: vi.fn(() => 0),
}))
vi.mock('@soroban/abacus-react', () => ({ AbacusReact: () => null }))
vi.mock('../VisionCameraFeed', () => ({ VisionCameraFeed: () => null }))

import { DockedVisionFeed } from '../DockedVisionFeed'

const corners = {
  topLeft: { x: 0, y: 0 },
  topRight: { x: 10, y: 0 },
  bottomLeft: { x: 0, y: 10 },
  bottomRight: { x: 10, y: 10 },
}
const cropped: Frame = { imageData: 'abacus-picture', timestamp: 1, mode: 'cropped' }
const desk: Frame = {
  imageData: 'desk-picture',
  timestamp: 2,
  mode: 'raw',
  videoDimensions: { width: 640, height: 480 },
  detectedCorners: corners,
}

function phoneSends(latest: Frame, latestCropped: Frame | null, latestAbacus: Frame | null) {
  h.remote = {
    isPhoneConnected: true,
    latestFrame: latest,
    latestRawFrame: latest.mode === 'raw' ? latest : null,
    latestCroppedFrame: latestCropped,
    latestAbacusFrame: latestAbacus,
    subscribe: vi.fn(),
    unsubscribe: vi.fn(),
  }
}

const shownSrc = () => (screen.getByAltText('Phone camera view') as HTMLImageElement).src
const readSrcs = () => h.processImageFrame.mock.calls.map(([img]) => (img as HTMLImageElement).src)

describe('DockedVisionFeed: full-desk frames are not the abacus picture', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    h.processImageFrame.mockReturnValue([])
    h.visionSourceRef.current = null
    // Make the remote <img> look decoded, time well past every throttle,
    // and stop the observer broadcast loop after its first pass.
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true)
    vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(100)
    vi.spyOn(performance, 'now').mockReturnValue(1_000_000)
    vi.stubGlobal('requestAnimationFrame', vi.fn())
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('with a raw frame newest, shows, reads and broadcasts the cropped frame', () => {
    phoneSends(desk, cropped, cropped)
    render(<DockedVisionFeed />)

    expect(shownSrc()).toBe('data:image/jpeg;base64,abacus-picture')
    expect(readSrcs()).toEqual(['data:image/jpeg;base64,abacus-picture'])
    const sent = h.emitVisionFrame.mock.calls.map(([f]) => f.imageData)
    expect(sent.length).toBeGreaterThan(0)
    expect(sent).not.toContain('desk-picture')
    // The boundary-training capture still gets the raw frame and its corners
    expect(h.maybeCapture).toHaveBeenCalledWith('desk-picture', corners, 640, 480)
  })

  it('with only raw frames, shows the desk but reads and broadcasts nothing', () => {
    phoneSends(desk, null, null)
    render(<DockedVisionFeed />)

    expect(shownSrc()).toBe('data:image/jpeg;base64,desk-picture')
    expect(h.processImageFrame).not.toHaveBeenCalled()
    expect(h.emitVisionFrame).not.toHaveBeenCalled()
    // Nothing to save column pictures from
    expect(h.visionSourceRef.current).toBeNull()
    expect(h.maybeCapture).toHaveBeenCalledWith('desk-picture', corners, 640, 480)
  })
})
