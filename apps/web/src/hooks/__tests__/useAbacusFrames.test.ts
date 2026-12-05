/**
 * One shape of frames from either camera: the phone's over the socket, or this computer's own.
 */
import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  remote: {} as Record<string, unknown>,
  local: {} as Record<string, unknown>,
  localStreams: [] as unknown[],
}))
vi.mock('../useRemoteCameraDesktop', () => ({ useRemoteCameraDesktop: () => h.remote }))
vi.mock('../useLocalAbacusFrames', () => ({
  useLocalAbacusFrames: (stream: unknown) => {
    h.localStreams.push(stream)
    return h.local
  },
}))

import { useAbacusFrames } from '../useAbacusFrames'

const phoneFrame = { imageData: 'phone', timestamp: 1, mode: 'cropped' }
const deskView = { imageData: 'desk', timestamp: 2, mode: 'raw' }
const localFrame = { imageData: 'local', timestamp: 3, mode: 'cropped' }
const stream = {} as MediaStream

beforeEach(() => {
  h.localStreams = []
  h.remote = {
    isPhoneConnected: true,
    latestFrame: deskView,
    latestAbacusFrame: phoneFrame,
    currentSessionId: 'phone-session',
  }
  h.local = {
    connected: true,
    latestFrame: localFrame,
    latestAbacusFrame: localFrame,
    pipeline: { pipeline: 'worker', reason: 'ok' },
    trial: 'desk-1',
  }
})

describe('useAbacusFrames', () => {
  it("the phone: the socket's frames and session, and no stream for the local camera", () => {
    const { result } = renderHook(() => useAbacusFrames({ kind: 'phone' }))
    expect(result.current).toMatchObject({
      source: 'phone',
      connected: true,
      latestFrame: deskView,
      latestAbacusFrame: phoneFrame,
      pipeline: null,
      trial: 'phone-session',
    })
    expect(result.current.remote).toBe(h.remote)
    expect(h.localStreams).toEqual([null])
  })

  it("the desk camera: this computer's frames, its pipeline and its trial, from its stream", () => {
    const { result } = renderHook(() => useAbacusFrames({ kind: 'desk', stream }))
    expect(result.current).toMatchObject({
      source: 'desk',
      connected: true,
      latestFrame: localFrame,
      latestAbacusFrame: localFrame,
      pipeline: { pipeline: 'worker', reason: 'ok' },
      trial: 'desk-1',
    })
    expect(h.localStreams).toEqual([stream])
  })

  it('the desk camera gone: not connected, even with a phone streaming', () => {
    h.local = { ...h.local, connected: false, latestFrame: null, latestAbacusFrame: null }
    const { result } = renderHook(() => useAbacusFrames({ kind: 'desk', stream: null }))
    expect(result.current.connected).toBe(false)
    expect(result.current.latestAbacusFrame).toBeNull()
  })
})
