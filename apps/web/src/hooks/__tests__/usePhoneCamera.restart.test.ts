/**
 * usePhoneCamera brings a dead camera back on the events that kill it (the track's `ended`, the
 * page shown again), and never asks again by itself after a permission denial.
 */

import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isStreamDead, usePhoneCamera } from '../usePhoneCamera'

class FakeTrack extends EventTarget {
  readyState: 'live' | 'ended' = 'live'
  muted = false
  stop = vi.fn(() => {
    this.readyState = 'ended'
  })
  getCapabilities = () => ({})
  applyConstraints = async () => {}
  /** The OS took the camera: the track ends and says so */
  end() {
    this.readyState = 'ended'
    this.dispatchEvent(new Event('ended'))
  }
}

function fakeStream() {
  const track = new FakeTrack()
  const stream = {
    track,
    getTracks: () => [track],
    getVideoTracks: () => [track],
  }
  return stream as unknown as MediaStream & { track: FakeTrack }
}

let visibility: DocumentVisibilityState = 'visible'
function setVisibility(state: DocumentVisibilityState) {
  visibility = state
  document.dispatchEvent(new Event('visibilitychange'))
}

const getUserMedia = vi.fn()

beforeEach(() => {
  visibility = 'visible'
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
  getUserMedia.mockReset()
  getUserMedia.mockImplementation(async () => fakeStream())
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia, enumerateDevices: async () => [] },
  })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

async function started() {
  const hook = renderHook(() => usePhoneCamera())
  await act(async () => {
    await hook.result.current.start()
  })
  return hook
}

describe('isStreamDead', () => {
  it('is dead with no stream or an ended track, alive with a live one', () => {
    expect(isStreamDead(null)).toBe(true)
    const stream = fakeStream()
    expect(isStreamDead(stream)).toBe(false)
    stream.track.readyState = 'ended'
    expect(isStreamDead(stream)).toBe(true)
  })

  it('counts a muted live track as dead only when asked to (on the page being shown)', () => {
    const stream = fakeStream()
    stream.track.muted = true
    expect(isStreamDead(stream)).toBe(false)
    expect(isStreamDead(stream, true)).toBe(true)
  })
})

describe('usePhoneCamera restarts a dead camera', () => {
  it('when the track ends while the page is shown', async () => {
    const { result } = await started()
    const first = result.current.stream as unknown as { track: FakeTrack }
    expect(getUserMedia).toHaveBeenCalledTimes(1)

    await act(async () => {
      first.track.end()
    })
    expect(getUserMedia).toHaveBeenCalledTimes(2)
    expect(result.current.stream).not.toBe(first)
  })

  it('when the track ended while hidden: on the page being shown, not before', async () => {
    const { result } = await started()
    const first = result.current.stream as unknown as { track: FakeTrack }

    await act(async () => {
      setVisibility('hidden')
      first.track.end()
    })
    expect(getUserMedia).toHaveBeenCalledTimes(1)

    await act(async () => {
      setVisibility('visible')
    })
    expect(getUserMedia).toHaveBeenCalledTimes(2)
  })

  it('when iOS muted the track while hidden: on the page being shown, the old one stopped', async () => {
    const { result } = await started()
    const first = result.current.stream as unknown as { track: FakeTrack }

    await act(async () => {
      setVisibility('hidden')
      first.track.muted = true
      first.track.dispatchEvent(new Event('mute'))
    })
    expect(getUserMedia).toHaveBeenCalledTimes(1)

    await act(async () => {
      setVisibility('visible')
    })
    expect(getUserMedia).toHaveBeenCalledTimes(2)
    expect(first.track.stop).toHaveBeenCalled()
    expect(result.current.stream).not.toBe(first)
  })

  it('not when the page is shown and the camera is still live', async () => {
    await started()
    await act(async () => {
      setVisibility('hidden')
      setVisibility('visible')
    })
    expect(getUserMedia).toHaveBeenCalledTimes(1)
  })

  it('not after stop()', async () => {
    const { result } = await started()
    act(() => result.current.stop())
    await act(async () => {
      setVisibility('hidden')
      setVisibility('visible')
    })
    expect(getUserMedia).toHaveBeenCalledTimes(1)
  })
})

describe('usePhoneCamera after a permission denial', () => {
  it('says it was denied, and asks again only when told to', async () => {
    getUserMedia.mockRejectedValue(Object.assign(new Error('denied'), { name: 'NotAllowedError' }))
    const { result } = await started()
    expect(result.current.isPermissionDenied).toBe(true)
    expect(result.current.error).toMatch(/denied/)
    expect(getUserMedia).toHaveBeenCalledTimes(1)

    // Waking the page does not ask again
    await act(async () => {
      setVisibility('hidden')
      setVisibility('visible')
    })
    expect(getUserMedia).toHaveBeenCalledTimes(1)

    // The retry button does; once allowed, the denial is gone
    getUserMedia.mockImplementation(async () => fakeStream())
    await act(async () => {
      await result.current.start()
    })
    expect(getUserMedia).toHaveBeenCalledTimes(2)
    expect(result.current.isPermissionDenied).toBe(false)
    expect(result.current.stream).not.toBeNull()
  })
})
