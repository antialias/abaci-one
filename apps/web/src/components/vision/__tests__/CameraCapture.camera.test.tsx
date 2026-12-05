/**
 * Training capture's camera (CameraCapture shares useDeskViewCamera with the setup screen and
 * the dock): it opens Desk View by itself, lists it first, and keeps a camera picked by hand.
 */
import { act, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { installFakeMediaDevices } from '@/test/fakeMediaDevices'

vi.mock('@/hooks/useMarkerDetection', () => ({
  useMarkerDetection: () => ({ markersFound: 0, calibration: null, isCalibrated: false }),
}))
vi.mock('@/hooks/useRemoteCameraDesktop', () => ({
  useRemoteCameraDesktop: () => ({
    isPhoneConnected: false,
    latestFrame: null,
    frameRate: 0,
    currentSessionId: null,
    subscribe: () => {},
    unsubscribe: () => {},
    getPersistedSessionId: () => null,
    clearSession: () => {},
    setPhoneFrameMode: () => {},
  }),
}))
vi.mock('@/lib/vision/arucoDetection', () => ({
  detectMarkersFromCanvas: () => null,
  initArucoDetector: () => {},
  isArucoAvailable: () => false,
  loadAruco: async () => {},
}))
vi.mock('../RemoteCameraQRCode', () => ({ RemoteCameraQRCode: () => null }))
vi.mock('../VisionCameraFeed', () => ({ VisionCameraFeed: () => null }))

import { CameraCapture } from '../CameraCapture'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const selector = () =>
  document.querySelector('[data-element="camera-selector"]') as HTMLSelectElement

describe("CameraCapture's camera", () => {
  it('opens Desk View by itself, lists it first, and keeps a camera picked by hand', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {})
    const devices = installFakeMediaDevices([
      { deviceId: 'facetime', label: 'FaceTime HD Camera' },
      { deviceId: 'desk', label: 'iPhone Desk View Camera' },
    ])
    render(<CameraCapture />)
    await act(async () => {})

    expect(devices.calls).toEqual(['open:default', 'list', 'open:desk'])
    expect(selector().value).toBe('desk')
    expect([...selector().options].map((o) => o.value)).toEqual(['desk', 'facetime'])

    await act(async () => {
      fireEvent.change(selector(), { target: { value: 'facetime' } })
    })
    expect(devices.calls.slice(3)).toEqual(['open:facetime', 'list'])
    expect(selector().value).toBe('facetime')
  })
})
