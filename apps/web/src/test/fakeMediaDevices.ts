/**
 * A fake navigator.mediaDevices for camera tests, behaving as Safari does in the ways that
 * matter: cameras' labels are hidden until a camera has been opened, an asked-for id that is not
 * there fails with OverconstrainedError, and the default camera is the first listed.
 */
import { vi } from 'vitest'

export interface FakeCamera {
  deviceId: string
  label: string
}

export interface FakeTrack {
  readyState: 'live' | 'ended'
  deviceId: string
  stop: () => void
  /** The camera stops giving pictures (unplugged, the lid closed) */
  end: () => void
  getSettings: () => { deviceId: string }
  getCapabilities: () => Record<string, unknown>
  applyConstraints: () => Promise<void>
  addEventListener: (type: string, fn: () => void) => void
  removeEventListener: (type: string, fn: () => void) => void
}

export interface FakeStream {
  track: FakeTrack
  getTracks: () => FakeTrack[]
  getVideoTracks: () => FakeTrack[]
}

export class FakeMediaDevices extends EventTarget {
  cameras: FakeCamera[]
  /** Whether a camera has been opened, so labels show */
  granted = false
  /** Each call, in order: 'open:<id or default>' or 'list' */
  calls: string[] = []
  /** Every stream given */
  streams: FakeStream[] = []
  /** When set, getUserMedia fails with this */
  failWith: { name: string } | null = null
  /** Cameras that are listed but will not open, and the error each fails with */
  failFor = new Map<string, { name: string }>()

  constructor(cameras: FakeCamera[]) {
    super()
    this.cameras = cameras
  }

  /** Cameras now listed (one came or went); says so as the browser does */
  setCameras(cameras: FakeCamera[]) {
    this.cameras = cameras
    this.dispatchEvent(new Event('devicechange'))
  }

  enumerateDevices = vi.fn(async () => {
    this.calls.push('list')
    return this.cameras.map((c) => ({
      deviceId: c.deviceId,
      groupId: '',
      kind: 'videoinput' as const,
      label: this.granted ? c.label : '',
      toJSON() {
        return this
      },
    }))
  })

  getUserMedia = vi.fn(async (constraints: MediaStreamConstraints) => {
    const video = constraints.video as { deviceId?: { exact?: string } }
    const wanted = video?.deviceId?.exact
    this.calls.push(`open:${wanted ?? 'default'}`)
    if (this.failWith) throw Object.assign(new Error(this.failWith.name), this.failWith)
    const camera = wanted ? this.cameras.find((c) => c.deviceId === wanted) : this.cameras[0]
    if (!camera) {
      throw Object.assign(new Error('no such camera'), {
        name: wanted ? 'OverconstrainedError' : 'NotFoundError',
      })
    }
    const fails = this.failFor.get(camera.deviceId)
    if (fails) throw Object.assign(new Error(fails.name), fails)
    this.granted = true
    const listeners = new Set<() => void>()
    const track: FakeTrack = {
      readyState: 'live',
      deviceId: camera.deviceId,
      stop() {
        track.readyState = 'ended'
      },
      end() {
        track.readyState = 'ended'
        for (const fn of listeners) fn()
      },
      getSettings: () => ({ deviceId: camera.deviceId }),
      getCapabilities: () => ({}),
      applyConstraints: async () => {},
      addEventListener: (type, fn) => {
        if (type === 'ended') listeners.add(fn)
      },
      removeEventListener: (type, fn) => {
        if (type === 'ended') listeners.delete(fn)
      },
    }
    const stream: FakeStream = { track, getTracks: () => [track], getVideoTracks: () => [track] }
    this.streams.push(stream)
    return stream as unknown as MediaStream
  })
}

/** Install a fake mediaDevices (undo with vi.unstubAllGlobals) */
export function installFakeMediaDevices(
  cameras: FakeCamera[],
  extra: Partial<Navigator> = {}
): FakeMediaDevices {
  const devices = new FakeMediaDevices(cameras)
  vi.stubGlobal('navigator', { ...navigator, mediaDevices: devices, ...extra })
  return devices
}
