/**
 * The desk camera's trial log (local servers only): one writer per trial, and each stream's
 * looks recorded into that stream's log.
 */
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LookResult } from '@/lib/vision/phonePipeline'
import type {
  PhonePipelineClient,
  PhonePipelineClientOptions,
} from '@/lib/vision/phonePipelineClient'

const h = vi.hoisted(() => ({
  opened: [] as { trial: string; side: string; lines: { ev: string }[]; closed: boolean }[],
  recorders: [] as { trial: string; record: ReturnType<typeof vi.fn> }[],
}))

vi.mock('@/lib/vision/trialLog', () => ({
  TRIAL_LOG_ENABLED: true,
  openTrialLog: (trial: string, side: string) => {
    const log = {
      trial,
      side,
      lines: [] as { ev: string }[],
      closed: false,
      line: (entry: { ev: string }) => log.lines.push(entry),
      frame: () => {},
      close: () => {
        log.closed = true
      },
    }
    h.opened.push(log)
    return log
  },
}))
vi.mock('@/lib/vision/phoneTrialLog', () => ({
  cameraSettings: () => ({}),
  createLookTrialLog: (log: { trial: string }) => {
    const recorder = { trial: log.trial, record: vi.fn(), restart: vi.fn() }
    h.recorders.push(recorder)
    return recorder
  },
}))

import { useDeskTrialLog } from '../useDeskTrialLog'
import { useLocalAbacusFrames } from '../useLocalAbacusFrames'

let pending: ((result: LookResult) => void)[]
let frames: (() => void)[]
let videoTime: number

function createClient(_options: PhonePipelineClientOptions): PhonePipelineClient {
  return {
    chosen: Promise.resolve({ pipeline: 'worker', reason: 'test' }),
    look: () => new Promise((resolve) => pending.push(resolve)),
    close: () => {},
  }
}

function camera() {
  const track = Object.assign(new EventTarget(), { readyState: 'live' as MediaStreamTrackState })
  return { getVideoTracks: () => [track] } as unknown as MediaStream
}

const nothing: LookResult = {
  look: 1,
  held: null,
  cut: null,
  count: null,
  frame: null,
  finderOn: true,
  finderStarted: false,
  log: [],
  nextInMs: 0,
}

beforeEach(() => {
  h.opened = []
  h.recorders = []
  pending = []
  frames = []
  videoTime = 0
  vi.spyOn(HTMLMediaElement.prototype, 'currentTime', 'get').mockImplementation(() => videoTime)
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => frames.push(cb))
  vi.stubGlobal('cancelAnimationFrame', () => {})
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
  vi.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockReturnValue(4)
  vi.spyOn(HTMLVideoElement.prototype, 'videoWidth', 'get').mockReturnValue(64)
  vi.spyOn(HTMLVideoElement.prototype, 'videoHeight', 'get').mockReturnValue(48)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({
    drawImage: () => {},
    getImageData: (_x: number, _y: number, width: number, height: number) => ({
      width,
      height,
      data: new Uint8ClampedArray(width * height * 4),
    }),
  })) as never)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe("the desk camera's trial log", () => {
  it("records a look still out when the next stream starts into its own stream's log", async () => {
    const first = camera()
    const { rerender } = renderHook(({ s }) => useLocalAbacusFrames(s, { createClient }), {
      initialProps: { s: first },
    })
    await act(async () => {})
    expect(pending).toHaveLength(1)
    expect(h.recorders).toHaveLength(1)

    // The camera opened again: a new stream, a new log; the first stream's look still out
    rerender({ s: camera() })
    await act(async () => {})
    expect(h.recorders).toHaveLength(2)
    await act(async () => pending[0](nothing))

    expect(h.recorders[0].record).toHaveBeenCalledTimes(1)
    expect(h.recorders[1].record).not.toHaveBeenCalled()
    // Each stream's log started and stopped once
    expect(h.opened[0].lines.map((l) => l.ev)).toEqual(['start', 'stop'])
    expect(h.opened[0].closed).toBe(true)
  })

  it("has one writer: the reads go into the camera's log, which starts and stops once", async () => {
    const stream = camera()
    const { result, unmount } = renderHook(() => {
      const frames = useLocalAbacusFrames(stream, { createClient })
      // As the dock and the setup call it for this computer's camera
      const trial = useDeskTrialLog(null, frames.trialLog)
      return { frames, trial }
    })
    await act(async () => {})
    expect(result.current.frames.trialLog).not.toBeNull()

    result.current.trial.stable('docked', 572)
    unmount()

    expect(h.opened).toHaveLength(1)
    expect(h.opened[0].side).toBe('desk')
    expect(h.opened[0].lines.map((l) => l.ev)).toEqual(['start', 'stable', 'stop'])
  })

  it("opens its own log for the phone's trial", () => {
    const { unmount } = renderHook(() => useDeskTrialLog('phone-session', null))
    unmount()
    expect(h.opened).toHaveLength(1)
    expect(h.opened[0].trial).toBe('phone-session')
    expect(h.opened[0].lines.map((l) => l.ev)).toEqual(['start', 'stop'])
  })
})
