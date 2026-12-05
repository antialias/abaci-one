/**
 * @vitest-environment node
 *
 * The pairing routes: creation needs a viewer, records it as the maker and,
 * when asked, hands the phone token out; the status check gives the token
 * back to the maker or an admin, answers the phone (token in a header) and
 * refuses anyone else. The real in-memory
 * session manager; the viewer and role are stubbed.
 */

import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getUserId, role } = vi.hoisted(() => ({
  getUserId: vi.fn(async (): Promise<string> => ''),
  role: { current: 'guest' as 'guest' | 'user' | 'admin' },
}))
vi.mock('@/lib/viewer', () => ({ getUserId }))
vi.mock('@/lib/auth/withAuth', () => ({
  withAuth:
    (handler: (req: NextRequest, ctx: unknown) => Promise<Response>) => (req: NextRequest) =>
      handler(req, {
        userId: '',
        userEmail: null,
        userRole: role.current,
        params: Promise.resolve({}),
      }),
}))

import { getRemoteCameraSession } from '@/lib/remote-camera/session-manager'
import { GET, POST } from '../route'

/** The POST a kid's screen makes now: it asks for a phone token. */
const create = () =>
  POST(
    new NextRequest('http://localhost/api/remote-camera', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phoneToken: true }),
    })
  )
/** The POST a kid's screen opened before the token makes: no body. */
const createOldStyle = () =>
  POST(new NextRequest('http://localhost/api/remote-camera', { method: 'POST' }))
const status = (sessionId: string, token?: string) =>
  GET(
    new NextRequest(`http://localhost/api/remote-camera?sessionId=${sessionId}`, {
      headers: token === undefined ? {} : { 'x-remote-camera-token': token },
    })
  )

beforeEach(() => {
  globalThis.__remoteCameraSessions?.clear()
  getUserId.mockReset()
  role.current = 'guest'
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

describe('/api/remote-camera', () => {
  it('POST records the viewer as the maker and returns the phone token once', async () => {
    getUserId.mockResolvedValue('kid-screen-user')
    const res = await create()
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.phoneToken).toMatch(/^[A-Za-z0-9_-]{43}$/)
    const stored = await getRemoteCameraSession(body.sessionId)
    expect(stored).toMatchObject({ createdBy: 'kid-screen-user', phoneToken: body.phoneToken })
  })

  it('POST with no viewer is refused (401) and makes no pairing', async () => {
    getUserId.mockRejectedValue(new Error('No valid viewer session found'))
    const res = await create()
    expect(res.status).toBe(401)
    expect(await res.json()).not.toHaveProperty('sessionId')
    expect(globalThis.__remoteCameraSessions?.size ?? 0).toBe(0)
    expect((await createOldStyle()).status).toBe(401)
  })

  it("an old-style POST (a kid's screen from before the token) makes a pairing with no token, maker recorded", async () => {
    getUserId.mockResolvedValue('kid-screen-user')
    const res = await createOldStyle()
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.phoneToken).toBeUndefined()
    const stored = await getRemoteCameraSession(body.sessionId)
    expect(stored?.createdBy).toBe('kid-screen-user')
    expect(stored).not.toHaveProperty('phoneToken')
    // Its phone, with no token in the URL, checks the pairing as before.
    getUserId.mockResolvedValue('phone-guest')
    expect((await status(body.sessionId)).status).toBe(200)
  })

  it('a body that is not JSON, or does not ask, gets no token', async () => {
    getUserId.mockResolvedValue('kid-screen-user')
    for (const body of ['not json', JSON.stringify({ phoneToken: 'yes' }), JSON.stringify(null)]) {
      const res = await POST(
        new NextRequest('http://localhost/api/remote-camera', { method: 'POST', body })
      )
      expect(res.status).toBe(200)
      expect((await res.json()).phoneToken).toBeUndefined()
    }
  })

  describe('GET', () => {
    let sessionId: string
    let phoneToken: string
    beforeEach(async () => {
      getUserId.mockResolvedValue('kid-screen-user')
      ;({ sessionId, phoneToken } = await (await create()).json())
    })

    it('gives the maker the token back (the QR after a reload)', async () => {
      const res = await status(sessionId)
      expect(res.status).toBe(200)
      expect(await res.json()).toMatchObject({ sessionId, phoneConnected: false, phoneToken })
    })

    it('answers the phone with the right token, without the token', async () => {
      getUserId.mockResolvedValue('phone-guest')
      const res = await status(sessionId, phoneToken)
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body).toMatchObject({ sessionId, phoneConnected: false })
      expect(body).not.toHaveProperty('phoneToken')
    })

    it('refuses a wrong or missing token (403, so the phone shows "scan again")', async () => {
      getUserId.mockResolvedValue('phone-guest')
      expect((await status(sessionId, 'wrong')).status).toBe(403)
      expect((await status(sessionId, '')).status).toBe(403)
      expect((await status(sessionId)).status).toBe(403)
    })

    it('a wrong token is refused even from the maker', async () => {
      expect((await status(sessionId, 'wrong')).status).toBe(403)
    })

    it("gives an admin the token too (an admin's QR works for any pairing)", async () => {
      getUserId.mockResolvedValue('an-admin')
      role.current = 'admin'
      const res = await status(sessionId)
      expect(res.status).toBe(200)
      expect(await res.json()).toMatchObject({ sessionId, phoneToken })
    })

    it('a signed-in non-admin who is not the maker is refused', async () => {
      getUserId.mockResolvedValue('another-parent')
      role.current = 'user'
      expect((await status(sessionId)).status).toBe(403)
    })

    it('an old pairing (no token) answers anyone, as before', async () => {
      const stored = (await getRemoteCameraSession(sessionId))!
      delete stored.phoneToken
      delete stored.createdBy
      getUserId.mockResolvedValue('phone-guest')
      expect((await status(sessionId)).status).toBe(200)
    })

    it('404 for a pairing that is gone', async () => {
      expect((await status('no-such-pairing', phoneToken)).status).toBe(404)
    })
  })
})
