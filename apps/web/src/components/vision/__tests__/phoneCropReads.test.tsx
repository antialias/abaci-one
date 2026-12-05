/**
 * When the laptop reads the phone's crops as numbers, in both places that do:
 * practice's docked feed and the camera setup screen. The frame hook, the
 * stability hook and both components are real; the socket, the classifier
 * and the picture decoding are fakes. A crop's fake picture is its number.
 *
 * This computer's own camera gives crops of the same shape (useLocalAbacusFrames, a fake here
 * that the test feeds), read through the same path.
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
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
  source: 'phone',
  /** Feeds a crop to the fake local-camera hook */
  localSends: null as null | ((frame: unknown) => void),
  /** The streams the fake local-camera hook was given */
  localStreams: [] as unknown[],
  emitVisionFrame: vi.fn(),
  /** Whether the trained column reader is loaded */
  modelLoaded: true,
  setVisionEnabled: vi.fn(),
  setVisionRemoteSession: vi.fn(),
}))

vi.mock('socket.io-client', () => ({ io: () => h.socket }))
vi.mock('@/contexts/MyAbacusContext', () => ({
  useMyAbacus: () => ({
    visionConfig: {
      enabled: true,
      activeCameraSource: h.source,
      remoteCameraSessionId: 'camera-session',
      cameraDeviceId: 'desk-camera',
      showMirrorMode: false,
    },
    setDockedValue: h.noop,
    setVisionEnabled: h.setVisionEnabled,
    setVisionRemoteSession: h.setVisionRemoteSession,
    setVisionCameraSource: h.noop,
    setVisionMirrorMode: h.noop,
    openVisionSetup: h.noop,
    emitVisionFrame: h.emitVisionFrame,
  }),
}))
vi.mock('@/hooks/useLocalAbacusFrames', async () => {
  const { useEffect, useState } = await import('react')
  return {
    useLocalAbacusFrames: (stream: MediaStream | null) => {
      const [frame, setFrame] = useState<unknown>(null)
      useEffect(() => {
        h.localStreams.push(stream)
        h.localSends = setFrame
      }, [stream])
      return {
        connected: stream !== null,
        latestFrame: stream ? frame : null,
        latestAbacusFrame: stream ? frame : null,
        pipeline: stream ? { pipeline: 'worker', reason: 'test' } : null,
        trial: stream ? 'desk-1' : null,
      }
    },
  }
})
vi.mock('@/hooks/useDeskViewCamera', () => {
  const camera = {
    isLoading: false,
    error: null,
    videoStream: null,
    currentDevice: null,
    availableDevices: [],
    isDeskViewDetected: false,
    facingMode: 'environment',
    isTorchOn: false,
    isTorchAvailable: false,
    requestCamera: async () => {},
    stopCamera: () => {},
    enumerateDevices: async () => [],
    flipCamera: async () => {},
    toggleTorch: async () => {},
  }
  return { useDeskViewCamera: () => camera }
})
const classifyColumns = (columns: { digit: number }[]) => {
  const digits = columns.map((c) => c.digit)
  const result = { digits, confidences: digits.map(() => 0.95) }
  if (!h.hold) return Promise.resolve(result)
  return new Promise((resolve) => h.release.push((failed) => resolve(failed ? null : result)))
}
vi.mock('@/hooks/useColumnClassifier', () => ({
  // A new object each render with stable functions, like the real hook
  useColumnClassifier: () => ({ isModelLoaded: h.modelLoaded, preload: h.noop, classifyColumns }),
}))
vi.mock('@/lib/vision/frameProcessor', () => ({
  processImageFrame: h.processImageFrame,
  // A crop is cut at the column count it carries (the phone's counter's), else at the setting,
  // through processImageFrame, as the real processPhoneFrame does (Gitea #68)
  processPhoneFrame: (image: HTMLImageElement, frame: { columns?: number }, setting: number) => ({
    columns: h.processImageFrame(image, null, frame.columns ?? setting),
    count: frame.columns ?? setting,
    by: frame.columns === undefined ? 'setting' : 'counted',
  }),
  digitsToNumber: (digits: number[]) => Number(digits.join('')),
}))
vi.mock('@soroban/abacus-react', () => ({ AbacusReact: () => null }))
vi.mock('../VisionCameraFeed', () => ({ VisionCameraFeed: () => null }))
vi.mock('../RemoteCameraQRCode', () => ({ RemoteCameraQRCode: () => null }))
vi.mock('../VisionStatusIndicator', () => ({ VisionStatusIndicator: () => null }))

import { AbacusVisionBridge } from '../AbacusVisionBridge'
import { DockedVisionFeed } from '../DockedVisionFeed'

let time: number
/** A crop with its columns counted by the phone (the docked feed reads only those) */
const crop = (value: number) => ({
  imageData: String(value),
  timestamp: (time += 100),
  mode: 'cropped',
  columns: Math.max(3, String(value).length),
  columnsBy: 'counted',
})
/** The whole desk, as the phone sends while it has no frame to cut at */
const desk = () => ({
  imageData: 'desk',
  timestamp: (time += 20),
  mode: 'raw',
  videoDimensions: { width: 640, height: 360 },
  detectedCorners: null,
})
/** Desk frames until the laptop drops its last crop and shows the desk */
const longPause = () => {
  time += 1500
  return desk()
}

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
  h.localSends = null
  h.localStreams = []
  h.modelLoaded = true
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
      await send(desk())
      await act(async () => view.rerender(ui(columnCount)))
    }
    for (let i = 0; i < 6; i++) await send(desk())
    expect(reads()).toBe(1)
    expect(acceptedValues()).toEqual([])
  })

  it('accepts a number after three separate crops, with desk frames between', async () => {
    await open(ui(columnCount))
    await send(crop(value))
    await send(desk())
    await send(crop(value))
    await send(desk())
    expect(acceptedValues()).toEqual([])
    await send(crop(value))
    expect(reads()).toBe(3)
    expect(acceptedValues()).toEqual([value])
  })

  it('keeps counting through desk frames', async () => {
    await open(ui(columnCount))
    for (let i = 0; i < 3; i++) {
      expect(acceptedValues()).toEqual([])
      await send(desk())
      await send(crop(value))
      await send(desk(), desk())
    }
    expect(reads()).toBe(3)
    expect(acceptedValues()).toEqual([value])
  })

  it('does not report an accepted number again after a pause', async () => {
    const view = await open(ui(columnCount))
    for (let i = 0; i < 3; i++) await send(crop(value))
    expect(acceptedValues()).toEqual([value])

    await send(desk())
    await send(longPause())
    expect(screen.getByAltText<HTMLImageElement>(/camera view/i).src).toContain('desk')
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
    const img = screen.getByAltText(/camera view/i)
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
  ])("reads the desk camera's crops as it reads the phone's, while a phone still streams ($columnCount columns)", async ({
    columnCount,
    value,
  }) => {
    h.source = 'local'
    const track = { stop: h.noop }
    const stream = { getTracks: () => [track] }
    vi.stubGlobal('navigator', {
      ...navigator,
      mediaDevices: { getUserMedia: async () => stream },
      // Granted before: the desk camera starts by itself
      permissions: { query: async () => ({ state: 'granted' }) },
    })

    await open(places[0].ui(columnCount))
    // The camera's stream goes to the local frames, as it opens
    expect(h.localStreams.at(-1)).toBe(stream)
    for (let i = 0; i < 3; i++) {
      // The phone's crops are not this camera's: never read
      await send(crop(1), desk())
      clock += 1000
      await act(async () => {
        h.localSends!(crop(value))
      })
    }
    expect(reads()).toBe(3)
    expect(acceptedValues()).toEqual([value])
    // Observers are told the frames are the desk camera's, and where its pipeline ran
    expect(h.emitVisionFrame).toHaveBeenCalledWith(
      expect.objectContaining({ imageData: String(value), source: 'desk', pipeline: 'worker' })
    )
  })
})

describe('docked feed: the desk camera after a page load', () => {
  it.each([
    'prompt',
    'denied',
    'unsupported',
  ])('with permission %s, asks for the camera only after a tap', async (state) => {
    h.source = 'local'
    const getUserMedia = vi.fn(async () => ({ getTracks: () => [] }))
    vi.stubGlobal('navigator', {
      ...navigator,
      mediaDevices: { getUserMedia },
      permissions: state === 'unsupported' ? undefined : { query: async () => ({ state }) },
    })
    await open(places[0].ui(4))
    await act(async () => {})
    expect(getUserMedia).not.toHaveBeenCalled()
    const start = document.querySelector('[data-action="start-desk-camera"]')
    expect(start).not.toBeNull()
    expect(
      document
        .querySelector('[data-component="docked-vision-feed"]')
        ?.getAttribute('data-kid-state')
    ).toBe('tap')

    await act(async () => {
      fireEvent.click(start!)
    })
    expect(getUserMedia).toHaveBeenCalledTimes(1)
  })
})

describe('setup screen without a trained reader', () => {
  it('reads nothing', async () => {
    h.modelLoaded = false
    await open(places[1].ui(3))
    for (let i = 0; i < 3; i++) await send(crop(572))
    expect(reads()).toBe(0)
    expect(acceptedValues()).toEqual([])
  })
})

describe('docked feed: a pairing that is gone', () => {
  it('forgets the session when the server says it is invalid or expired', async () => {
    await open(places[0].ui(4))
    await act(async () => {
      emitToLaptop('remote-camera:error', { error: 'Invalid or expired session' })
    })
    // Setup is then incomplete: the dock goes away and the on-screen abacus comes back
    expect(h.setVisionRemoteSession).toHaveBeenCalledWith(null)
    expect(h.setVisionEnabled).not.toHaveBeenCalled()
  })

  it('keeps the session on any other error', async () => {
    await open(places[0].ui(4))
    await act(async () => {
      emitToLaptop('remote-camera:error', { error: 'Failed to subscribe' })
    })
    expect(h.setVisionRemoteSession).not.toHaveBeenCalled()
  })
})

describe('docked feed: a remembered desk camera that is gone', () => {
  function deskCamera(error: { name: string }) {
    h.source = 'local'
    const getUserMedia = vi.fn(async () => {
      throw Object.assign(new Error(error.name), error)
    })
    vi.stubGlobal('navigator', {
      ...navigator,
      mediaDevices: { getUserMedia },
      permissions: { query: async () => ({ state: 'granted' }) },
    })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    return getUserMedia
  }

  it.each([
    'NotFoundError',
    'OverconstrainedError',
  ])('turns vision off on %s, so the kid gets the abacus back', async (name) => {
    const getUserMedia = deskCamera({ name })
    await open(places[0].ui(4))
    await act(async () => {})
    expect(getUserMedia).toHaveBeenCalledTimes(1)
    expect(h.setVisionEnabled).toHaveBeenCalledWith(false)
  })

  it('leaves vision on for a camera that is there but busy, and shows the no-camera picture', async () => {
    deskCamera({ name: 'NotReadableError' })
    await open(places[0].ui(4))
    await act(async () => {})
    expect(h.setVisionEnabled).not.toHaveBeenCalled()
    const feed = document.querySelector('[data-component="docked-vision-feed"]')
    expect(feed?.getAttribute('data-kid-state')).toBe('no-camera')
    expect(feed?.querySelector('[data-kid-state="no-camera"][role="img"]')).not.toBeNull()
  })
})
