/**
 * @vitest-environment node
 *
 * The rods a kid may use (number size N5): the kid's own
 * `players.abacus_rods`, else the account's
 * `abacus_settings.physical_abacus_columns`, else 4; and the widest term
 * that leaves a rod for the answer. Arithmetic's two loads publish the
 * rods as a fact, per kid.
 */

import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '@/db/schema'
import {
  createEphemeralDatabase,
  createTestStudent,
  type EphemeralDbResult,
  getCurrentEphemeralDb,
  setCurrentEphemeralDb,
} from '@/test/journey-simulator/EphemeralDatabase'
import { abacusRodsOf, DEFAULT_ABACUS_RODS, widestTermDigitsOf } from '../abacus-rods'

vi.mock('server-only', () => ({}))
vi.mock('@/db', () => ({
  get db() {
    return getCurrentEphemeralDb()
  },
  schema,
}))

const { arithmeticPlanner } = await import('../parts/arithmetic/planner')

describe('abacusRodsOf', () => {
  let ephemeralDb: EphemeralDbResult
  let userId: string
  let playerId: string

  beforeEach(async () => {
    ephemeralDb = createEphemeralDatabase()
    setCurrentEphemeralDb(ephemeralDb.db)
    ;({ userId, playerId } = await createTestStudent(ephemeralDb.db, 'rods-player'))
  })

  afterEach(() => {
    setCurrentEphemeralDb(null)
    ephemeralDb.cleanup()
  })

  it('is 4 when the account has no settings row', async () => {
    expect(DEFAULT_ABACUS_RODS).toBe(4)
    expect(await abacusRodsOf(playerId)).toBe(4)
  })

  it('is 4 for a player that does not exist', async () => {
    expect(await abacusRodsOf('no-such-player')).toBe(4)
  })

  it("is the account's setting", async () => {
    await ephemeralDb.db.insert(schema.abacusSettings).values({ userId, physicalAbacusColumns: 7 })
    expect(await abacusRodsOf(playerId)).toBe(7)
  })

  it("is the account's for every kid of the account that has not said", async () => {
    await ephemeralDb.db.insert(schema.abacusSettings).values({ userId, physicalAbacusColumns: 9 })
    await ephemeralDb.db.insert(schema.players).values({
      id: 'rods-sibling',
      userId,
      name: 'Sibling',
      emoji: '🧪',
      color: '#4F46E5',
      isActive: true,
      createdAt: new Date(),
    })
    expect(await abacusRodsOf('rods-sibling')).toBe(9)
  })

  it("is the kid's own rods over the account's", async () => {
    await ephemeralDb.db.insert(schema.abacusSettings).values({ userId, physicalAbacusColumns: 5 })
    await ephemeralDb.db
      .update(schema.players)
      .set({ abacusRods: 17 })
      .where(eq(schema.players.id, playerId))
    expect(await abacusRodsOf(playerId)).toBe(17)
  })

  it("is the kid's own rods with no account row", async () => {
    await ephemeralDb.db
      .update(schema.players)
      .set({ abacusRods: 13 })
      .where(eq(schema.players.id, playerId))
    expect(await abacusRodsOf(playerId)).toBe(13)
  })

  it("falls back from a cleared kid's rods to the account's, then to 4", async () => {
    await ephemeralDb.db
      .update(schema.players)
      .set({ abacusRods: null })
      .where(eq(schema.players.id, playerId))
    expect(await abacusRodsOf(playerId)).toBe(4)
    await ephemeralDb.db.insert(schema.abacusSettings).values({ userId, physicalAbacusColumns: 7 })
    expect(await abacusRodsOf(playerId)).toBe(7)
  })

  it('gives two kids of one account their own numbers, as `facts.abacusRods`', async () => {
    await ephemeralDb.db.insert(schema.abacusSettings).values({ userId, physicalAbacusColumns: 4 })
    await ephemeralDb.db
      .update(schema.players)
      .set({ abacusRods: 17 })
      .where(eq(schema.players.id, playerId))
    await ephemeralDb.db.insert(schema.players).values({
      id: 'rods-sibling',
      userId,
      name: 'Sibling',
      emoji: '🧪',
      color: '#4F46E5',
      isActive: true,
      createdAt: new Date(),
    })
    const factsOf = async (id: string) =>
      arithmeticPlanner.facts?.(await arithmeticPlanner.loadContext(id, new Date()))
    expect((await factsOf(playerId))?.abacusRods).toBe(17)
    expect((await factsOf('rods-sibling'))?.abacusRods).toBe(4)
  })

  it("is published by arithmetic's standing load as `facts.abacusRods`", async () => {
    await ephemeralDb.db.insert(schema.abacusSettings).values({ userId, physicalAbacusColumns: 6 })
    const ctx = await arithmeticPlanner.loadContext(playerId, new Date())
    const facts = arithmeticPlanner.facts?.(ctx)
    expect(facts?.abacusRods).toBe(6)
    // No history, so no BKT results and no weak skills
    expect(facts).not.toHaveProperty('weakSkillIds')
  })
})

describe('widestTermDigitsOf', () => {
  it('leaves one rod for the answer, and is at least 1', () => {
    expect(widestTermDigitsOf(4)).toBe(3)
    expect(widestTermDigitsOf(13)).toBe(12)
    expect(widestTermDigitsOf(2)).toBe(1)
    expect(widestTermDigitsOf(1)).toBe(1)
    expect(widestTermDigitsOf(0)).toBe(1)
  })
})
