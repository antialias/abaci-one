/**
 * What the phone's camera page sends and draws, with the real
 * useRemoteCameraPhone and the real frame-finder hold. The camera, frame
 * finder, column counter, cutter and socket are fakes; step() plays one
 * video frame and lets the look and the finder's run finish. The pipeline
 * client is a fake that says it chose the worker and looks in the page.
 */
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RETRY_AFTER_FAILURE_MS } from '@/lib/vision/activeModel'
import type { CalibrationGrid, QuadCorners } from '@/types/vision'

const h = vi.hoisted(() => ({
  socket: {
    id: 'phone',
    on: vi.fn(),
    off: vi.fn(),
    emit: vi.fn(),
    disconnect: vi.fn(),
  },
  stream: { getVideoTracks: () => [] } as object,
  noop: () => {},
  /** The camera hook's state (each test may change it) */
  camera: { isLoading: false, error: null as string | null, isPermissionDenied: false },
  startCamera: vi.fn(),
  video: null as unknown as HTMLVideoElement,
  /** Where the finder places the abacus in the current frame, or null for none in view */
  visible: null as unknown,
  grid: null as unknown,
  findRuns: 0,
  /** While set, a finder run waits for it */
  finderGate: null as Promise<void> | null,
  /** Frames read back from the video */
  grabs: 0,
  /** While true, the fake client's looks wait until it is closed */
  holdLooks: false,
  /** While true, the fake client answers as a worker whose finder is out: nothing, no due time */
  fakeWorker: false,
  workerLooks: 0,
  /** This many looks fail first */
  failLooks: 0,
  onWake: undefined as undefined | (() => void),
  /** The plain 300 × 400 cut, and the slot canvas */
  cutQuad: vi.fn(),
  cutSlotCanvas: vi.fn(),
  /** What each ask of the column counter's loader gives, in turn (null: none, or it failed) */
  counterLoads: [] as unknown[],
  counterAsks: 0,
  runCounter: vi.fn(),
  /** The fake pipeline client: where it says the look runs, its fallback hook, its closes */
  choice: { pipeline: 'worker', reason: 'ready' } as {
    pipeline: 'worker' | 'page'
    reason: string
  },
  onFallback: undefined as undefined | ((c: { pipeline: 'page'; reason: string }) => void),
  clients: 0,
  closes: 0,
  /** The trial log's lines */
  logLines: [] as Record<string, unknown>[],
}))

vi.mock('next/navigation', () => ({ useParams: () => ({ sessionId: 'camera-session' }) }))
vi.mock('socket.io-client', () => ({ io: () => h.socket }))
vi.mock('@/hooks/usePhoneCamera', () => ({
  usePhoneCamera: () => ({
    isLoading: h.camera.isLoading,
    error: h.camera.error,
    isPermissionDenied: h.camera.isPermissionDenied,
    stream: h.stream,
    facingMode: 'environment',
    isTorchOn: false,
    isTorchAvailable: false,
    availableDevices: [],
    start: h.startCamera,
    stop: h.noop,
    flipCamera: h.noop,
    toggleTorch: h.noop,
    setTorch: h.noop,
  }),
}))
vi.mock('@/lib/vision/phoneCut', () => ({
  cutQuad: h.cutQuad,
  cutSlotCanvas: h.cutSlotCanvas,
}))
vi.mock('@/lib/vision/frameFinderNets', () => {
  const finder = { id: 'finder-test', threshold: 0.5, nets: {} }
  return {
    loadFrameFinder: async () => finder,
    runFrameFinder: async () => {
      h.findRuns += 1
      if (h.finderGate) await h.finderGate
      const c = h.visible as QuadCorners | null
      return {
        finder,
        found: c ? { corners: c, first: c, here: 0.99 } : { corners: A, first: A, here: 0.01 },
      }
    },
  }
})
vi.mock('@/lib/vision/phonePipelineClient', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/vision/phonePipelineClient')>()
  return {
    ...real,
    createPhonePipelineClient: (
      options: { onFallback?: typeof h.onFallback; onWake?: () => void } = {}
    ) => {
      h.clients += 1
      h.onFallback = options.onFallback
      h.onWake = options.onWake
      const page = real.createPagePhonePipeline(options.onWake)
      let waiting: ((error: Error) => void) | null = null
      return {
        chosen: Promise.resolve(h.choice),
        look: (...args: Parameters<typeof page.look>) => {
          if (h.holdLooks) {
            return new Promise<never>((_resolve, reject) => {
              waiting = reject
            })
          }
          if (h.failLooks > 0) {
            h.failLooks -= 1
            return Promise.reject(new Error('the look failed'))
          }
          if (h.fakeWorker) {
            h.workerLooks += 1
            return Promise.resolve({
              look: h.workerLooks,
              held: null,
              cut: null,
              count: null,
              frame: null,
              finderOn: true,
              finderStarted: false,
              log: [],
              nextInMs: null,
            })
          }
          return page.look(...args)
        },
        close: () => {
          h.closes += 1
          waiting?.(new Error('closed'))
        },
      }
    },
  }
})
vi.mock('@/lib/vision/trialLog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/vision/trialLog')>()),
  TRIAL_LOG_ENABLED: true,
  openTrialLog: () => ({
    line: (l: Record<string, unknown>) => h.logLines.push(l),
    frame: () => {},
    close: () => {},
  }),
  canvasToJpegBase64: async () => 'picture',
}))
vi.mock('@/lib/vision/columnCounterNets', () => ({
  loadColumnCounter: async () => {
    h.counterAsks += 1
    return h.counterLoads.length > 0 ? h.counterLoads.shift() : null
  },
  runColumnCounter: h.runCounter,
}))
vi.mock('@/components/vision/VisionCameraFeed', () => ({
  VisionCameraFeed: (props: {
    calibration: CalibrationGrid | null
    videoRef: (el: HTMLVideoElement) => void
    onVideoReady: (width: number, height: number) => void
  }) => {
    h.grid = props.calibration
    const { videoRef, onVideoReady } = props
    useEffect(() => {
      videoRef(h.video)
      onVideoReady(1280, 720)
    }, [videoRef, onVideoReady])
    return null
  },
}))

import RemoteCameraPage from '../page'

const quad = (x: number, y: number, w: number, hgt: number): QuadCorners => ({
  topLeft: { x, y },
  topRight: { x: x + w, y },
  bottomLeft: { x, y: y + hgt },
  bottomRight: { x: x + w, y: y + hgt },
})
const A = quad(110, 90, 420, 310)

let rafQueue: Map<number, FrameRequestCallback>
let clock: number

/** Let every promise started so far finish (the look, the finder's run) */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** Play one video frame `ms` after the last one: every loop runs once, then the finder's run ends */
async function step(visible: QuadCorners | null, ms = 120) {
  clock += ms
  h.visible = visible
  h.socket.emit.mockClear()
  h.cutQuad.mockClear()
  const due = [...rafQueue.values()]
  rafQueue.clear()
  await act(async () => {
    for (const cb of due) cb(clock)
    await settle()
  })
  return h.socket.emit.mock.calls
    .filter(([event]) => event === 'remote-camera:frame')
    .map(([, frame]) => frame)
}
const croppedOf = (frames: { mode: string }[]) => frames.filter((f) => f.mode === 'cropped')
const phoneState = () =>
  document.querySelector('[data-element="phone-state"]')?.getAttribute('data-phone-state')
const cropBy = () =>
  document.querySelector('[data-element="crop-status"]')?.getAttribute('data-crop-by')

function laptopSends(event: string, data: unknown) {
  const calls = h.socket.on.mock.calls.filter(([name]) => name === event)
  act(() => calls[calls.length - 1][1](data))
}

async function openPage() {
  render(<RemoteCameraPage />)
  act(() => h.socket.on.mock.calls.find(([name]) => name === 'connect')?.[1]())
  await waitFor(() => expect(screen.getByText(/^Streaming/)).toBeTruthy())
  // Let the mocked model loads settle
  await act(async () => {
    await settle()
  })
}

/** Frames until the finder has agreed with itself twice and the hold is taken */
async function findAbacus() {
  for (let i = 0; i < 4; i++) await step(A)
}

describe('remote camera page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'log').mockImplementation(() => {})
    rafQueue = new Map()
    clock = 10_000
    let nextId = 1
    h.visible = null
    h.stream = { getVideoTracks: () => [] }
    h.camera = { isLoading: false, error: null, isPermissionDenied: false }
    h.grid = null
    h.findRuns = 0
    h.finderGate = null
    h.grabs = 0
    h.holdLooks = false
    h.fakeWorker = false
    h.workerLooks = 0
    h.failLooks = 0
    h.onWake = undefined
    h.counterLoads = []
    h.counterAsks = 0
    h.choice = { pipeline: 'worker', reason: 'ready' }
    h.onFallback = undefined
    h.clients = 0
    h.closes = 0
    h.logLines = []
    h.runCounter.mockResolvedValue({
      count: 5,
      kind: 'studio',
      row: null,
      top: 5,
      topKind: 'studio',
      p: 0.99,
      peaks: [],
    })
    const picture = { width: 4, height: 4, data: new Uint8ClampedArray(64) }
    h.cutQuad.mockReturnValue(picture)
    h.cutSlotCanvas.mockReturnValue(picture)
    h.video = document.createElement('video')
    Object.defineProperties(h.video, {
      readyState: { value: 4 },
      videoWidth: { value: 1280 },
      videoHeight: { value: 720 },
    })
    vi.spyOn(performance, 'now').mockImplementation(() => clock)
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafQueue.set(nextId, cb)
      return nextId++
    })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => rafQueue.delete(id))
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) }))
    )
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: () => {},
      putImageData: () => {},
      createImageData: (width: number, height: number) => ({
        width,
        height,
        data: new Uint8ClampedArray(width * height * 4),
      }),
      getImageData: (_x: number, _y: number, width: number, height: number) => {
        h.grabs += 1
        return { width, height, data: new Uint8ClampedArray(4) }
      },
    } as unknown as null)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/jpeg;base64,desk'
    )
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('sends the whole desk without corners until the finder holds a frame', async () => {
    await openPage()
    for (let i = 0; i < 3; i++) {
      const sent = await step(null)
      expect(croppedOf(sent)).toEqual([])
      expect(h.cutQuad).not.toHaveBeenCalled()
      for (const f of sent) {
        expect(f).toMatchObject({
          mode: 'raw',
          detectedCorners: null,
          videoDimensions: { width: 640, height: 360 },
        })
      }
    }
    expect(h.grid).toBeNull()
    expect(screen.getByText('Looking for the abacus')).toBeTruthy()
  })

  it('cuts the frame at the corners the finder holds, and draws them', async () => {
    await openPage()
    await findAbacus()
    const sent = await step(A)
    expect(croppedOf(sent)).toEqual([expect.objectContaining({ cutBy: 'finder' })])
    expect(h.cutQuad).toHaveBeenCalledTimes(1)
    expect(h.cutQuad.mock.calls[0][0]).toMatchObject({ width: 1280, height: 720, channels: 4 })
    expect(h.cutQuad.mock.calls[0][1]).toEqual(A)
    expect(h.grid).toMatchObject({ corners: A, columnDividers: [] })
    // Held, but no column counter: the laptop does not read these, so the phone does not say ✅
    expect(screen.getByText('Counting the columns')).toBeTruthy()
    expect(phoneState()).toBe('looking')
  })

  it('counts again after the counter failed to load once: counted frames, and ✅', async () => {
    const counter = { id: 'counter-test', net: async () => [], spec: {}, depth: null }
    h.counterLoads = [null, counter]
    await openPage()
    await findAbacus()
    // The first ask gave nothing; the page asks again once its retry is due (the real loader
    // answers from memory before that), the abacus held all along
    expect(h.counterAsks).toBe(1)
    const failedAt = clock
    for (let i = 0; i < 100 && h.counterAsks < 2; i++) await step(A, 400)
    expect(h.counterAsks).toBe(2)
    expect(clock - failedAt).toBeGreaterThanOrEqual(RETRY_AFTER_FAILURE_MS - 400)
    let sent: { mode: string; columns?: number; columnsBy?: string }[] = []
    for (let i = 0; i < 4; i++) sent = await step(A, 400)
    expect(h.runCounter).toHaveBeenCalled()
    expect(h.cutSlotCanvas).toHaveBeenLastCalledWith(expect.anything(), A, 5)
    expect(croppedOf(sent)).toEqual([
      expect.objectContaining({ columns: 5, columnsBy: 'counted', cutBy: 'finder' }),
    ])
    expect(phoneState()).toBe('found')
    expect(screen.getByText('Abacus found')).toBeTruthy()
  })

  it('keeps to 10 frames a second', async () => {
    await openPage()
    await findAbacus()
    expect(croppedOf(await step(A, 120))).toHaveLength(1)
    expect(croppedOf(await step(A, 40))).toEqual([])
    expect(croppedOf(await step(A, 80))).toHaveLength(1)
  })

  it('grabs no frame while the finder is out and no frame is due, then grabs on its wake', async () => {
    await openPage()
    await findAbacus()
    let release: () => void = () => {}
    h.finderGate = new Promise<void>((resolve) => {
      release = resolve
    })
    // This frame goes, and starts a run that stays out
    expect(croppedOf(await step(A, 120))).toHaveLength(1)
    const grabs = h.grabs
    const runs = h.findRuns
    for (let i = 0; i < 4; i++) expect(await step(A, 20)).toEqual([])
    expect(h.grabs).toBe(grabs)
    // 100 ms after the last frame, the next is due: one grab, one frame, still no run
    expect(croppedOf(await step(A, 20))).toHaveLength(1)
    expect(h.grabs).toBe(grabs + 1)
    expect(await step(A, 20)).toEqual([])
    expect(h.grabs).toBe(grabs + 1)
    expect(h.findRuns).toBe(runs)
    // The run comes back: its wake grabs the next frame for the next run
    release()
    h.finderGate = null
    await act(async () => {
      await settle()
    })
    await step(A, 1)
    expect(h.grabs).toBe(grabs + 2)
    expect(h.findRuns).toBe(runs + 1)
  })

  it('does not call a look the closed pipeline cut short a failure', async () => {
    await openPage()
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    h.holdLooks = true
    await step(A)
    cleanup()
    await act(async () => {
      await settle()
    })
    expect(h.closes).toBe(1)
    expect(error).not.toHaveBeenCalledWith('[PHONE] Look failed:', expect.anything())
  })

  it('looks in the page after the worker falls back while the page waits for its wake', async () => {
    h.fakeWorker = true
    await openPage()
    // The worker's last answer: nothing due, its wake to come
    for (let i = 0; i < 3; i++) await step(null)
    const grabs = h.grabs
    expect(h.workerLooks).toBeGreaterThan(0)
    expect(h.findRuns).toBe(0)
    // The worker fails: no wake will come from it
    act(() => {
      h.fakeWorker = false
      h.onFallback?.({ pipeline: 'page', reason: 'worker error: lost' })
    })
    await step(null)
    expect(h.grabs).toBe(grabs + 1)
    // The page's pipeline answers: its finder loads and runs
    for (let i = 0; i < 3; i++) await step(null)
    expect(h.findRuns).toBeGreaterThan(0)
  })

  it('looks again on the next frame after a look fails, when nothing else was due', async () => {
    h.fakeWorker = true
    await openPage()
    await step(null)
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const grabs = h.grabs
    h.failLooks = 1
    // A wake: this look fails
    act(() => h.onWake?.())
    await step(null)
    expect(h.grabs).toBe(grabs + 1)
    expect(error).toHaveBeenCalledWith('[PHONE] Look failed:', expect.anything())
    // The next frame is grabbed and looked at again
    await step(null)
    expect(h.grabs).toBe(grabs + 2)
    expect(h.workerLooks).toBeGreaterThan(1)
  })

  it('goes on looking after a look fails to apply', async () => {
    await openPage()
    await findAbacus()
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    h.socket.emit.mockImplementationOnce(() => {
      throw new Error('socket gone')
    })
    await step(A)
    expect(error).toHaveBeenCalledWith(
      '[PHONE] Look failed:',
      expect.objectContaining({ message: 'socket gone' })
    )
    for (let i = 0; i < 3; i++) expect(croppedOf(await step(A))).toHaveLength(1)
  })

  it('stops cutting and finding when the laptop asks for raw frames', async () => {
    await openPage()
    await findAbacus()
    laptopSends('remote-camera:set-mode', { mode: 'raw' })
    const runs = h.findRuns
    const sent = [await step(A), await step(A), await step(A)].flat()
    expect(croppedOf(sent)).toEqual([])
    expect(sent.some((f) => f.mode === 'raw')).toBe(true)
    expect(h.findRuns).toBe(runs)
    expect(h.grid).toBeNull()
    expect(screen.getByText('Sending the whole picture')).toBeTruthy()
  })

  it('starts the trial log with where the look runs, and logs a worker that fails later', async () => {
    await openPage()
    expect(h.logLines[0]).toMatchObject({
      ev: 'start',
      pipeline: 'worker',
      pipelineReason: 'ready',
    })
    await findAbacus()
    expect(h.logLines.some((l) => l.ev === 'det')).toBe(true)
    expect(h.logLines.some((l) => l.ev === 'finder')).toBe(true)
    act(() => h.onFallback?.({ pipeline: 'page', reason: 'worker error: lost' }))
    expect(h.logLines.at(-1)).toEqual({
      ev: 'pipeline',
      pipeline: 'page',
      reason: 'worker error: lost',
    })
    // The page goes on looking, through the same client
    expect(croppedOf(await step(A))).toHaveLength(1)
    expect(h.clients).toBe(1)
  })

  it('logs a look in the page and why, and closes the pipeline with the page', async () => {
    h.choice = { pipeline: 'page', reason: 'no OffscreenCanvas' }
    const { unmount } = render(<RemoteCameraPage />)
    act(() => h.socket.on.mock.calls.find(([name]) => name === 'connect')?.[1]())
    await act(async () => {
      await settle()
    })
    expect(h.logLines[0]).toMatchObject({
      ev: 'start',
      pipeline: 'page',
      pipelineReason: 'no OffscreenCanvas',
    })
    unmount()
    expect(h.closes).toBe(1)
    expect(h.logLines.at(-1)).toMatchObject({ ev: 'stop' })
  })

  it('stays raw when the request lands just before a frame, before React renders', async () => {
    await openPage()
    await findAbacus()
    expect(cropBy()).toBe('finder')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const setMode = h.socket.on.mock.calls.filter(([name]) => name === 'remote-camera:set-mode')
    h.socket.emit.mockClear()
    h.cutQuad.mockClear()
    clock += 120
    const due = [...rafQueue.values()]
    rafQueue.clear()
    // The socket callback and the next video frame, with no render between them
    setMode[setMode.length - 1][1]({ mode: 'raw' })
    for (const cb of due) cb(clock)
    const before = h.socket.emit.mock.calls
      .filter(([event]) => event === 'remote-camera:frame')
      .map(([, frame]) => frame)
    await act(async () => {
      await settle()
    })
    const later = [await step(A), await step(A)]
    const sent = [...before, ...later.flat()]
    expect(croppedOf(sent)).toEqual([])
    expect(h.cutQuad).not.toHaveBeenCalled()
    // And it keeps sending the whole picture, rather than falling silent
    for (const frames of later) expect(frames).toEqual([expect.objectContaining({ mode: 'raw' })])
    expect(cropBy()).toBe('none')
  })
})

describe('remote camera page: staying awake, and a denied camera', () => {
  let visibility: DocumentVisibilityState = 'visible'
  const setVisibility = (state: DocumentVisibilityState) => {
    visibility = state
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
  }
  const wakeRequest = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'log').mockImplementation(() => {})
    visibility = 'visible'
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
    h.stream = { getVideoTracks: () => [] }
    h.camera = { isLoading: false, error: null, isPermissionDenied: false }
    h.video = document.createElement('video')
    Object.defineProperties(h.video, {
      readyState: { value: 4 },
      videoWidth: { value: 1280 },
      videoHeight: { value: 720 },
    })
    wakeRequest.mockReset()
    wakeRequest.mockImplementation(async () => {
      const sentinel = new EventTarget() as EventTarget & { release: () => Promise<void> }
      sentinel.release = async () => {}
      return sentinel
    })
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: { request: wakeRequest },
    })
    vi.stubGlobal('requestAnimationFrame', () => 1)
    vi.stubGlobal('cancelAnimationFrame', () => {})
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) }))
    )
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: () => {},
      putImageData: () => {},
      createImageData: (width: number, height: number) => ({
        width,
        height,
        data: new Uint8ClampedArray(width * height * 4),
      }),
      getImageData: (_x: number, _y: number, width: number, height: number) => ({
        width,
        height,
        data: new Uint8ClampedArray(4),
      }),
    } as unknown as null)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/jpeg;base64,desk'
    )
  })

  afterEach(() => {
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: undefined })
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('keeps the screen on while streaming', async () => {
    await openPage()
    await act(async () => {})
    expect(wakeRequest).toHaveBeenCalledWith('screen')
  })

  it('tells the laptop the phone is away when hidden, and joins again when shown', async () => {
    await openPage()
    h.socket.emit.mockClear()
    setVisibility('hidden')
    expect(h.socket.emit).toHaveBeenCalledWith('remote-camera:leave', {
      sessionId: 'camera-session',
    })
    setVisibility('visible')
    expect(h.socket.emit).toHaveBeenCalledWith('remote-camera:join', {
      sessionId: 'camera-session',
    })
  })

  it('after a denial, does not ask for the camera again by itself; the retry button does', async () => {
    h.stream = null as unknown as object
    h.camera = { isLoading: true, error: null, isPermissionDenied: false }
    const view = render(<RemoteCameraPage />)
    act(() => h.socket.on.mock.calls.find(([name]) => name === 'connect')?.[1]())
    await waitFor(() =>
      expect(h.socket.emit).toHaveBeenCalledWith('remote-camera:join', {
        sessionId: 'camera-session',
      })
    )
    expect(h.startCamera).not.toHaveBeenCalled() // still loading

    // The request ends in a denial: loading stops, the error stands
    h.camera = { isLoading: false, error: 'Camera permission denied.', isPermissionDenied: true }
    view.rerender(<RemoteCameraPage />)
    view.rerender(<RemoteCameraPage />)
    expect(h.startCamera).not.toHaveBeenCalled()

    // Shown as a picture, with a retry button
    const picture = document.querySelector('[data-element="camera-error"] [data-phone-state]')
    expect(picture?.getAttribute('data-phone-state')).toBe('denied')
    act(() => {
      ;(document.querySelector('[data-action="retry-camera"]') as HTMLButtonElement).click()
    })
    expect(h.startCamera).toHaveBeenCalledTimes(1)
  })

  it('asks for the camera once on connecting', async () => {
    h.stream = null as unknown as object
    render(<RemoteCameraPage />)
    act(() => h.socket.on.mock.calls.find(([name]) => name === 'connect')?.[1]())
    await waitFor(() => expect(h.startCamera).toHaveBeenCalledTimes(1))
  })
})

describe('remote camera page: the phone token from the QR', () => {
  type FetchAnswer = { ok: boolean; status: number; json: () => Promise<unknown> }
  let fetchMock: ReturnType<typeof vi.fn<[string, RequestInit?], Promise<FetchAnswer>>>
  const joins = () =>
    h.socket.emit.mock.calls.filter(([event]) => event === 'remote-camera:join').map((c) => c[1])
  const socketConnects = () =>
    act(() => {
      const calls = h.socket.on.mock.calls.filter(([name]) => name === 'connect')
      calls[calls.length - 1][1]()
    })

  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'log').mockImplementation(() => {})
    h.stream = { getVideoTracks: () => [] }
    h.camera = { isLoading: false, error: null, isPermissionDenied: false }
    h.video = document.createElement('video')
    Object.defineProperties(h.video, {
      readyState: { value: 4 },
      videoWidth: { value: 1280 },
      videoHeight: { value: 720 },
    })
    vi.stubGlobal('requestAnimationFrame', () => 1)
    vi.stubGlobal('cancelAnimationFrame', () => {})
    fetchMock = vi.fn<[string, RequestInit?], Promise<FetchAnswer>>(async () => ({
      ok: true,
      status: 200,
      json: async () => ({}),
    }))
    vi.stubGlobal('fetch', fetchMock)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: () => {},
      putImageData: () => {},
      getImageData: (_x: number, _y: number, width: number, height: number) => ({
        width,
        height,
        data: new Uint8ClampedArray(4),
      }),
    } as unknown as null)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/jpeg;base64,desk'
    )
    window.history.replaceState(null, '', '/remote-camera/camera-session#tok-abc')
  })

  afterEach(() => {
    window.history.replaceState(null, '', '/')
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('checks the pairing with the token in a header, never in the URL, and joins with it', async () => {
    await openPage()

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/remote-camera?sessionId=camera-session')
    expect(url).not.toContain('tok-abc')
    expect(init?.headers).toEqual({ 'x-remote-camera-token': 'tok-abc' })
    expect(joins()).toEqual([{ sessionId: 'camera-session', phoneToken: 'tok-abc' }])
  })

  it('a pairing check that says "not this phone" (403) shows the scan-again state, and never joins', async () => {
    fetchMock.mockImplementation(async () => ({
      ok: false,
      status: 403,
      json: async () => ({ error: 'Invalid or expired session' }),
    }))
    render(<RemoteCameraPage />)
    socketConnects()

    await waitFor(() => expect(screen.getByText('Session Expired')).toBeTruthy())
    expect(screen.getByText('⏰')).toBeTruthy()
    expect(joins()).toEqual([])
  })

  it('a refused join shows the scan-again state, and the socket does not join again', async () => {
    await openPage()

    laptopSends('remote-camera:error', { error: 'Invalid or expired session', code: 'refused' })
    await waitFor(() => expect(screen.getByText('Session Expired')).toBeTruthy())

    h.socket.emit.mockClear()
    socketConnects()
    expect(joins()).toEqual([])
  })
})
