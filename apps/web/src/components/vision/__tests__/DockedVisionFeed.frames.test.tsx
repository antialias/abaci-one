/**
 * Which phone frame the docked feed shows, reads and sends to observers.
 *
 * The phone sends cut-out (cropped) abacus frames and, about five times a
 * second, full-desk (raw) frames kept only as boundary-training data. A raw
 * frame is not read as numbers, saved as column pictures or sent to
 * observers; it goes only to the boundary-training capture. When the phone
 * sends only raw frames (it has stopped cropping), the old abacus picture
 * must not stand in for a live one.
 *
 * The hook is mocked, but its frame choice is the real pickAbacusFrame.
 */
import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ABACUS_FRAME_MAX_LAG_MS, pickAbacusFrame } from '@/hooks/useRemoteCameraDesktop'

type Frame = {
  imageData: string
  timestamp: number
  mode?: 'raw' | 'cropped'
  videoDimensions?: { width: number; height: number }
  detectedCorners?: Record<string, { x: number; y: number }> | null
  cutBy?: 'markers' | 'finder'
  columns?: number
  columnsBy?: 'counted' | 'setting'
}

const h = vi.hoisted(() => ({
  remote: {} as Record<string, unknown>,
  emitVisionFrame: vi.fn(),
  maybeCapture: vi.fn(),
  processPhoneFrame: vi.fn(),
  visionSourceRef: { current: null as unknown },
  // Stable across renders, as the real hooks' results are
  stability: {
    pushFrame: () => {},
    stableValue: null,
    currentConfidence: 0,
    consecutiveFrames: 0,
    isHandDetected: false,
  },
  classifier: {
    isModelLoaded: true,
    preload: () => {},
    classifyColumns: () => Promise.resolve(null),
  },
  subscribe: () => {},
  unsubscribe: () => {},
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
vi.mock('@/hooks/useRemoteCameraDesktop', async () => {
  const actual = await vi.importActual<typeof import('@/hooks/useRemoteCameraDesktop')>(
    '@/hooks/useRemoteCameraDesktop'
  )
  return { ...actual, useRemoteCameraDesktop: () => h.remote }
})
vi.mock('@/hooks/usePassiveBoundaryCapture', () => ({
  usePassiveBoundaryCapture: () => ({ maybeCapture: h.maybeCapture }),
}))
vi.mock('@/hooks/useFrameStability', () => ({
  useFrameStability: () => h.stability,
}))
vi.mock('@/hooks/useMarkerDetection', () => ({
  useMarkerDetection: () => ({ markersFound: 0 }),
}))
vi.mock('@/hooks/useColumnClassifier', () => ({
  useColumnClassifier: () => h.classifier,
}))
vi.mock('@/lib/vision/frameProcessor', () => ({
  processPhoneFrame: h.processPhoneFrame,
  processVideoFrame: vi.fn(() => []),
  digitsToNumber: vi.fn(() => 0),
}))
vi.mock('@soroban/abacus-react', () => ({ AbacusReact: () => null }))
vi.mock('../VisionCameraFeed', () => ({ VisionCameraFeed: () => null }))

import { DockedVisionFeed } from '../DockedVisionFeed'

/**
 * processPhoneFrame's choice, without the pixels: a frame's own count, or the setting. It cuts no
 * columns, so nothing is classified.
 */
function phoneFrameCuts() {
  h.processPhoneFrame.mockImplementation((_img, f: Frame, setting: number) =>
    f.columns === undefined
      ? { columns: [], count: setting, by: 'setting' }
      : { columns: [], count: f.columns, by: f.columnsBy ?? 'counted' }
  )
}

const corners = {
  topLeft: { x: 0, y: 0 },
  topRight: { x: 10, y: 0 },
  bottomLeft: { x: 0, y: 10 },
  bottomRight: { x: 10, y: 10 },
}
const cropped = (name: string, timestamp: number): Frame => ({
  imageData: name,
  timestamp,
  mode: 'cropped',
})
const raw = (name: string, timestamp: number): Frame => ({
  imageData: name,
  timestamp,
  mode: 'raw',
  videoDimensions: { width: 640, height: 480 },
  detectedCorners: corners,
})

/** What the hook would hold after these frames arrived (newest last) */
let latestCropped: Frame | null = null
function phoneSends(frame: Frame) {
  if (frame.mode === 'cropped') latestCropped = frame
  h.remote = {
    isPhoneConnected: true,
    latestFrame: frame,
    latestRawFrame: frame.mode === 'raw' ? frame : null,
    latestCroppedFrame: latestCropped,
    latestAbacusFrame: pickAbacusFrame(frame, latestCropped),
    subscribe: h.subscribe,
    unsubscribe: h.unsubscribe,
  }
}

/**
 * Mount with a first frame and let the feed leave its loading state (the
 * <img> exists only then), then clear the mocks: what the tests check is
 * what the frames sent after that do, as in a live stream.
 */
function mount(first: Frame) {
  phoneSends(first)
  const view = render(<DockedVisionFeed />)
  vi.clearAllMocks()
  phoneFrameCuts()
  const next = (...frames: Frame[]) => {
    for (const f of frames) phoneSends(f)
    view.rerender(<DockedVisionFeed />)
  }
  return next
}

const shownImg = () => screen.getByAltText('Phone camera view') as HTMLImageElement
const shownSrc = () => shownImg().src
const readSrcs = () => h.processPhoneFrame.mock.calls.map(([img]) => (img as HTMLImageElement).src)
const sentData = () => h.emitVisionFrame.mock.calls.map(([f]) => f.imageData as string)
const src = (name: string) => `data:image/jpeg;base64,${name}`

describe('DockedVisionFeed: full-desk frames are not the abacus picture', () => {
  let clock = 1_000_000

  beforeEach(() => {
    vi.clearAllMocks()
    latestCropped = null
    phoneFrameCuts()
    h.visionSourceRef.current = null
    // Make the remote <img> look decoded, let time run past every throttle,
    // and stop the observer broadcast loop after its first pass.
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true)
    vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(100)
    vi.spyOn(performance, 'now').mockImplementation(() => {
      clock += 1000
      return clock
    })
    vi.stubGlobal('requestAnimationFrame', vi.fn())
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('with a raw frame newest, shows, reads and broadcasts the cropped frame', () => {
    const next = mount(cropped('abacus-0', 800))
    next(cropped('abacus-1', 1000), raw('desk-1', 1200))

    expect(shownSrc()).toBe(src('abacus-1'))
    expect(readSrcs()).toEqual([src('abacus-1')])
    expect(sentData().length).toBeGreaterThan(0)
    expect(sentData()).not.toContain('desk-1')
    // The boundary-training capture still gets the raw frame and its corners
    expect(h.maybeCapture).toHaveBeenCalledWith('desk-1', corners, 640, 480)
  })

  it('with only raw frames, shows the desk but reads and broadcasts nothing', () => {
    const next = mount(raw('desk-0', 800))
    next(raw('desk-1', 1000))

    expect(shownSrc()).toBe(src('desk-1'))
    expect(h.processPhoneFrame).not.toHaveBeenCalled()
    expect(h.emitVisionFrame).not.toHaveBeenCalled()
    expect(h.visionSourceRef.current).toBeNull()
    expect(h.maybeCapture).toHaveBeenCalledWith('desk-1', corners, 640, 480)
  })

  it('points the column-picture source at the abacus image', () => {
    const next = mount(cropped('abacus-0', 800))
    next(cropped('abacus-1', 1000))

    expect(h.visionSourceRef.current).toEqual({
      type: 'image',
      element: shownImg(),
      trainable: true,
    })
  })

  it("a frame cut at the frame finder's corners is read but never a training picture", () => {
    const next = mount({ ...cropped('abacus-0', 800), cutBy: 'finder' })
    next({ ...cropped('abacus-1', 1000), cutBy: 'finder' })

    expect(shownSrc()).toBe(src('abacus-1'))
    expect(readSrcs()).toEqual([src('abacus-1')])
    expect(h.visionSourceRef.current).toEqual({
      type: 'image',
      element: shownImg(),
      trainable: false,
    })
    // and back to a training picture once the markers cut it again
    next(cropped('abacus-2', 1200))
    expect(h.visionSourceRef.current).toEqual({
      type: 'image',
      element: shownImg(),
      trainable: true,
    })
  })

  it('a raw frame after a fresh cropped one keeps the same frame and reads nothing new', () => {
    const next = mount(cropped('abacus-0', 800))
    next(cropped('abacus-1', 1000))
    const abacusFrame = h.remote.latestAbacusFrame
    expect(readSrcs()).toEqual([src('abacus-1')])

    next(raw('desk-1', 1200))
    expect(h.remote.latestAbacusFrame).toBe(abacusFrame)

    expect(shownSrc()).toBe(src('abacus-1'))
    expect(readSrcs()).toEqual([src('abacus-1')])
  })

  it('goes back to the desk when only raw frames arrive past the threshold, and to the abacus when cropping resumes', () => {
    const next = mount(cropped('abacus-0', 800))
    next(cropped('abacus-1', 1000))
    expect(shownSrc()).toBe(src('abacus-1'))
    expect(h.visionSourceRef.current).not.toBeNull()

    // The phone stops cropping: raw frames every 200 ms
    for (let t = 1200; t <= 1000 + ABACUS_FRAME_MAX_LAG_MS; t += 200) {
      next(raw(`desk-${t}`, t))
      expect(shownSrc()).toBe(src('abacus-1'))
    }
    h.emitVisionFrame.mockClear()
    h.processPhoneFrame.mockClear()

    next(raw('desk-late', 1000 + ABACUS_FRAME_MAX_LAG_MS + 200))

    expect(shownSrc()).toBe(src('desk-late'))
    expect(h.processPhoneFrame).not.toHaveBeenCalled()
    expect(h.emitVisionFrame).not.toHaveBeenCalled()
    expect(h.visionSourceRef.current).toBeNull()
    expect(h.maybeCapture).toHaveBeenLastCalledWith('desk-late', corners, 640, 480)

    // Cropping resumes
    next(cropped('abacus-2', 2400))

    expect(shownSrc()).toBe(src('abacus-2'))
    expect(readSrcs()).toEqual([src('abacus-2')])
    expect(sentData()).toContain('abacus-2')
    expect(h.visionSourceRef.current).toEqual({
      type: 'image',
      element: shownImg(),
      trainable: true,
    })
  })
})

describe('DockedVisionFeed: frames cut on the slots (Gitea #68)', () => {
  let clock = 2_000_000

  beforeEach(() => {
    vi.clearAllMocks()
    latestCropped = null
    phoneFrameCuts()
    h.visionSourceRef.current = null
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true)
    vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(100)
    vi.spyOn(performance, 'now').mockImplementation(() => {
      clock += 1000
      return clock
    })
    vi.stubGlobal('requestAnimationFrame', vi.fn())
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  const chip = () => document.querySelector('[data-element="column-count"]')

  it("reads a counted frame at the phone's count and says it was counted", () => {
    const next = mount(cropped('abacus-0', 800))
    next({ ...cropped('abacus-1', 1000), columns: 7, columnsBy: 'counted' })

    expect(h.processPhoneFrame).toHaveBeenCalledTimes(1)
    const [img, frame, setting] = h.processPhoneFrame.mock.calls[0]
    expect((img as HTMLImageElement).src).toBe(src('abacus-1'))
    expect(frame).toMatchObject({ columns: 7, columnsBy: 'counted' })
    expect(setting).toBe(5)
    expect(chip()?.textContent).toBe('7 cols · counted')
    expect(chip()?.getAttribute('data-columns-by')).toBe('counted')
    // Training pictures are cut the same way as the frame is read
    expect(h.visionSourceRef.current).toEqual({
      type: 'image',
      element: shownImg(),
      trainable: true,
      columns: 7,
      columnsBy: 'counted',
    })
  })

  it('reads a frame without a count (an older phone page) at the setting, as before, and shows no count', () => {
    const next = mount(cropped('abacus-0', 800))
    next(cropped('abacus-1', 1000))

    expect(readSrcs()).toEqual([src('abacus-1')])
    expect(h.processPhoneFrame.mock.calls[0][1].columns).toBeUndefined()
    expect(chip()).toBeNull()
    expect(h.visionSourceRef.current).toEqual({
      type: 'image',
      element: shownImg(),
      trainable: true,
    })
  })

  it("a counted frame cut at the finder's corners is still never a training picture", () => {
    const next = mount(cropped('abacus-0', 800))
    next({ ...cropped('abacus-1', 1000), cutBy: 'finder', columns: 12, columnsBy: 'counted' })

    expect(chip()?.textContent).toBe('12 cols · counted')
    expect(h.visionSourceRef.current).toMatchObject({ trainable: false, columns: 12 })
  })

  it('takes the count away again when the phone sends frames without one', () => {
    const next = mount(cropped('abacus-0', 800))
    next({ ...cropped('abacus-1', 1000), columns: 7, columnsBy: 'counted' })
    expect(chip()?.textContent).toBe('7 cols · counted')
    next(cropped('abacus-2', 1200))
    expect(chip()).toBeNull()
  })
})
