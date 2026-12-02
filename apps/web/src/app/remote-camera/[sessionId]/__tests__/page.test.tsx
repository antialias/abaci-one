/**
 * What the phone's camera page sends and draws, with the real
 * useRemoteCameraPhone. The camera, marker detector, cropper and socket are
 * fakes; step() plays one video frame.
 */
import { act, render, screen, waitFor } from '@testing-library/react'
import { useEffect, useLayoutEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CalibrationGrid, QuadCorners } from '@/types/vision'

const h = vi.hoisted(() => ({
  socket: {
    id: 'phone',
    on: vi.fn(),
    off: vi.fn(),
    emit: vi.fn(),
    disconnect: vi.fn(),
  },
  stream: {},
  noop: () => {},
  video: null as unknown as HTMLVideoElement,
  /** What the detector finds in the current frame (phone orientation) */
  visible: null as unknown,
  /** The marker the detector placed from the other three, if one is hidden */
  inferred: null as number | null,
  frameNo: 0,
  grid: null as unknown,
  onCommit: null as (() => void) | null,
  rectify: vi.fn(),
}))

vi.mock('next/navigation', () => ({ useParams: () => ({ sessionId: 'camera-session' }) }))
vi.mock('socket.io-client', () => ({ io: () => h.socket }))
vi.mock('@/hooks/usePhoneCamera', () => ({
  usePhoneCamera: () => ({
    isLoading: false,
    error: null,
    stream: h.stream,
    facingMode: 'environment',
    isTorchOn: false,
    isTorchAvailable: false,
    availableDevices: [],
    start: h.noop,
    stop: h.noop,
    flipCamera: h.noop,
    toggleTorch: h.noop,
    setTorch: h.noop,
  }),
}))
vi.mock('@/lib/vision/perspectiveTransform', () => ({
  loadOpenCV: () => Promise.resolve(),
  isOpenCVReady: () => true,
  rectifyQuadrilateralToBase64: h.rectify,
}))
vi.mock('@/lib/vision/arucoDetection', () => ({
  loadAruco: () => Promise.resolve(),
  initArucoDetector: () => true,
  detectMarkers: (_video: HTMLVideoElement, canvas?: HTMLCanvasElement) => {
    if (canvas) {
      canvas.width = 1280
      canvas.height = 720
      canvas.dataset.frame = String(h.frameNo)
    }
    const c = h.visible as QuadCorners | null
    return {
      allMarkersFound: !!c && h.inferred === null,
      markersFound: c && h.inferred === null ? 4 : 3,
      inferredMarkerId: c ? h.inferred : null,
      markers: new Map(),
      // The detector reports corners turned 180°; the page turns them back
      quadCorners: c && {
        topLeft: c.bottomRight,
        topRight: c.bottomLeft,
        bottomRight: c.topLeft,
        bottomLeft: c.topRight,
      },
    }
  },
}))
vi.mock('@/components/vision/VisionCameraFeed', () => ({
  VisionCameraFeed: (props: {
    calibration: CalibrationGrid | null
    videoRef: (el: HTMLVideoElement) => void
    onVideoReady: (width: number, height: number) => void
  }) => {
    h.grid = props.calibration
    useLayoutEffect(() => h.onCommit?.())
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
const B = quad(375, 205, 260, 440)

let rafQueue: Map<number, FrameRequestCallback>
let clock: number

/** Play one video frame `ms` after the last one: every loop runs once */
function step(visible: QuadCorners | null, ms = 120) {
  clock += ms
  h.frameNo += 1
  h.visible = visible
  h.socket.emit.mockClear()
  h.rectify.mockClear()
  const due = [...rafQueue.values()]
  rafQueue.clear()
  act(() => {
    for (const cb of due) cb(clock)
  })
  return h.socket.emit.mock.calls
    .filter(([event]) => event === 'remote-camera:frame')
    .map(([, frame]) => frame)
}
const croppedOf = (frames: { mode: string }[]) => frames.filter((f) => f.mode === 'cropped')

function laptopSends(event: string, data: unknown) {
  const calls = h.socket.on.mock.calls.filter(([name]) => name === event)
  act(() => calls[calls.length - 1][1](data))
}

async function openPage() {
  render(<RemoteCameraPage />)
  act(() => h.socket.on.mock.calls.find(([name]) => name === 'connect')?.[1]())
  await waitFor(() => expect(screen.getByText(/^Streaming/)).toBeTruthy())
  // Let the mocked ArUco and OpenCV loads settle
  await act(async () => {
    await Promise.resolve()
  })
}

describe('remote camera page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'log').mockImplementation(() => {})
    rafQueue = new Map()
    clock = 10_000
    let nextId = 1
    h.frameNo = 0
    h.visible = null
    h.inferred = null
    h.grid = null
    h.onCommit = null
    h.rectify.mockReturnValue('cut')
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
    } as unknown as null)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/jpeg;base64,desk'
    )
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('sends no crop once the abacus cannot be placed, only the desk without corners', async () => {
    await openPage()
    step(A)
    expect(croppedOf(step(A))).toHaveLength(1)

    for (let i = 0; i < 5; i++) {
      const sent = step(null)
      expect(croppedOf(sent)).toEqual([])
      expect(h.rectify).not.toHaveBeenCalled()
      // The whole desk, without corners (so never saved passively)
      expect(sent).toEqual([
        expect.objectContaining({
          mode: 'raw',
          detectedCorners: null,
          videoDimensions: { width: 640, height: 360 },
        }),
      ])
    }
  })

  it('cuts a frame with one marker hidden at the corners the detector placed from the other three', async () => {
    await openPage()
    step(A)
    step(A)
    h.inferred = 2
    expect(croppedOf(step(B))).toHaveLength(1)
    expect(h.rectify).toHaveBeenCalledTimes(1)
    expect(h.rectify.mock.calls[0][1]).toEqual(B)
  })

  it('when the markers return, cuts that same frame at its own new corners', async () => {
    await openPage()
    step(A)
    step(A)
    step(null)

    expect(croppedOf(step(B))).toHaveLength(1)
    expect(h.rectify).toHaveBeenCalledTimes(1)
    const [source, corners, options] = h.rectify.mock.calls[0]
    expect(corners).toEqual(B)
    expect((source as HTMLElement).dataset.frame).toBe(String(h.frameNo))
    expect(options).toMatchObject({ outputWidth: 300, outputHeight: 400 })
  })

  it('keeps to 10 frames a second, across a pause too', async () => {
    await openPage()
    step(A)
    expect(croppedOf(step(A, 120))).toHaveLength(1)
    expect(croppedOf(step(A, 40))).toEqual([])
    expect(step(null, 40)).toEqual([])
    expect(step(null, 40)).toHaveLength(1)
    expect(croppedOf(step(A, 40))).toEqual([])
    expect(croppedOf(step(A, 80))).toHaveLength(1)
  })

  it('sends no training frame with corners when one corner was placed, not seen', async () => {
    await openPage()
    step(A)
    h.inferred = 1
    const placed = [step(A), step(A), step(A)].flat()
    expect(croppedOf(placed).length).toBeGreaterThan(0)
    expect(placed.some((f) => f.detectedCorners)).toBe(false)
  })

  it('sends training frames, with their corners, only when the markers are found', async () => {
    await openPage()
    step(A)
    const found = [step(A), step(A)].flat()
    expect(found.some((f) => f.mode === 'raw' && f.detectedCorners)).toBe(true)
    const hidden = [step(null), step(null), step(null)].flat()
    expect(hidden.some((f) => f.detectedCorners)).toBe(false)
  })

  it('keeps cropping at a laptop calibration with no markers visible', async () => {
    await openPage()
    step(A)
    step(A)
    laptopSends('remote-camera:set-mode', { mode: 'raw' })
    laptopSends('remote-camera:set-calibration', {
      corners: quad(40, 30, 200, 150),
      columnCount: 7,
    })
    step(null)

    for (let i = 0; i < 3; i++) {
      expect(step(null)).toEqual([expect.objectContaining({ mode: 'cropped' })])
      // Laptop corners come in 640-wide picture units; the video is 1280 wide
      expect(h.rectify.mock.calls[0][1]).toEqual(quad(80, 60, 400, 300))
    }
  })

  it('goes back to Auto when the laptop clears a calibration just as it renders', async () => {
    await openPage()
    const handler = (event: string) => {
      const calls = h.socket.on.mock.calls.filter(([name]) => name === event)
      return calls[calls.length - 1][1]
    }
    // After the commit that has the calibration, before that commit's effects
    h.onCommit = () => {
      h.onCommit = null
      handler('remote-camera:clear-calibration')()
    }
    laptopSends('remote-camera:set-calibration', { corners: quad(40, 30, 200, 150) })
    expect(h.onCommit).toBeNull()

    step(A)
    expect(h.rectify.mock.calls.map(([, corners]) => corners)).toEqual([A])
  })

  it('while the laptop calibrates, sends raw frames and the preview without markers', async () => {
    await openPage()
    step(A)
    step(A)
    laptopSends('remote-camera:set-mode', { mode: 'raw' })
    laptopSends('remote-camera:set-calibration', {
      corners: quad(40, 30, 200, 150),
      columnCount: 9,
      preview: true,
    })
    const sent = [step(null), step(null)].flat()
    expect(sent.some((f) => f.mode === 'raw')).toBe(true)
    expect(croppedOf(sent).length).toBeGreaterThan(0)
    expect(h.rectify.mock.calls[0][1]).toEqual(quad(80, 60, 400, 300))
    expect((h.grid as CalibrationGrid).columnDividers).toHaveLength(8)
  })

  it('in Auto mode with no laptop count, draws the outline without columns, and nothing once a marker is hidden', async () => {
    await openPage()
    step(A)
    expect(h.grid).toMatchObject({ corners: A, columnDividers: [] })
    step(null)
    expect(h.grid).toBeNull()
  })
})
