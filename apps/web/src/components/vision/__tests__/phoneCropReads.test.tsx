/**
 * When the laptop reads the phone's crops as numbers, in both places that do:
 * practice's docked feed and the camera setup screen. The frame hook, the
 * stability hook and both components are real; the socket, the classifier
 * and the picture decoding are fakes. A crop's fake picture is its number.
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  socket: { id: 'laptop', on: vi.fn(), off: vi.fn(), emit: vi.fn(), disconnect: vi.fn() },
  /** Each classifier read, so a test can hold one open */
  hold: false,
  release: [] as (() => void)[],
  decoded: true,
  processImageFrame: vi.fn(),
  accepted: vi.fn(),
  noop: () => {},
  visionSourceRef: { current: null },
}))

vi.mock('socket.io-client', () => ({ io: () => h.socket }))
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
  return new Promise((resolve) => h.release.push(() => resolve(result)))
}
vi.mock('@/hooks/useColumnClassifier', () => ({
  // A new object each render with stable functions, like the real hook
  useColumnClassifier: () => ({ isModelLoaded: true, preload: h.noop, classifyColumns }),
}))
vi.mock('@/lib/vision/frameProcessor', () => ({
  processImageFrame: h.processImageFrame,
  processVideoFrame: () => [],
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
vi.mock('../VisionCameraFeed', () => ({ VisionCameraFeed: () => null }))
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

  it('does not combine reads from before and after a marker loss', async () => {
    await open(ui(columnCount))
    await send(crop(value))
    await send(crop(value))
    await send(markerLost())
    await send(crop(value))
    expect(acceptedValues()).toEqual([])
    await send(crop(value))
    expect(acceptedValues()).toEqual([])
    await send(crop(value))
    expect(acceptedValues()).toEqual([value])
  })

  it('notices a loss even when React never renders its frame', async () => {
    await open(ui(columnCount))
    await send(crop(value))
    await send(crop(value))
    await send(markerLost(), training(), crop(value))
    expect(reads()).toBe(3)
    expect(acceptedValues()).toEqual([])
  })

  it('does not read a crop first rendered after the loss that followed it', async () => {
    await open(ui(columnCount))
    await send(crop(value), markerLost())
    await send(crop(value))
    await send(crop(value))
    expect(reads()).toBe(2)
    expect(acceptedValues()).toEqual([])
  })

  it('accepts the same number again after a loss, only after three fresh crops', async () => {
    const view = await open(ui(columnCount))
    for (let i = 0; i < 3; i++) await send(crop(value))
    expect(acceptedValues()).toEqual([value])

    await send(markerLost())
    await act(async () => view.rerender(ui(columnCount)))
    await send(crop(value))
    await send(crop(value))
    expect(acceptedValues()).toEqual([value])
    await send(crop(value))
    expect(acceptedValues()).toEqual([value, value])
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

describe('docked feed: a read still running', () => {
  it.each([
    { columnCount: 4, value: 6038 },
    { columnCount: 9, value: 271604935 },
  ])('when a marker is lost is ignored ($columnCount columns)', async ({ columnCount, value }) => {
    await open(places[0].ui(columnCount))
    await send(crop(value))
    await send(crop(value))
    h.hold = true
    await send(crop(value))
    await send(markerLost())
    h.hold = false
    await act(async () => h.release[0]())
    expect(acceptedValues()).toEqual([])

    await send(crop(value))
    await send(crop(value))
    expect(acceptedValues()).toEqual([])
    await send(crop(value))
    expect(acceptedValues()).toEqual([value])
  })

  it('is followed by a read of the crop that arrived meanwhile', async () => {
    await open(places[0].ui(5))
    h.hold = true
    await send(crop(81402))
    await send(crop(81402))
    expect(reads()).toBe(1)
    h.hold = false
    await act(async () => h.release[0]())
    expect(reads()).toBe(2)
  })
})

describe('manual calibration', () => {
  it.each([
    { columnCount: 2, value: 64 },
    { columnCount: 7, value: 3150927 },
  ])('setup screen: a raw frame without corners resets nothing ($columnCount columns)', async ({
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

  it.each([
    { columnCount: 2, value: 64 },
    { columnCount: 8, value: 70935128 },
  ])('docked feed: accepts the number from crops alone ($columnCount columns)', async ({
    columnCount,
    value,
  }) => {
    await open(places[0].ui(columnCount))
    for (let i = 0; i < 3; i++) await send(crop(value))
    expect(acceptedValues()).toEqual([value])
  })
})
