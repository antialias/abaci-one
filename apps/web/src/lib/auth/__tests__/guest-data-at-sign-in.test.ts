/**
 * @vitest-environment node
 *
 * Students added while signed out belong to the account the visitor then signs
 * in to, new or existing. Runs the app's own NextAuth config over the emailed
 * link's real callback, against a real database: NextAuth calls a first
 * sign-in "signUp", not "signIn", and an emailed account has no `auth_accounts`
 * row, so neither can be assumed from a hand-made callback call.
 */

import { createHash } from 'node:crypto'
import { eq, sql } from 'drizzle-orm'
import { decode, encode } from 'next-auth/jwt'
import { NextRequest } from 'next/server'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.unmock('@/db')

import { db, schema } from '@/db'
import { createGuestToken, GUEST_COOKIE_NAME } from '@/lib/guest-token'
import { ensureTestSchema } from './setupTestDb'

const SECRET = 'made-up-secret-for-sign-in-tests-0000001'
const SESSION_COOKIE = 'authjs.session-token'

beforeAll(async () => {
  await ensureTestSchema()
  // Tables the merge touches that only some databases have
  for (const table of ['worksheet_mastery', 'worksheet_attempts', 'problem_attempts']) {
    await db.run(
      sql.raw(`CREATE TABLE IF NOT EXISTS ${table} (id TEXT PRIMARY KEY, user_id TEXT NOT NULL)`)
    )
  }
})

/** Follow an emailed sign-in link in a browser holding these cookies; the account signed in to. */
async function followEmailedLink(email: string, cookies: Record<string, string>) {
  const token = `link-${Math.random().toString(36).slice(2)}`
  await db.insert(schema.verificationTokens).values({
    identifier: email,
    token: createHash('sha256').update(`${token}${SECRET}`).digest('hex'),
    expires: new Date(Date.now() + 60_000),
  })

  // Fresh module per call: NextAuth reads the env when the config is built
  vi.resetModules()
  const { handlers } = await import('@/auth')
  const query = new URLSearchParams({ token, email, callbackUrl: 'http://localhost:3000/' })
  const res = await handlers.GET(
    new NextRequest(`http://localhost:3000/api/auth/callback/nodemailer?${query}`, {
      headers: {
        cookie: Object.entries(cookies)
          .map(([name, value]) => `${name}=${value}`)
          .join('; '),
      },
    })
  )
  // The last one set: signing in past an unreadable cookie clears that one first
  const session = res.headers
    .getSetCookie()
    .filter((cookie) => cookie.startsWith(`${SESSION_COOKIE}=`))
    .map((cookie) => cookie.slice(SESSION_COOKIE.length + 1).split(';')[0])
    .filter(Boolean)
    .at(-1)
  expect(session, `no session; sent to ${res.headers.get('location')}`).toBeTruthy()
  return decode({ token: session, secret: SECRET, salt: SESSION_COOKIE })
}

describe('signing in on a device used signed out', () => {
  let guestUserId: string
  let guestCookie: string
  let playerId: string
  let email: string

  beforeEach(async () => {
    vi.stubEnv('AUTH_SECRET', SECRET)
    vi.stubEnv('AUTH_SECRET_PREVIOUS', '')
    vi.stubEnv('AUTH_URL', 'http://localhost:3000/api/auth')
    vi.stubEnv('EMAIL_SERVER', 'smtp://user:pass@localhost:2525') // config needs one; never used
    const unique = `${Date.now()}-${Math.random().toString(36).slice(2)}`
    email = `signs-in-${unique}@example.com`
    const guestId = `guest-${unique}`
    const [guest] = await db.insert(schema.users).values({ guestId }).returning()
    guestUserId = guest.id
    guestCookie = await createGuestToken(guestId)
    const [player] = await db
      .insert(schema.players)
      .values({ userId: guest.id, name: 'Added signed out', emoji: '🧮', color: '#336699' })
      .returning()
    playerId = player.id
  })

  afterEach(async () => {
    vi.unstubAllEnvs()
    await db.delete(schema.users).where(eq(schema.users.id, guestUserId))
    await db.delete(schema.users).where(eq(schema.users.email, email))
  })

  const ownerOfStudent = async () =>
    (await db.query.players.findFirst({ where: eq(schema.players.id, playerId) }))?.userId

  it('keeps the student when the sign-in creates the account', async () => {
    const session = await followEmailedLink(email, { [GUEST_COOKIE_NAME]: guestCookie })
    const account = await db.query.users.findFirst({ where: eq(schema.users.email, email) })
    expect(session).toMatchObject({ sub: account!.id, role: 'user' })
    expect(await ownerOfStudent()).toBe(account!.id)
  })

  it('keeps the student when the account already exists', async () => {
    const [account] = await db
      .insert(schema.users)
      .values({ guestId: `account-${email}`, email, upgradedAt: new Date() })
      .returning()
    const session = await followEmailedLink(email, { [GUEST_COOKIE_NAME]: guestCookie })
    expect(session).toMatchObject({ sub: account.id, role: 'user' })
    expect(await ownerOfStudent()).toBe(account.id)
  })

  it('leaves another account alone when the guest cookie turns out to be its', async () => {
    const other = `other-${email}`
    await db.update(schema.users).set({ email: other }).where(eq(schema.users.id, guestUserId))
    const session = await followEmailedLink(email, { [GUEST_COOKIE_NAME]: guestCookie })
    expect(session?.sub).not.toBe(guestUserId)
    expect(await ownerOfStudent()).toBe(guestUserId)
  })

  it('keeps the student past an old session cookie the server can no longer read', async () => {
    const dead = await encode({
      token: { sub: 'someone' },
      secret: 'made-up-secret-that-was-replaced-000003',
      salt: SESSION_COOKIE,
    })
    const session = await followEmailedLink(email, {
      [GUEST_COOKIE_NAME]: guestCookie,
      [SESSION_COOKIE]: dead,
    })
    expect(session?.role).toBe('user')
    expect(await ownerOfStudent()).toBe(session!.sub)
  })
})
