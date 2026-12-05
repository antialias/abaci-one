/**
 * Unit tests for MyAbacusContext vision functionality
 */
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MyAbacusProvider, useMyAbacus, type VisionFrameData } from '../MyAbacusContext'

// Mock localStorage
const localStorageMock = (() => {
  let store: Record<string, string> = {}
  return {
    getItem: vi.fn((key: string) => store[key] || null),
    setItem: vi.fn((key: string, value: string) => {
      store[key] = value
    }),
    removeItem: vi.fn((key: string) => {
      delete store[key]
    }),
    clear: vi.fn(() => {
      store = {}
    }),
  }
})()

Object.defineProperty(window, 'localStorage', { value: localStorageMock })

describe('MyAbacusContext - vision functionality', () => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MyAbacusProvider>{children}</MyAbacusProvider>
  )

  beforeEach(() => {
    vi.clearAllMocks()
    localStorageMock.clear()
  })

  describe('enabled is remembered per device', () => {
    const KEY = 'abacus-vision-config'

    it('a camera switched on stays on after a page load', () => {
      localStorageMock.setItem(
        KEY,
        JSON.stringify({ enabled: true, activeCameraSource: 'phone', remoteCameraSessionId: 's1' })
      )
      const { result } = renderHook(() => useMyAbacus(), { wrapper })
      expect(result.current.visionConfig.enabled).toBe(true)
      expect(result.current.isVisionSetupComplete).toBe(true)
    })

    it('a camera switched off stays off', () => {
      localStorageMock.setItem(
        KEY,
        JSON.stringify({ enabled: false, activeCameraSource: 'phone', remoteCameraSessionId: 's1' })
      )
      const { result } = renderHook(() => useMyAbacus(), { wrapper })
      expect(result.current.visionConfig.enabled).toBe(false)
    })

    it('switching it on is saved, and read back by the next load', () => {
      localStorageMock.setItem(
        KEY,
        JSON.stringify({ activeCameraSource: 'phone', remoteCameraSessionId: 's1' })
      )
      const first = renderHook(() => useMyAbacus(), { wrapper })
      expect(first.result.current.visionConfig.enabled).toBe(false)
      act(() => {
        first.result.current.setVisionEnabled(true)
      })
      first.unmount()

      const second = renderHook(() => useMyAbacus(), { wrapper })
      expect(second.result.current.visionConfig.enabled).toBe(true)
    })

    it('only a real true counts', () => {
      localStorageMock.setItem(KEY, JSON.stringify({ enabled: 'yes', activeCameraSource: 'phone' }))
      const { result } = renderHook(() => useMyAbacus(), { wrapper })
      expect(result.current.visionConfig.enabled).toBe(false)
    })
  })

  describe('visionConfig state', () => {
    it('starts with vision disabled', () => {
      const { result } = renderHook(() => useMyAbacus(), { wrapper })

      expect(result.current.visionConfig.enabled).toBe(false)
    })

    it('starts with null cameraDeviceId', () => {
      const { result } = renderHook(() => useMyAbacus(), { wrapper })

      expect(result.current.visionConfig.cameraDeviceId).toBeNull()
    })

    it('starts with null remoteCameraSessionId', () => {
      const { result } = renderHook(() => useMyAbacus(), { wrapper })

      expect(result.current.visionConfig.remoteCameraSessionId).toBeNull()
    })
  })

  describe('isVisionSetupComplete', () => {
    it('returns false when camera is not set', () => {
      const { result } = renderHook(() => useMyAbacus(), { wrapper })

      expect(result.current.isVisionSetupComplete).toBe(false)
    })

    it('returns false when calibration is not set', () => {
      const { result } = renderHook(() => useMyAbacus(), { wrapper })

      act(() => {
        result.current.setVisionCamera('camera-123')
      })

      expect(result.current.isVisionSetupComplete).toBe(false)
    })

    it('returns true when camera source and device are set', () => {
      const { result } = renderHook(() => useMyAbacus(), { wrapper })

      act(() => {
        result.current.setVisionCameraSource('local')
        result.current.setVisionCamera('camera-123')
      })

      expect(result.current.isVisionSetupComplete).toBe(true)
    })
  })

  describe('setVisionEnabled', () => {
    it('enables vision mode', () => {
      const { result } = renderHook(() => useMyAbacus(), { wrapper })

      act(() => {
        result.current.setVisionEnabled(true)
      })

      expect(result.current.visionConfig.enabled).toBe(true)
    })

    it('disables vision mode', () => {
      const { result } = renderHook(() => useMyAbacus(), { wrapper })

      act(() => {
        result.current.setVisionEnabled(true)
      })

      act(() => {
        result.current.setVisionEnabled(false)
      })

      expect(result.current.visionConfig.enabled).toBe(false)
    })

    it('persists to localStorage', () => {
      const { result } = renderHook(() => useMyAbacus(), { wrapper })

      act(() => {
        result.current.setVisionEnabled(true)
      })

      expect(localStorageMock.setItem).toHaveBeenCalledWith(
        'abacus-vision-config',
        expect.stringContaining('"enabled":true')
      )
    })
  })

  describe('setVisionCamera', () => {
    it('sets camera device ID', () => {
      const { result } = renderHook(() => useMyAbacus(), { wrapper })

      act(() => {
        result.current.setVisionCamera('camera-device-123')
      })

      expect(result.current.visionConfig.cameraDeviceId).toBe('camera-device-123')
    })

    it('clears camera device ID when set to null', () => {
      const { result } = renderHook(() => useMyAbacus(), { wrapper })

      act(() => {
        result.current.setVisionCamera('camera-123')
      })

      act(() => {
        result.current.setVisionCamera(null)
      })

      expect(result.current.visionConfig.cameraDeviceId).toBeNull()
    })

    it('persists to localStorage', () => {
      const { result } = renderHook(() => useMyAbacus(), { wrapper })

      act(() => {
        result.current.setVisionCamera('camera-abc')
      })

      expect(localStorageMock.setItem).toHaveBeenCalledWith(
        'abacus-vision-config',
        expect.stringContaining('"cameraDeviceId":"camera-abc"')
      )
    })

    it("remembers the camera's label and who chose it, and forgets both with the camera", () => {
      const { result } = renderHook(() => useMyAbacus(), { wrapper })

      act(() => {
        result.current.setVisionCamera('camera-abc', { label: 'Desk View', pickedByHand: false })
      })
      expect(result.current.visionConfig).toMatchObject({
        cameraDeviceId: 'camera-abc',
        cameraLabel: 'Desk View',
        cameraPickedByHand: false,
      })
      expect(localStorageMock.setItem).toHaveBeenLastCalledWith(
        'abacus-vision-config',
        expect.stringContaining('"cameraLabel":"Desk View"')
      )

      // A new id alone keeps the label
      act(() => {
        result.current.setVisionCamera('camera-def')
      })
      expect(result.current.visionConfig.cameraLabel).toBe('Desk View')

      act(() => {
        result.current.setVisionCamera(null)
      })
      expect(result.current.visionConfig.cameraLabel).toBeNull()
      expect(result.current.visionConfig.cameraPickedByHand).toBeUndefined()
    })
  })

  describe('setVisionRemoteSession', () => {
    it('sets remote camera session ID', () => {
      const { result } = renderHook(() => useMyAbacus(), { wrapper })

      act(() => {
        result.current.setVisionRemoteSession('remote-session-456')
      })

      expect(result.current.visionConfig.remoteCameraSessionId).toBe('remote-session-456')
    })

    it('clears remote session when set to null', () => {
      const { result } = renderHook(() => useMyAbacus(), { wrapper })

      act(() => {
        result.current.setVisionRemoteSession('session-123')
      })

      act(() => {
        result.current.setVisionRemoteSession(null)
      })

      expect(result.current.visionConfig.remoteCameraSessionId).toBeNull()
    })
  })

  describe('vision setup modal', () => {
    it('starts with modal closed', () => {
      const { result } = renderHook(() => useMyAbacus(), { wrapper })

      expect(result.current.isVisionSetupOpen).toBe(false)
    })

    it('opens the setup modal', () => {
      const { result } = renderHook(() => useMyAbacus(), { wrapper })

      act(() => {
        result.current.openVisionSetup()
      })

      expect(result.current.isVisionSetupOpen).toBe(true)
    })

    it('closes the setup modal', () => {
      const { result } = renderHook(() => useMyAbacus(), { wrapper })

      act(() => {
        result.current.openVisionSetup()
      })

      act(() => {
        result.current.closeVisionSetup()
      })

      expect(result.current.isVisionSetupOpen).toBe(false)
    })
  })

  describe('vision frame callback', () => {
    it('setVisionFrameCallback sets the callback', () => {
      const { result } = renderHook(() => useMyAbacus(), { wrapper })

      const callback = vi.fn()

      act(() => {
        result.current.setVisionFrameCallback(callback)
      })

      // The callback should be stored (we can verify by emitting a frame)
      const frame: VisionFrameData = {
        imageData: 'test',
        detectedValue: 123,
        confidence: 0.9,
      }

      act(() => {
        result.current.emitVisionFrame(frame)
      })

      expect(callback).toHaveBeenCalledWith(frame)
    })

    it('emitVisionFrame calls the registered callback', () => {
      const { result } = renderHook(() => useMyAbacus(), { wrapper })

      const callback = vi.fn()

      act(() => {
        result.current.setVisionFrameCallback(callback)
      })

      const frame: VisionFrameData = {
        imageData: 'base64data',
        detectedValue: 456,
        confidence: 0.85,
      }

      act(() => {
        result.current.emitVisionFrame(frame)
      })

      expect(callback).toHaveBeenCalledTimes(1)
      expect(callback).toHaveBeenCalledWith(frame)
    })

    it('emitVisionFrame does nothing when no callback is set', () => {
      const { result } = renderHook(() => useMyAbacus(), { wrapper })

      // This should not throw
      const frame: VisionFrameData = {
        imageData: 'test',
        detectedValue: 123,
        confidence: 0.9,
      }

      expect(() => {
        act(() => {
          result.current.emitVisionFrame(frame)
        })
      }).not.toThrow()
    })

    it('clearing callback stops emissions', () => {
      const { result } = renderHook(() => useMyAbacus(), { wrapper })

      const callback = vi.fn()

      act(() => {
        result.current.setVisionFrameCallback(callback)
      })

      act(() => {
        result.current.setVisionFrameCallback(null)
      })

      const frame: VisionFrameData = {
        imageData: 'test',
        detectedValue: 123,
        confidence: 0.9,
      }

      act(() => {
        result.current.emitVisionFrame(frame)
      })

      expect(callback).not.toHaveBeenCalled()
    })

    it('handles null detectedValue in frame', () => {
      const { result } = renderHook(() => useMyAbacus(), { wrapper })

      const callback = vi.fn()

      act(() => {
        result.current.setVisionFrameCallback(callback)
      })

      const frame: VisionFrameData = {
        imageData: 'test',
        detectedValue: null,
        confidence: 0,
      }

      act(() => {
        result.current.emitVisionFrame(frame)
      })

      expect(callback).toHaveBeenCalledWith({
        imageData: 'test',
        detectedValue: null,
        confidence: 0,
      })
    })
  })

  describe('localStorage persistence', () => {
    it('loads saved config from localStorage on mount, and drops an old calibration grid', () => {
      const savedConfig = {
        enabled: false, // Always starts disabled per the code logic
        cameraDeviceId: 'saved-camera',
        calibration: {
          roi: { x: 0, y: 0, width: 100, height: 100 },
          columnCount: 5,
          columnDividers: [],
          rotation: 0,
        },
        remoteCameraSessionId: 'saved-session',
      }

      localStorageMock.getItem.mockReturnValueOnce(JSON.stringify(savedConfig))

      const { result } = renderHook(() => useMyAbacus(), { wrapper })

      // Wait for effect to run
      expect(result.current.visionConfig.cameraDeviceId).toBe('saved-camera')
      // Note: enabled is always false on load per the implementation
      expect(result.current.visionConfig.enabled).toBe(false)
      // An older page's marker calibration is read and ignored
      expect(result.current.visionConfig).not.toHaveProperty('calibration')
    })

    it('handles corrupted localStorage gracefully', () => {
      localStorageMock.getItem.mockReturnValueOnce('invalid json {{{')

      // Should not throw
      const { result } = renderHook(() => useMyAbacus(), { wrapper })

      expect(result.current.visionConfig).toBeDefined()
      expect(result.current.visionConfig.enabled).toBe(false)
    })
  })

  describe('negative cases', () => {
    it('throws when useMyAbacus is used outside provider', () => {
      // Using renderHook without the wrapper should throw
      expect(() => {
        renderHook(() => useMyAbacus())
      }).toThrow('useMyAbacus must be used within MyAbacusProvider')
    })
  })
})
