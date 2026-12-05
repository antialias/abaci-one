/**
 * useScreenWakeLock keeps the phone's screen on while streaming, takes the lock again when the page
 * is shown, and is harmless where the API is missing or refuses.
 */

import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useScreenWakeLock } from '../useScreenWakeLock'

class FakeSentinel extends EventTarget {
  released = false
  release = vi.fn(async () => {
    this.released = true
  })
  /** The browser drops the lock (the page hidden) */
  drop() {
    this.released = true
    this.dispatchEvent(new Event('release'))
  }
}

let visibility: DocumentVisibilityState = 'visible'
function setVisibility(state: DocumentVisibilityState) {
  visibility = state
  document.dispatchEvent(new Event('visibilitychange'))
}

let sentinels: FakeSentinel[] = []
const request = vi.fn()

function installWakeLock(value: unknown) {
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value })
}

beforeEach(() => {
  visibility = 'visible'
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
  sentinels = []
  request.mockReset()
  request.mockImplementation(async () => {
    const s = new FakeSentinel()
    sentinels.push(s)
    return s
  })
  installWakeLock({ request })
})

afterEach(() => {
  vi.restoreAllMocks()
  installWakeLock(undefined)
})

describe('useScreenWakeLock', () => {
  it('takes the screen lock while active, and lets it go when not', async () => {
    const { rerender } = renderHook(({ active }) => useScreenWakeLock(active), {
      initialProps: { active: false },
    })
    expect(request).not.toHaveBeenCalled()

    await act(async () => rerender({ active: true }))
    expect(request).toHaveBeenCalledWith('screen')
    expect(sentinels).toHaveLength(1)

    await act(async () => rerender({ active: false }))
    expect(sentinels[0].release).toHaveBeenCalled()
  })

  it('takes it again when the page is shown after the browser dropped it', async () => {
    renderHook(() => useScreenWakeLock(true))
    await act(async () => {})
    expect(request).toHaveBeenCalledTimes(1)

    await act(async () => {
      setVisibility('hidden')
      sentinels[0].drop()
    })
    expect(request).toHaveBeenCalledTimes(1) // not while hidden

    await act(async () => setVisibility('visible'))
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('does not take a second lock while it holds one', async () => {
    renderHook(() => useScreenWakeLock(true))
    await act(async () => {})
    await act(async () => setVisibility('visible'))
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('a refused request is harmless, and is tried again on the next show', async () => {
    request.mockRejectedValueOnce(new DOMException('low battery', 'NotAllowedError'))
    renderHook(() => useScreenWakeLock(true))
    await act(async () => {})
    expect(sentinels).toHaveLength(0)
    await act(async () => {
      setVisibility('hidden')
      setVisibility('visible')
    })
    expect(sentinels).toHaveLength(1)
  })

  it('does nothing where there is no Wake Lock API', async () => {
    installWakeLock(undefined)
    expect(() => renderHook(() => useScreenWakeLock(true))).not.toThrow()
    await act(async () => setVisibility('visible'))
    expect(request).not.toHaveBeenCalled()
  })
})
