/**
 * When the laptop reads the phone's crops as numbers, in both places that do:
 * practice's docked feed and the camera setup screen. The frame hook, the
 * stability hook and both components are real; the socket, the classifier
 * and the picture decoding are fakes. A crop's fake picture is its number.
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { useLayoutEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  socket: { id: 'laptop', on: vi.fn(), off: vi.fn(), emit: vi.fn(), disconnect: vi.fn() },
  /** Each classifier read, so a test can hold one open */
  hold: false,
  release: [] as ((failed?: boolean) => void)[],
  decoded: true,
  processImageFrame: vi.fn(),
  accepted: vi.fn(),
  noop: () => {},
  visionSourceRef: { current: null },
  source: 'phone',
  video: null as unknown as HTMLVideoElement,
  localCalibration: {},
  processVideoFrame: vi.fn(),
}))

vi.mock('socket.io-client', () => ({ io: () => h.socket }))
vi.mock('@/contexts/MyAbacusContext', () => ({
  useMyAbacus: () => ({
    visionConfig: {
      enabled: true,
      activeCameraSource: h.source,
      remoteCameraSessionId: 'camera-session',
      cameraDeviceId: 'desk-camera',
      calibration: h.source === 'local' ? h.localCalibration : null,
      showMirrorMode: false,
    },
    setDockedValue: h.noop,
    setVisionEnabled: h.noop,
    setVisionCalibration: h.noop,
    setVisionCameraSource: h.noop,
    setVisionMirrorMode: h.noop,
    openVisionSetup: h.noop,
    emitVisionFrame: h.noop,
    visionSourceRef: h.visionSourceRef,
  }),
}))
vi.mock('@/hooks/usePassiveBoundaryCapture', () => ({
  usePassiveBoundaryCapture: () => ({ maybeCapture: h.noop }),
}))
vi.mock('@/hooks/useMarkerDetection', () => ({
  useMarkerDetection: () => ({ markersFound: 0 }),
}))
const classifyColumns = (columns: { digit: number }[]) => {
  const digits = columns.map((c) => c.digit)
  const result = { digits, confidences: digits.map(() => 0.95) }
  if (!h.hold) return Promise.resolve(result)
  return new Promise((resolve) => h.release.push((failed) => resolve(failed ? null : result)))
}
vi.mock('@/hooks/useColumnClassifier', () => ({
  // A new object each render with stable functions, like the real hook
  useColumnClassifier: () => ({ isModelLoaded: true, preload: h.noop, classifyColumns }),
}))
vi.mock('@/lib/vision/frameProcessor', () => ({
  processImageFrame: h.processImageFrame,
  // The phone's crops here carry no column count: read at the setting through
  // processImageFrame, as the real processPhoneFrame does (Gitea #68)
  processPhoneFrame: (image: HTMLImageElement, _frame: unknown, setting: number) => ({
    columns: h.processImageFrame(image, null, setting),
    count: setting,
    by: 'setting',
  }),
  processVideoFrame: h.processVideoFrame,
  digitsToNumber: (digits: number[]) => Number(digits.join('')),
}))
vi.mock('@/lib/vision/beadDetector', () => ({
  analyzeColumns: (columns: { digit: number }[]) =>
    columns.map((c) => ({ digit: c.digit, confidence: 1, earthActiveCount: 0 })),
  analysesToDigits: (analyses: { digit: number }[]) => ({
    digits: analyses.map((a) => a.digit),
    minConfidence: 0.95,
  }),
}))
vi.mock('@/lib/vision/perspectiveTransform', () => ({
  isOpenCVReady: () => true,
  loadOpenCV: () => Promise.resolve(),
  rectifyQuadrilateral: () => true,
}))
vi.mock('@/hooks/useAbacusVision', () => {
  const vision = {
    availableDevices: [],
    markerDetection: { markersFound: 0, allMarkersFound: false },
    calibrationGrid: null,
    cameraError: null,
    videoStream: null,
    selectedDeviceId: null,
    enable: () => {},
    disable: () => {},
    setCalibrationMode: () => {},
  }
  return { useAbacusVision: () => vision }
})
vi.mock('@soroban/abacus-react', () => ({ AbacusReact: () => null }))
vi.mock('../VisionCameraFeed', () => ({
  VisionCameraFeed: ({ videoRef }: { videoRef?: (el: HTMLVideoElement) => void }) => {
    useLayoutEffect(() => videoRef?.(h.video))
    return null
  },
}))
vi.mock('../RemoteCameraQRCode', () => ({ RemoteCameraQRCode: () => null }))
vi.mock('../CalibrationQuadEditor', () => ({ CalibrationQuadEditor: () => null }))
vi.mock('../VisionStatusIndicator', () => ({ VisionStatusIndicator: () => null }))

import { AbacusVisionBridge } from '../AbacusVisionBridge'
import { DockedVisionFeed } from '../DockedVisionFeed'

const corners = {
  topLeft: { x: 12, y: 8 },
  topRight: { x: 310, y: 20 },
  bottomLeft: { x: 5, y: 270 },
  bottomRight: { x: 330, y: 255 },
}

let time: number
const crop = (value: number) => ({
  imageData: String(value),
  timestamp: (time += 100),
  mode: 'cropped',
})
const desk = (detectedCorners: typeof corners | null) => ({
  imageData: 'desk',
  timestamp: (time += 20),
  mode: 'raw',
  videoDimensions: { width: 640, height: 360 },
  detectedCorners,
})
const markerLost = () => desk(null)
/** Desk frames until the laptop drops its last crop and shows the desk */
const longPause = () => {
  time += 1500
  return markerLost()
}
const training = () => desk(corners)

function emitToLaptop(event: string, data: unknown) {
  const calls = h.socket.on.mock.calls.filter(([name]) => name === event)
  calls[calls.length - 1][1](data)
}

/** Frames given together arrive before React renders any of them */
async function send(...frames: unknown[]) {
  // Past any rate limit, so only read-once can limit the reads
  clock += 1000
  await act(async () => {
    for (const frame of frames) emitToLaptop('remote-camera:frame', frame)
  })
}
const reads = () => h.processImageFrame.mock.calls.length
const acceptedValues = () => h.accepted.mock.calls.map(([value]) => value)

const places = [
  {
    name: 'docked feed',
    ui: (columnCount: number) => (
      <DockedVisionFeed columnCount={columnCount} onValueDetected={(v) => h.accepted(v)} />
    ),
  },
  {
    name: 'setup screen',
    ui: (columnCount: number) => (
      <AbacusVisionBridge
        columnCount={columnCount}
        onValueDetected={(v) => h.accepted(v)}
        onClose={h.noop}
        initialCameraSource="phone"
      />
    ),
  },
]
const cases = places.flatMap((place) =>
  [
    { columnCount: 3, value: 572 },
    { columnCount: 6, value: 918364 },
    { columnCount: 11, value: 40718293655 },
  ].map((c) => ({ ...place, ...c }))
)

let clock: number

async function open(ui: React.ReactElement) {
  const view = render(ui)
  await act(async () => {
    emitToLaptop('remote-camera:connected', { phoneConnected: true })
  })
  return view
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'log').mockImplementation(() => {})
  time = 1_000_000
  clock = 10_000
  h.hold = false
  h.release = []
  h.decoded = true
  h.source = 'phone'
  localStorage.setItem('remote-camera-session-id', 'camera-session')
  h.processImageFrame.mockImplementation((img: HTMLImageElement, _grid, columnCount: number) =>
    img.src
      .split('base64,')[1]
      .padStart(columnCount, '0')
      .split('')
      .map((digit) => ({ digit: Number(digit) }))
  )
  vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockImplementation(() => h.decoded)
  vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(300)
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  vi.stubGlobal('requestAnimationFrame', vi.fn())
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe.each(cases)('$name, $columnCount columns', ({ ui, columnCount, value }) => {
  it('reads one crop once, however many raw frames and renders follow', async () => {
    const view = await open(ui(columnCount))
    await send(crop(value))
    for (let i = 0; i < 6; i++) {
      await send(training())
      await act(async () => view.rerender(ui(columnCount)))
    }
    for (let i = 0; i < 6; i++) await send(markerLost())
    expect(reads()).toBe(1)
    expect(acceptedValues()).toEqual([])
  })

  it('accepts a number after three separate crops, with training frames between', async () => {
    await open(ui(columnCount))
    await send(crop(value))
    await send(training())
    await send(crop(value))
    await send(training())
    expect(acceptedValues()).toEqual([])
    await send(crop(value))
    expect(reads()).toBe(3)
    expect(acceptedValues()).toEqual([value])
  })

  it('keeps counting through raw frames without corners', async () => {
    await open(ui(columnCount))
    for (let i = 0; i < 3; i++) {
      expect(acceptedValues()).toEqual([])
      await send(markerLost())
      await send(crop(value))
      await send(markerLost(), training())
    }
    expect(reads()).toBe(3)
    expect(acceptedValues()).toEqual([value])
  })

  it('does not report an accepted number again after a pause', async () => {
    const view = await open(ui(columnCount))
    for (let i = 0; i < 3; i++) await send(crop(value))
    expect(acceptedValues()).toEqual([value])

    await send(markerLost())
    await send(longPause())
    expect(screen.getByAltText<HTMLImageElement>(/camera view/).src).toContain('desk')
    await act(async () => view.rerender(ui(columnCount)))
    for (let i = 0; i < 4; i++) await send(crop(value))
    expect(reads()).toBe(7)
    expect(acceptedValues()).toEqual([value])
  })

  it('reads a crop when its picture finishes decoding', async () => {
    await open(ui(columnCount))
    h.decoded = false
    await send(crop(value))
    expect(reads()).toBe(0)
    h.decoded = true
    const img = screen.getByAltText(/camera view/)
    await act(async () => {
      fireEvent.load(img)
    })
    await act(async () => {
      fireEvent.load(img)
    })
    expect(reads()).toBe(1)
  })
})

describe('docked feed', () => {
  it.each([
    { columnCount: 2, value: 64 },
    { columnCount: 8, value: 70935128 },
  ])('accepts the number from crops alone ($columnCount columns)', async ({
    columnCount,
    value,
  }) => {
    await open(places[0].ui(columnCount))
    for (let i = 0; i < 3; i++) await send(crop(value))
    expect(acceptedValues()).toEqual([value])
  })
})

describe('docked feed: a read still running', () => {
  it.each([
    { columnCount: 4, value: 6038 },
    { columnCount: 9, value: 271604935 },
  ])('is followed by a read of the crop that arrived meanwhile ($columnCount columns)', async ({
    columnCount,
    value,
  }) => {
    await open(places[0].ui(columnCount))
    h.hold = true
    await send(crop(value))
    await send(crop(value))
    expect(reads()).toBe(1)
    h.hold = false
    await act(async () => h.release[0]())
    expect(reads()).toBe(2)
  })

  it('does not block later reads when it finds nothing', async () => {
    await open(places[0].ui(6))
    h.hold = true
    await send(crop(918364))
    h.hold = false
    await act(async () => h.release[0](true))
    for (let i = 0; i < 3; i++) await send(crop(918364))
    expect(reads()).toBe(4)
    expect(acceptedValues()).toEqual([918364])
  })
})

describe('docked feed: the local camera', () => {
  it.each([
    { columnCount: 3, value: 572 },
    { columnCount: 8, value: 70935128 },
  ])('reads as usual while a phone still streams ($columnCount columns)', async ({
    columnCount,
    value,
  }) => {
    h.source = 'local'
    const track = { stop: h.noop }
    vi.stubGlobal('navigator', {
      ...navigator,
      mediaDevices: { getUserMedia: async () => ({ getTracks: () => [track] }) },
    })
    h.video = document.createElement('video')
    Object.defineProperty(h.video, 'readyState', { value: 4 })
    Object.defineProperty(h.video, 'srcObject', { value: null, writable: true })
    h.processVideoFrame.mockImplementation(() =>
      String(value)
        .split('')
        .map((digit) => ({ digit: Number(digit) }))
    )
    // Each video frame runs the waiting callbacks once
    let callbacks: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => callbacks.push(cb))
    const videoFrame = () =>
      act(async () => {
        const due = callbacks
        callbacks = []
        clock += 200
        for (const cb of due) cb(clock)
      })

    await open(places[0].ui(columnCount))
    for (let i = 0; i < 5; i++) {
      await send(crop(1), markerLost())
      await videoFrame()
    }
    expect(h.processVideoFrame.mock.calls.length).toBeGreaterThanOrEqual(3)
    expect(reads()).toBe(0)
    expect(acceptedValues()).toEqual([value])
  })
})

describe('manual calibration', () => {
  it.each([
    { columnCount: 2, value: 64 },
    { columnCount: 7, value: 3150927 },
  ])('setup screen: raw frames without corners change nothing ($columnCount columns)', async ({
    columnCount,
    value,
  }) => {
    const { container } = await open(places[1].ui(columnCount))
    const click = async (el: Element | null) => {
      expect(el).not.toBeNull()
      await act(async () => {
        fireEvent.click(el as Element)
      })
    }
    await send(training())
    await click(container.querySelector('[data-element="crop-settings-header"]'))
    await click(screen.getByText('Set crop manually instead'))
    await click(container.querySelector('[data-action="complete-calibration"]'))
    expect(h.socket.emit).toHaveBeenCalledWith(
      'remote-camera:set-calibration',
      expect.objectContaining({ columnCount })
    )
    h.processImageFrame.mockClear()

    await send(crop(value))
    await send(crop(value))
    // Batched with the next crop, so the desk itself is never read
    await send(markerLost(), crop(value))
    expect(reads()).toBe(3)
    expect(acceptedValues()).toEqual([value])
  })
})
