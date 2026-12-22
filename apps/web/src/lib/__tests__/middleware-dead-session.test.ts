/**
 * @vitest-environment node
 *
 * A session cookie the server can no longer read (AUTH_SECRET was replaced, or
 * the session expired) belongs to someone who is signed out. The middleware
 * must give them a guest identity: taking the cookie's presence for a session
 * left the request with no viewer, and /practice crashed on `getUserId()`.
 */

import { encode } from 'next-auth/jwt'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { middleware } from '../../middleware'
import {
  createGuestToken,
  GUEST_COOKIE_NAME,
  GUEST_TOKEN_HEADER,
  verifyGuestToken,
} from '../guest-token'

const SESSION_COOKIE = 'authjs.session-token'
const SECRET = 'made-up-secret-for-middleware-tests-0001'
const REPLACED = 'made-up-secret-that-was-replaced-000002'

const session = (secret: string, maxAge = 3600) =>
  encode({ token: { sub: 'user-1' }, secret, salt: SESSION_COOKIE, maxAge })

function visit(path: string, cookies: Record<string, string>) {
  const cookie = Object.entries(cookies)
    .map(([name, value]) => `${name}=${value}`)
    .join('; ')
  return middleware(new NextRequest(`http://localhost:3000${path}`, { headers: { cookie } }))
}

const forwardedGuest = (res: Response) =>
  res.headers.get(`x-middleware-request-${GUEST_TOKEN_HEADER}`)

describe('middleware with a session cookie', () => {
  beforeEach(() => {
    vi.stubEnv('AUTH_SECRET', SECRET)
    vi.stubEnv('AUTH_SECRET_PREVIOUS', '')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('leaves a readable session alone: no guest is minted', async () => {
    const res = await visit('/practice', { [SESSION_COOKIE]: await session(SECRET) })
    expect(forwardedGuest(res)).toBeNull()
    expect(res.cookies.get(GUEST_COOKIE_NAME)).toBeUndefined()
  })

  it('reads a session NextAuth split over several cookies', async () => {
    const token = await session(SECRET)
    const res = await visit('/practice', {
      [`${SESSION_COOKIE}.0`]: token.slice(0, 80),
      [`${SESSION_COOKIE}.1`]: token.slice(80),
    })
    expect(forwardedGuest(res)).toBeNull()
  })

  it.each([
    ['signed with a replaced secret', () => session(REPLACED)],
    ['expired', () => session(SECRET, -3600)],
    ['not a token at all', async () => 'junk'],
  ])('gives a visitor whose session is %s a guest identity', async (_name, makeToken) => {
    const res = await visit('/practice', { [SESSION_COOKIE]: await makeToken() })
    const forwarded = forwardedGuest(res)
    expect(forwarded).toBeTruthy()
    await expect(verifyGuestToken(forwarded!)).resolves.toMatchObject({ stale: false })
    expect(res.cookies.get(GUEST_COOKIE_NAME)?.value).toBe(forwarded)
  })

  it('keeps the guest a visitor already is when their session is dead', async () => {
    const guest = await createGuestToken('my-own-sid')
    const res = await visit('/practice', {
      [SESSION_COOKIE]: await session(REPLACED),
      [GUEST_COOKIE_NAME]: guest,
    })
    expect(forwardedGuest(res)).toBe(guest)
    expect(res.cookies.get(GUEST_COOKIE_NAME)).toBeUndefined()
  })

  it('sends a dead session from the home page to /practice, like a live one', async () => {
    for (const secret of [SECRET, REPLACED]) {
      const res = await visit('/', { [SESSION_COOKIE]: await session(secret) })
      expect(new URL(res.headers.get('location')!).pathname).toBe('/practice')
    }
  })

  it('sends a dead session on an admin page to sign in', async () => {
    const res = await visit('/admin/songs', { [SESSION_COOKIE]: await session(REPLACED) })
    expect(new URL(res.headers.get('location')!).pathname).toBe('/auth/signin')
  })
})
