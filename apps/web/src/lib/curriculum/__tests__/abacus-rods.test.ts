/**
 * @vitest-environment node
 *
 * The rods a kid may use (number size N5): the kid's own "my abacus"
 * columns (`player_abacus_identity`), else the account's
 * `abacus_settings.physical_abacus_columns`, else 4; and the widest term
 * that leaves a rod for the answer. Arithmetic's two loads publish the
 * rods as a fact, per kid, and the session load publishes the weak skills
 * the session targets.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PLAN_CONFIG } from '@/db/schema/session-plan-helpers'
import * as schema from '@/db/schema'
import type { ProblemGenerationMode } from '@/lib/curriculum/config/bkt-integration'
import type { SessionMode } from '@/lib/curriculum/session-mode'
import {
  createEphemeralDatabase,
  createTestStudent,
  type EphemeralDbResult,
  getCurrentEphemeralDb,
  initializeSkillMastery,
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

const SIBLING = 'rods-sibling'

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

  const accountSays = (columns: number) =>
    ephemeralDb.db.insert(schema.abacusSettings).values({ userId, physicalAbacusColumns: columns })
  const kidSays = (id: string, columns: number) =>
    ephemeralDb.db
      .insert(schema.playerAbacusIdentity)
      .values({ playerId: id, columns, updatedAt: Date.now() })
  const addSibling = () =>
    ephemeralDb.db.insert(schema.players).values({
      id: SIBLING,
      userId,
      name: 'Sibling',
      emoji: '🧪',
      color: '#4F46E5',
      isActive: true,
      createdAt: new Date(),
    })

  it('is 4 with neither record', async () => {
    expect(DEFAULT_ABACUS_RODS).toBe(4)
    expect(await abacusRodsOf(playerId)).toEqual({ count: 4, saved: false })
  })

  it('is 4 for a player that does not exist', async () => {
    expect(await abacusRodsOf('no-such-player')).toEqual({ count: 4, saved: false })
  })

  it("is the account's setting when the kid has no identity row", async () => {
    await accountSays(7)
    expect(await abacusRodsOf(playerId)).toEqual({ count: 7, saved: false })
  })

  it("is the kid's identity columns over the account's setting", async () => {
    await accountSays(5)
    await kidSays(playerId, 17)
    expect(await abacusRodsOf(playerId)).toEqual({ count: 17, saved: true })
  })

  it("is the kid's identity columns with no account row", async () => {
    await kidSays(playerId, 13)
    expect(await abacusRodsOf(playerId)).toEqual({ count: 13, saved: true })
  })

  it('lets a value outside 1-21 fall through to the default, not saved', async () => {
    await kidSays(playerId, 0)
    expect(await abacusRodsOf(playerId)).toEqual({ count: 4, saved: false })
  })

  it('lets a value outside 1-21 fall through to the next source', async () => {
    await accountSays(6)
    await kidSays(playerId, 40)
    expect(await abacusRodsOf(playerId)).toEqual({ count: 6, saved: false })
  })

  it("gives two kids of one account their own numbers, as the standing load's `facts.abacusRods`", async () => {
    await accountSays(4)
    await addSibling()
    await kidSays(playerId, 17)
    await kidSays(SIBLING, 5)
    const factsOf = async (id: string) =>
      arithmeticPlanner.facts?.(await arithmeticPlanner.loadContext(id, new Date()))
    expect((await factsOf(playerId))?.abacusRods).toBe(17)
    expect((await factsOf(SIBLING))?.abacusRods).toBe(5)
    expect((await factsOf(playerId))?.abacusRodsSaved).toBe(true)
    // An account's setting is not the kid's own: published, not saved
    await ephemeralDb.db.delete(schema.playerAbacusIdentity)
    expect(await factsOf(playerId)).toMatchObject({ abacusRods: 4 })
    expect(await factsOf(playerId)).not.toHaveProperty('abacusRodsSaved')
    // No history, so no BKT results and no weak skills
    expect(await factsOf(playerId)).not.toHaveProperty('weakSkillIds')
  })

  describe("the session load's facts", () => {
    const WEAK = 'basic.directAddition'
    const remediation: SessionMode = {
      type: 'remediation',
      weakSkills: [
        { skillId: WEAK, displayName: 'Direct addition', pKnown: 0.2, hasMathSentence: false },
      ],
      focusDescription: 'Remediation',
    }
    const sessionFacts = async (
      problemGenerationMode: ProblemGenerationMode,
      sessionMode?: SessionMode
    ) =>
      arithmeticPlanner.facts?.(
        await arithmeticPlanner.loadContext(playerId, new Date(), {
          durationMinutes: 10,
          config: DEFAULT_PLAN_CONFIG,
          problemGenerationMode,
          sessionMode,
          shufflePurposes: false,
          comfortAdjustment: 0,
        })
      )

    beforeEach(async () => {
      await initializeSkillMastery(ephemeralDb.db, playerId, [WEAK, 'basic.heavenBead'])
      await kidSays(playerId, 9)
    })

    it("publishes the kid's rods and the weak skills the sessionMode targets", async () => {
      const facts = await sessionFacts('adaptive-bkt', remediation)
      expect(facts?.abacusRods).toBe(9)
      expect(facts?.abacusRodsSaved).toBe(true)
      expect(facts?.weakSkillIds).toEqual([WEAK])
    })

    it('publishes no weak skills in a classic session, and still the rods', async () => {
      const facts = await sessionFacts('classic')
      expect(facts?.abacusRods).toBe(9)
      expect(facts).not.toHaveProperty('weakSkillIds')
    })

    it('publishes no weak skills when the sessionMode names none', async () => {
      const facts = await sessionFacts('adaptive-bkt', { ...remediation, weakSkills: [] })
      expect(facts).not.toHaveProperty('weakSkillIds')
    })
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
