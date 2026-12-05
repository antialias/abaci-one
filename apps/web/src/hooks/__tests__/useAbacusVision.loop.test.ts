/**
 * The desk camera's read loop in useAbacusVision: one loop at a time, and none after vision is
 * turned off or the hook unmounts, even when a classification finishes late. The camera,
 * calibration, stability hook, classifier and frame cutting are fakes; frame() plays one
 * animation frame.
 */
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  stream: { id: 'desk-stream' } as unknown as MediaStream,
  modelLoaded: false,
  release: [] as (() => void)[],
  classify: vi.fn(),
  pushFrame: vi.fn(),
  processVideoFrame: vi.fn(),
  noop: () => {},
}))

vi.mock('@/lib/vision/arucoDetection', () => ({
  loadAruco: () => Promise.resolve(),
  isArucoAvailable: () => false,
  initArucoDetector: () => {},
  cleanupArucoDetector: () => {},
  detectMarkers: () => ({ allMarkersFound: false, markersFound: 0, markers: new Map() }),
}))
vi.mock('@/hooks/useDeskViewCamera', () => ({
  useDeskViewCamera: () => ({
    videoStream: h.stream,
    isLoading: false,
    error: null,
    currentDevice: null,
    availableDevices: [],
    isDeskViewDetected: false,
    facingMode: 'environment',
    isTorchOn: false,
    isTorchAvailable: false,
    requestCamera: async () => {},
    stopCamera: h.noop,
    flipCamera: h.noop,
    toggleTorch: h.noop,
  }),
}))
vi.mock('@/hooks/useCameraCalibration', () => ({
  useCameraCalibration: () => ({
    isCalibrated: true,
    isCalibrating: false,
    calibration: { columnCount: 3 },
    setDeviceId: h.noop,
    updateCalibration: h.noop,
    finishCalibration: h.noop,
    startCalibration: h.noop,
    cancelCalibration: h.noop,
    resetCalibration: h.noop,
  }),
}))
// A new object every render, like the real hook
vi.mock('@/hooks/useFrameStability', () => ({
  useFrameStability: () => ({
    stableValue: null,
    currentConfidence: 0,
    isHandDetected: false,
    consecutiveFrames: 0,
    pushFrame: h.pushFrame,
    reset: h.noop,
  }),
}))
vi.mock('@/hooks/useColumnClassifier', () => ({
  useColumnClassifier: () => ({
    isModelLoaded: h.modelLoaded,
    isLoading: false,
    isModelUnavailable: false,
    error: null,
    preload: async () => true,
    classifyColumns: h.classify,
  }),
}))
vi.mock('@/lib/vision/frameProcessor', () => ({
  processVideoFrame: h.processVideoFrame,
  digitsToNumber: (digits: number[]) => Number(digits.join('')),
}))

import { useAbacusVision } from '../useAbacusVision'

let rafQueue: Map<number, FrameRequestCallback>
let clock: number
let video: HTMLVideoElement

/** Play one animation frame, past the read throttle */
async function frame() {
  clock += 200
  const due = [...rafQueue.values()]
  rafQueue.clear()
  await act(async () => {
    for (const cb of due) cb(clock)
  })
}

/** Finish the oldest classification still running */
async function finishRead() {
  await act(async () => {
    h.release.shift()?.()
    await Promise.resolve()
  })
}

async function startReading() {
  const view = renderHook(() => useAbacusVision({ initialCalibrationMode: 'manual' }))
  await act(async () => {
    await view.result.current.enable()
  })
  h.modelLoaded = true
  view.rerender()
  await frame()
  return view
}

describe('useAbacusVision read loop', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'log').mockImplementation(() => {})
    h.modelLoaded = false
    h.release = []
    rafQueue = new Map()
    clock = 10_000
    let nextId = 1
    vi.spyOn(performance, 'now').mockImplementation(() => clock)
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafQueue.set(nextId, cb)
      return nextId++
    })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => rafQueue.delete(id))
    video = document.createElement('video')
    Object.defineProperties(video, {
      srcObject: { value: h.stream },
      readyState: { value: 4 },
    })
    document.body.appendChild(video)
    h.processVideoFrame.mockReturnValue([{}, {}, {}])
    h.classify.mockImplementation(
      () =>
        new Promise((resolve) =>
          h.release.push(() => resolve({ digits: [5, 7, 2], confidences: [0.9, 0.9, 0.9] }))
        )
    )
  })

  afterEach(() => {
    video.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('reads one frame at a time, however often it re-renders mid-read', async () => {
    const view = await startReading()
    expect(h.processVideoFrame).toHaveBeenCalledTimes(1)
    for (let i = 0; i < 4; i++) {
      view.rerender()
      await frame()
    }
    expect(h.processVideoFrame).toHaveBeenCalledTimes(1)
    await finishRead()
    expect(h.pushFrame).toHaveBeenCalledWith(572, 0.9)
    await frame()
    expect(h.processVideoFrame).toHaveBeenCalledTimes(2)
  })

  it('reads nothing more after unmount, even when a read finishes late', async () => {
    const view = await startReading()
    view.unmount()
    await finishRead()
    for (let i = 0; i < 3; i++) await frame()
    expect(h.pushFrame).not.toHaveBeenCalled()
    expect(h.processVideoFrame).toHaveBeenCalledTimes(1)
    expect(rafQueue.size).toBe(0)
  })

  it('reads nothing more once vision is turned off, even when a read finishes late', async () => {
    const view = await startReading()
    act(() => view.result.current.disable())
    await finishRead()
    for (let i = 0; i < 3; i++) await frame()
    expect(h.pushFrame).not.toHaveBeenCalled()
    expect(h.processVideoFrame).toHaveBeenCalledTimes(1)
  })
})
