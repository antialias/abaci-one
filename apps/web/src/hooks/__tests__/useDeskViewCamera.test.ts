/**
 * Which camera useDeskViewCamera opens, and opening it again, against a fake mediaDevices that
 * hides labels until a camera is open (as Safari does).
 */
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeMediaDevices, type FakeMediaDevices } from '@/test/fakeMediaDevices'
import { useDeskViewCamera } from '../useDeskViewCamera'

const facetime = { deviceId: 'facetime', label: 'FaceTime HD Camera' }
const deskView = { deviceId: 'desk', label: 'iPhone Desk View Camera' }
const usb = { deviceId: 'usb', label: 'USB Camera' }

let devices: FakeMediaDevices

function render() {
  return renderHook(() => useDeskViewCamera())
}

/** The camera open now */
function openId(result: { current: ReturnType<typeof useDeskViewCamera> }) {
  return result.current.videoStream?.getVideoTracks()[0]?.getSettings().deviceId
}

function setVisibility(state: DocumentVisibilityState) {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state)
  document.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'info').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('choosing the camera', () => {
  it('opens before listing, then switches to Desk View once labels show', async () => {
    devices = installFakeMediaDevices([facetime, deskView])
    const { result } = render()
    await act(() => result.current.requestCamera())

    // Opened first (labels hidden until then), listed after, then the switch
    expect(devices.calls).toEqual(['open:default', 'list', 'open:desk'])
    expect(openId(result)).toBe('desk')
    expect(result.current.isDeskViewDetected).toBe(true)
    expect(result.current.currentDevice?.label).toBe(deskView.label)
    expect(result.current.preferred).toEqual({
      deviceId: 'desk',
      label: deskView.label,
      byHand: false,
    })
    // The first camera opened is let go
    expect(devices.streams[0].track.readyState).toBe('ended')
  })

  it('lists Desk View first', async () => {
    devices = installFakeMediaDevices([facetime, usb, deskView])
    const { result } = render()
    await act(() => result.current.requestCamera())
    expect(result.current.availableDevices.map((d) => d.deviceId)).toEqual([
      'desk',
      'facetime',
      'usb',
    ])
  })

  it('keeps a camera picked by hand, with Desk View there', async () => {
    devices = installFakeMediaDevices([facetime, deskView])
    const { result } = render()
    await act(() => result.current.requestCamera('facetime'))
    expect(devices.calls).toEqual(['open:facetime', 'list'])
    expect(openId(result)).toBe('facetime')
    expect(result.current.preferred).toEqual({
      deviceId: 'facetime',
      label: facetime.label,
      byHand: true,
    })
  })

  it('keeps a remembered camera picked by hand, and does not switch when Desk View comes', async () => {
    devices = installFakeMediaDevices([facetime])
    const { result } = render()
    await act(() =>
      result.current.requestCamera('facetime', { label: facetime.label, byHand: true })
    )
    await act(async () => devices.setCameras([facetime, deskView]))
    expect(openId(result)).toBe('facetime')
    expect(devices.calls.filter((c) => c.startsWith('open'))).toEqual(['open:facetime'])
  })

  it('switches to Desk View in place of a remembered camera chosen for the person', async () => {
    devices = installFakeMediaDevices([facetime, deskView])
    const { result } = render()
    await act(() =>
      result.current.requestCamera('facetime', { label: facetime.label, byHand: false })
    )
    expect(openId(result)).toBe('desk')
  })

  it('switches to a Desk View camera that comes later, when the person chose none', async () => {
    devices = installFakeMediaDevices([facetime])
    const { result } = render()
    await act(() => result.current.requestCamera())
    expect(openId(result)).toBe('facetime')
    await act(async () => devices.setCameras([facetime, deskView]))
    expect(openId(result)).toBe('desk')
    expect(result.current.preferred?.byHand).toBe(false)
  })

  it('finds a remembered camera by its label when its id is gone', async () => {
    // Safari gave the cameras new ids; the default is another camera
    devices = installFakeMediaDevices([usb, { deviceId: 'facetime-2', label: facetime.label }])
    const { result } = render()
    await act(() =>
      result.current.requestCamera('facetime', { label: facetime.label, byHand: true })
    )
    expect(devices.calls).toEqual(['open:facetime', 'open:default', 'list', 'open:facetime-2'])
    expect(openId(result)).toBe('facetime-2')
    expect(result.current.error).toBeNull()
    // Remembered under its new id
    expect(result.current.preferred).toEqual({
      deviceId: 'facetime-2',
      label: facetime.label,
      byHand: true,
    })
  })

  it('falls back to the default when neither id nor label is there, and keeps the pick', async () => {
    devices = installFakeMediaDevices([usb])
    const { result } = render()
    await act(() =>
      result.current.requestCamera('facetime', { label: facetime.label, byHand: true })
    )
    expect(openId(result)).toBe('usb')
    expect(result.current.error).toBeNull()
    // Still the person's camera, for when it comes back
    expect(result.current.preferred).toEqual({
      deviceId: 'facetime',
      label: facetime.label,
      byHand: true,
    })
    await act(async () => devices.setCameras([usb, facetime]))
    expect(openId(result)).toBe('facetime')
  })

  it('falls back to Desk View when neither id nor label is there', async () => {
    devices = installFakeMediaDevices([usb, deskView])
    const { result } = render()
    await act(() =>
      result.current.requestCamera('facetime', { label: facetime.label, byHand: true })
    )
    expect(openId(result)).toBe('desk')
    expect(result.current.error).toBeNull()
  })

  it('says why when no camera opens', async () => {
    devices = installFakeMediaDevices([facetime])
    devices.failWith = { name: 'NotAllowedError' }
    const { result } = render()
    await act(() => result.current.requestCamera())
    expect(result.current.error).toBe('NotAllowedError')
    expect(result.current.videoStream).toBeNull()
  })
})

describe('when a switch goes wrong, or two cameras could serve', () => {
  it('keeps the first camera when Desk View will not open, and does not try it again', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    devices = installFakeMediaDevices([facetime, deskView])
    devices.failFor.set('desk', { name: 'NotReadableError' })
    const { result } = render()
    await act(() => result.current.requestCamera())
    expect(devices.calls).toEqual(['open:default', 'list', 'open:desk', 'open:facetime'])
    expect(openId(result)).toBe('facetime')
    expect(result.current.error).toBeNull()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0])).toContain('NotReadableError')

    // The cameras change: Desk View is not tried again on this page
    await act(async () => devices.setCameras([facetime, deskView]))
    expect(devices.calls.filter((c) => c === 'open:desk')).toHaveLength(1)
    expect(openId(result)).toBe('facetime')
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it("keeps the person's pick when Desk View comes to stand in for it", async () => {
    devices = installFakeMediaDevices([usb])
    const { result } = render()
    await act(() =>
      result.current.requestCamera('facetime', { label: facetime.label, byHand: true })
    )
    expect(openId(result)).toBe('usb')
    await act(async () => devices.setCameras([usb, deskView]))
    expect(openId(result)).toBe('desk')
    expect(result.current.preferred).toEqual({
      deviceId: 'facetime',
      label: facetime.label,
      byHand: true,
    })
    // And it is the person's camera that opens when it comes back
    await act(async () => devices.setCameras([usb, deskView, facetime]))
    expect(openId(result)).toBe('facetime')
  })

  it('keeps the Desk View camera open when another Desk View camera is listed first', async () => {
    const otherDesk = { deviceId: 'desk-2', label: 'iPad Desk View Camera' }
    devices = installFakeMediaDevices([facetime, deskView])
    const { result } = render()
    await act(() => result.current.requestCamera())
    expect(openId(result)).toBe('desk')
    await act(async () => devices.setCameras([otherDesk, facetime, deskView]))
    expect(openId(result)).toBe('desk')
    expect(devices.calls.filter((c) => c.startsWith('open'))).toHaveLength(2)
  })

  it('says in the console which camera opened, for a trial', async () => {
    devices = installFakeMediaDevices([facetime])
    const { result } = render()
    await act(() => result.current.requestCamera('facetime'))
    expect(console.info).toHaveBeenCalledWith(
      '[vision] camera',
      expect.objectContaining({
        chosen: 'facetime',
        settingsDeviceId: 'facetime',
        label: facetime.label,
        byHand: true,
      })
    )
  })
})

describe('opening a camera again whose picture stopped', () => {
  async function stopped() {
    devices = installFakeMediaDevices([facetime, deskView])
    const hook = render()
    await act(() => hook.result.current.requestCamera('facetime'))
    const first = hook.result.current.videoStream
    devices.streams.at(-1)!.track.end()
    return { ...hook, first }
  }

  it('opens it again when the cameras change', async () => {
    const { result, first } = await stopped()
    await act(async () => devices.setCameras([facetime, deskView]))
    expect(result.current.videoStream).not.toBe(first)
    expect(openId(result)).toBe('facetime')
    expect(devices.streams.at(-1)!.track.readyState).toBe('live')
  })

  it('opens it again when the page is shown again, not while hidden', async () => {
    const { result, first } = await stopped()
    await act(async () => setVisibility('hidden'))
    expect(result.current.videoStream).toBe(first)
    await act(async () => setVisibility('visible'))
    expect(result.current.videoStream).not.toBe(first)
    expect(openId(result)).toBe('facetime')
  })

  it('opens it again on reopen()', async () => {
    const { result, first } = await stopped()
    await act(async () => result.current.reopen())
    expect(result.current.videoStream).not.toBe(first)
  })

  it('leaves a working camera alone, and a stopped one that was stopped on purpose', async () => {
    devices = installFakeMediaDevices([facetime])
    const { result } = render()
    await act(() => result.current.requestCamera('facetime'))
    await act(async () => setVisibility('visible'))
    expect(devices.getUserMedia).toHaveBeenCalledTimes(1)
    act(() => result.current.stopCamera())
    await act(async () => setVisibility('visible'))
    await act(async () => devices.setCameras([facetime]))
    expect(devices.getUserMedia).toHaveBeenCalledTimes(1)
  })

  it('keeps the stopped picture, quietly, when the camera will not open yet', async () => {
    const { result, first } = await stopped()
    devices.failWith = { name: 'NotFoundError' }
    await act(async () => setVisibility('visible'))
    expect(result.current.videoStream).toBe(first)
    expect(result.current.error).toBeNull()
    // And opens it when the camera comes
    devices.failWith = null
    await act(async () => devices.setCameras([facetime]))
    expect(openId(result)).toBe('facetime')
  })
})
