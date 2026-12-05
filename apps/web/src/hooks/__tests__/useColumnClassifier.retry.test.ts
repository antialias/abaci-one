/**
 * useColumnClassifier: a model found unavailable is asked again after
 * RETRY_AFTER_FAILURE_MS, lazily (on the next preload), not latched for the
 * life of the page.
 */

import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RETRY_AFTER_FAILURE_MS } from '@/lib/vision/activeModel'
import { useColumnClassifier } from '../useColumnClassifier'

const { preloadModel } = vi.hoisted(() => ({ preloadModel: vi.fn<() => Promise<boolean>>() }))

vi.mock('@/lib/vision/columnClassifier', () => ({
  preloadModel,
  isModelLoaded: () => false,
  classifyColumn: vi.fn(),
  classifyColumns: vi.fn(),
  disposeModel: vi.fn(),
  resetModelState: vi.fn(),
}))

describe('useColumnClassifier retry', () => {
  let now = 10_000_000
  beforeEach(() => {
    now = 10_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    preloadModel.mockReset()
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('asks again once the retry interval has passed, and then loads', async () => {
    preloadModel.mockResolvedValueOnce(false).mockResolvedValue(true)
    const { result } = renderHook(() => useColumnClassifier())

    await act(async () => {
      expect(await result.current.preload()).toBe(false)
    })
    expect(result.current.isModelUnavailable).toBe(true)
    expect(result.current.isModelLoaded).toBe(false)

    // Within the interval: answered from memory, no new ask
    now += RETRY_AFTER_FAILURE_MS - 1
    await act(async () => {
      expect(await result.current.preload()).toBe(false)
    })
    expect(preloadModel).toHaveBeenCalledTimes(1)

    // After it: the next preload asks again, and the model loads
    now += 1
    await act(async () => {
      expect(await result.current.preload()).toBe(true)
    })
    expect(preloadModel).toHaveBeenCalledTimes(2)
    expect(result.current.isModelLoaded).toBe(true)
    expect(result.current.isModelUnavailable).toBe(false)
  })

  it('a thrown load is retried the same way', async () => {
    preloadModel.mockRejectedValueOnce(new Error('network')).mockResolvedValue(true)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { result } = renderHook(() => useColumnClassifier())

    await act(async () => {
      expect(await result.current.preload()).toBe(false)
    })
    expect(result.current.isModelUnavailable).toBe(true)
    now += RETRY_AFTER_FAILURE_MS
    await act(async () => {
      expect(await result.current.preload()).toBe(true)
    })
  })
})
