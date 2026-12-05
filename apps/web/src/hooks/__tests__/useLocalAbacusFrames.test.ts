/**
 * The computer's own camera read as the phone reads its camera: each cut the pipeline makes is a
 * frame of the socket's shape. The camera, the pipeline client and the animation frames are fakes.
 */
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LookResult, SendWanted } from '@/lib/vision/phonePipeline'
import type {
  PhonePipelineClient,
  PhonePipelineClientOptions,
} from '@/lib/vision/phonePipelineClient'
import { useLocalAbacusFrames } from '../useLocalAbacusFrames'

/** A look's answer: a cut frame, or nothing held */
function answer(frame: LookResult['frame'], cut = frame !== null): LookResult {
  return {
    look: 1,
    held: null,
    cut: cut
      ? {
          corners: {
            topLeft: { x: 0, y: 0 },
            topRight: { x: 1, y: 0 },
            bottomLeft: { x: 0, y: 1 },
            bottomRight: { x: 1, y: 1 },
          },
          columns: 5,
          counted: true,
        }
      : null,
    count: cut ? 5 : null,
    frame,
    finderOn: true,
    finderStarted: false,
    log: [],
    nextInMs: 0,
  }
}
const cutFrame = (imageData: string): LookResult['frame'] => ({
  mode: 'cropped',
  imageData,
  cutBy: 'finder',
  columns: 5,
  columnsBy: 'counted',
})

let answers: LookResult[]
let pending: ((result: LookResult) => void)[]
let sends: SendWanted[]
let clients: { options: PhonePipelineClientOptions; closed: boolean }[]
let frames: (() => void)[]
/** The video's time: the camera's picture moves on with each animation frame */
let videoTime: number

function createClient(options: PhonePipelineClientOptions): PhonePipelineClient {
  const made = { options, closed: false }
  clients.push(made)
  return {
    chosen: Promise.resolve({ pipeline: 'worker', reason: 'test' }),
    look: (_pixels, send) => {
      sends.push(send)
      const next = answers.shift()
      return next ? Promise.resolve(next) : new Promise((resolve) => pending.push(resolve))
    },
    close: () => {
      made.closed = true
    },
  }
}

/** A camera's stream, whose one video track can end */
function camera() {
  const track = Object.assign(new EventTarget(), { readyState: 'live' as MediaStreamTrackState })
  const stream = { getVideoTracks: () => [track] } as unknown as MediaStream
  const end = () => {
    track.readyState = 'ended'
    track.dispatchEvent(new Event('ended'))
  }
  return { stream, end }
}

/** The answer to the look out (or to the next look), and what it changes */
async function give(result: LookResult) {
  await act(async () => {
    const look = pending.shift()
    if (look) look(result)
    else answers.push(result)
    await new Promise((r) => setTimeout(r, 0))
  })
}

/** One animation frame, then the looks it started answer */
async function frame({ still = false } = {}) {
  if (!still) videoTime += 1 / 30
  await act(async () => {
    const due = frames
    frames = []
    for (const cb of due) cb()
    await new Promise((r) => setTimeout(r, 0))
  })
}

beforeEach(() => {
  answers = []
  pending = []
  sends = []
  clients = []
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

describe('useLocalAbacusFrames', () => {
  it('makes nothing without a camera', () => {
    const { result } = renderHook(() => useLocalAbacusFrames(null, { createClient }))
    expect(clients).toHaveLength(0)
    expect(result.current).toEqual({
      connected: false,
      latestFrame: null,
      latestAbacusFrame: null,
      pipeline: null,
      trial: null,
      found: null,
      trialLog: null,
    })
  })

  it("says where the abacus was found, in the whole picture's pixels, until it is not", async () => {
    const { stream } = camera()
    const { result } = renderHook(() => useLocalAbacusFrames(stream, { createClient }))
    await give(answer(cutFrame('abacus-1')))
    expect(result.current.found).toEqual({
      corners: answer(null, true).cut!.corners,
      width: 64,
      height: 48,
    })
    // The same corners again: the same object, so nothing redraws
    const first = result.current.found
    await frame()
    await give(answer(null, true))
    expect(result.current.found).toBe(first)

    await frame()
    await give(answer(null, false))
    expect(result.current.found).toBeNull()
  })

  it('turns each cut into a socket-shaped frame, and clears it when nothing is held', async () => {
    const { stream } = camera()
    const { result } = renderHook(() => useLocalAbacusFrames(stream, { createClient }))
    await give(answer(cutFrame('abacus-1')))

    expect(result.current.connected).toBe(true)
    expect(result.current.pipeline).toEqual({ pipeline: 'worker', reason: 'test' })
    expect(result.current.trial).toMatch(/^desk-\d+$/)
    const got = result.current.latestAbacusFrame
    expect(got).toMatchObject({ mode: 'cropped', imageData: 'abacus-1', columns: 5 })
    expect(typeof got?.timestamp).toBe('number')
    expect(result.current.latestFrame).toBe(got)

    await frame()
    await give(answer(null, false))
    expect(result.current.latestAbacusFrame).toBeNull()
    // Only cuts are asked for: the whole desk is the caller's own video
    expect(sends).toEqual(['cut', 'cut'])
  })

  it('keeps the last cut through a look that sends no frame while still held', async () => {
    const { stream } = camera()
    const { result } = renderHook(() => useLocalAbacusFrames(stream, { createClient }))
    await give(answer(cutFrame('abacus-1')))
    await frame()
    await give(answer(null, true))
    expect(result.current.latestAbacusFrame?.imageData).toBe('abacus-1')
  })

  it('stops looking and closes its worker when the camera stops, and starts again on a new stream', async () => {
    const first = camera()
    const { result, rerender } = renderHook(
      ({ stream }) => useLocalAbacusFrames(stream, { createClient }),
      { initialProps: { stream: first.stream as MediaStream | null } }
    )
    await give(answer(cutFrame('abacus-1')))
    expect(result.current.latestAbacusFrame?.imageData).toBe('abacus-1')

    rerender({ stream: null })
    expect(result.current.connected).toBe(false)
    expect(result.current.latestAbacusFrame).toBeNull()
    expect(result.current.trial).toBeNull()
    // No camera here (none, or the phone's instead): the worker and its models go
    expect(clients[0].closed).toBe(true)
    expect(result.current.pipeline).toBeNull()
    await frame()
    expect(sends).toHaveLength(1)

    const second = camera()
    rerender({ stream: second.stream })
    expect(sends).toHaveLength(2)
    await give(answer(cutFrame('abacus-2')))
    expect(result.current.latestAbacusFrame?.imageData).toBe('abacus-2')
    expect(clients).toHaveLength(2)
    expect(clients[1].closed).toBe(false)
  })

  it('is no longer connected when the camera track ends, and looks at nothing more', async () => {
    const { stream, end } = camera()
    const { result } = renderHook(() => useLocalAbacusFrames(stream, { createClient }))
    await give(answer(cutFrame('abacus-1')))
    expect(result.current.connected).toBe(true)

    act(() => end())
    expect(result.current.connected).toBe(false)
    expect(result.current.latestAbacusFrame).toBeNull()
    await frame()
    await frame()
    expect(sends).toHaveLength(1)
  })

  it('looks again at once when the worker falls back, and says where it runs now', async () => {
    const { stream } = camera()
    // The first look answers with nothing due until a wake
    const { result } = renderHook(() => useLocalAbacusFrames(stream, { createClient }))
    await give({ ...answer(cutFrame('abacus-1')), nextInMs: null })
    await frame()
    await frame()
    expect(sends).toHaveLength(1)

    act(() => clients[0].options.onFallback?.({ pipeline: 'page', reason: 'worker error: lost' }))
    expect(result.current.pipeline).toEqual({ pipeline: 'page', reason: 'worker error: lost' })
    await frame()
    expect(sends).toHaveLength(2)
  })

  it('does not look at a still picture again, and shows nothing found once the video pauses', async () => {
    const { stream } = camera()
    const { result } = renderHook(() => useLocalAbacusFrames(stream, { createClient }))
    await give(answer(cutFrame('abacus-1')))
    expect(sends).toHaveLength(1)
    // The video's time has not moved on: no new picture, no new look
    await frame({ still: true })
    await frame({ still: true })
    expect(sends).toHaveLength(1)
    expect(result.current.latestAbacusFrame?.imageData).toBe('abacus-1')

    // Paused: the held number is not kept as if the camera still saw it
    const video = vi
      .mocked(HTMLMediaElement.prototype.play)
      .mock.instances.at(-1) as unknown as HTMLVideoElement
    await act(async () => {
      video.dispatchEvent(new Event('pause'))
    })
    expect(result.current.latestAbacusFrame).toBeNull()
    expect(result.current.found).toBeNull()
    expect(result.current.connected).toBe(true)
  })

  it('asks a video paused while the page is visible to play again, once', async () => {
    const { stream } = camera()
    renderHook(() => useLocalAbacusFrames(stream, { createClient }))
    await act(async () => {})
    const play = vi.mocked(HTMLMediaElement.prototype.play)
    expect(play).toHaveBeenCalledTimes(1)
    const video = play.mock.instances.at(-1) as unknown as HTMLVideoElement
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    await act(async () => {
      video.dispatchEvent(new Event('pause'))
    })
    expect(play).toHaveBeenCalledTimes(2)
  })

  it('shows a muted camera asleep, looks at nothing while muted, and carries on when unmuted', async () => {
    const { stream } = camera()
    const track = stream.getVideoTracks()[0] as unknown as EventTarget & { muted: boolean }
    const { result } = renderHook(() => useLocalAbacusFrames(stream, { createClient }))
    await give(answer(cutFrame('abacus-1')))
    expect(result.current.latestAbacusFrame?.imageData).toBe('abacus-1')

    await act(async () => {
      track.muted = true
      track.dispatchEvent(new Event('mute'))
    })
    expect(result.current.connected).toBe(false)
    expect(result.current.latestAbacusFrame).toBeNull()
    expect(result.current.found).toBeNull()
    await frame()
    await frame()
    expect(sends).toHaveLength(1)

    await act(async () => {
      track.muted = false
      track.dispatchEvent(new Event('unmute'))
    })
    expect(result.current.connected).toBe(true)
    await frame()
    expect(sends).toHaveLength(2)
  })

  it('says when the video will not play', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValue(new Error('NotAllowedError'))
    const { stream } = camera()
    renderHook(() => useLocalAbacusFrames(stream, { createClient }))
    await act(async () => {})
    expect(warn).toHaveBeenCalledWith(
      '[useLocalAbacusFrames] The video did not play:',
      expect.objectContaining({ message: 'NotAllowedError' })
    )
  })

  it('is connected from the first render of a new stream after one that ended', async () => {
    const first = camera()
    const second = camera()
    const seen: boolean[] = []
    const { result, rerender } = renderHook(
      ({ s }) => {
        const r = useLocalAbacusFrames(s, { createClient })
        seen.push(r.connected)
        return r
      },
      { initialProps: { s: first.stream } }
    )
    await act(async () => first.end())
    expect(result.current.connected).toBe(false)
    seen.length = 0
    rerender({ s: second.stream })
    expect(seen[0]).toBe(true)
    expect(result.current.connected).toBe(true)
    // A camera opened again keeps the pipeline: its holds and pacing outlive the streams
    expect(clients).toHaveLength(1)
  })

  it('closes its pipeline when it goes', async () => {
    const { stream } = camera()
    const { unmount } = renderHook(() => useLocalAbacusFrames(stream, { createClient }))
    await frame()
    unmount()
    expect(clients[0].closed).toBe(true)
  })
})
