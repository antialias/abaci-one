// @vitest-environment node

/**
 * PATCH /api/players/[id] sets a kid's own abacus rods (number size N5):
 * an integer from 1 to 30, or null to clear; anything else is a 400 and
 * changes nothing. The updated player comes back with its rods.
 */

import { eq } from 'drizzle-orm'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '@/db/schema'
import { abacusRodsOf } from '@/lib/curriculum/abacus-rods'
import {
  createEphemeralDatabase,
  createTestStudent,
  type EphemeralDbResult,
  getCurrentEphemeralDb,
  setCurrentEphemeralDb,
} from '@/test/journey-simulator/EphemeralDatabase'

vi.mock('@/db', () => ({
  get db() {
    return getCurrentEphemeralDb()
  },
  schema,
}))

vi.mock('@/lib/auth/withAuth', () => ({
  withAuth: (handler: unknown) => handler,
}))

vi.mock('@/lib/viewer', () => ({
  getUserId: vi.fn(async () => 'viewer-1'),
}))

vi.mock('@/lib/classroom/access-control', () => ({
  isParentOf: vi.fn(async () => true),
}))

const { PATCH } = await import('../route')

const PLAYER = 'rods-route-player'
const context = { params: Promise.resolve({ id: PLAYER }) } as any

const patch = (body: unknown) =>
  PATCH(
    new NextRequest(`http://localhost/api/players/${PLAYER}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    context
  )

describe('PATCH /api/players/[id] abacusRods', () => {
  let ephemeralDb: EphemeralDbResult

  beforeEach(async () => {
    ephemeralDb = createEphemeralDatabase()
    setCurrentEphemeralDb(ephemeralDb.db)
    await createTestStudent(ephemeralDb.db, PLAYER)
  })

  afterEach(() => {
    setCurrentEphemeralDb(null)
    ephemeralDb.cleanup()
  })

  const stored = async () =>
    (
      await ephemeralDb.db
        .select({ rods: schema.players.abacusRods })
        .from(schema.players)
        .where(eq(schema.players.id, PLAYER))
    )[0]?.rods

  it('sets the kid’s rods and returns them on the player', async () => {
    const response = await patch({ abacusRods: 17 })
    expect(response.status).toBe(200)
    expect((await response.json()).player.abacusRods).toBe(17)
    expect(await stored()).toBe(17)
    expect(await abacusRodsOf(PLAYER)).toBe(17)
  })

  it('accepts the ends of the range', async () => {
    expect((await patch({ abacusRods: 1 })).status).toBe(200)
    expect(await stored()).toBe(1)
    expect((await patch({ abacusRods: 30 })).status).toBe(200)
    expect(await stored()).toBe(30)
  })

  it('clears them with null, and the kid falls back to 4', async () => {
    await patch({ abacusRods: 17 })
    const response = await patch({ abacusRods: null })
    expect(response.status).toBe(200)
    expect((await response.json()).player.abacusRods).toBeNull()
    expect(await abacusRodsOf(PLAYER)).toBe(4)
  })

  it('leaves them alone when the body does not name them', async () => {
    await patch({ abacusRods: 9 })
    expect((await patch({ notes: 'hello' })).status).toBe(200)
    expect(await stored()).toBe(9)
  })

  it.each([0, 31, 2.5, '4', true, -3])('refuses %j and changes nothing', async (value) => {
    await patch({ abacusRods: 9 })
    const response = await patch({ abacusRods: value, notes: 'not written' })
    expect(response.status).toBe(400)
    expect(await stored()).toBe(9)
  })
})
