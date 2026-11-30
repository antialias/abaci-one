/**
 * @vitest-environment node
 *
 * Divide's planner (multiply-divide T6, §3.4, §4.3, L3): the standing, pure,
 * driven through the facts (Multiply's level, then the three subtraction
 * skills; a capped top stays ready, the full top looks mastered); the level
 * bounded by the rods with SH1; and through the host, on
 * `EphemeralDatabase`: the flag, and the offer as the host builds it.
 */

import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '@/db/schema'
import {
  createEphemeralDatabase,
  createTestStudent,
  type EphemeralDbResult,
  getCurrentEphemeralDb,
  setCurrentEphemeralDb,
} from '@/test/journey-simulator/EphemeralDatabase'
import { explainLinearReadinessFromEvidence } from '../../../linear-readiness'
import type { KidFacts } from '../../kind'
import type { LevelSession } from '../../ladder'
import { DIVIDE_NEEDS } from '../../soroban/levels'
import { DIVIDE_LEVELS } from '../levels'

vi.mock('server-only', () => ({}))
vi.mock('@/db', () => ({
  get db() {
    return getCurrentEphemeralDb()
  },
  schema,
}))
const flagState = { on: true, multiply: true }
vi.mock('@/lib/feature-flags', () => ({
  getFlag: async (key: string) =>
    key === 'practice_kinds.divide'
      ? { enabled: flagState.on, config: null }
      : key === 'practice_kinds.multiply'
        ? { enabled: flagState.multiply, config: null }
        : null,
  getFlagConfig: async <T>(_key: string, fallback: T) => fallback,
  getFlagEnabled: async () => false,
}))

const { buildDividePart, divideLevelInfo, dividePlanner, divideStanding } = await import(
  '../planner'
)
const { generateSessionPlan } = await import('@/lib/curriculum/session-planner')
const { getOffers } = await import('../../../plan/offers')
const { traceOf } = await import('../../../plan/trace')
const { kindOnWithNeeds } = await import('../../planner-registry')

const KEY = 'divide:divide'
const ready: KidFacts = { multiplyLevel: 6, learnedSkillIds: [...DIVIDE_NEEDS] }

let day = 1
const session = (level: number): LevelSession => ({
  sessionId: `s${day}`,
  completedAt: new Date(Date.UTC(2026, 9, day++)).toISOString(),
  level,
  firstTries: [true, true, true, true, true, true, true],
})

describe('the standing, pure (T6)', () => {
  it("not yet by Multiply's level (absent = 1), with its progress (DV2)", () => {
    expect(divideStanding([], {})).toEqual({
      state: 'not-yet',
      code: 'not-ready',
      reason: 'opens when Multiply reaches level 6. Multiply is at level 1.',
      progress: { done: 1, of: 6 },
    })
    expect(divideStanding([], { multiplyLevel: 5, learnedSkillIds: [...DIVIDE_NEEDS] })).toEqual({
      state: 'not-yet',
      code: 'not-ready',
      reason: 'opens when Multiply reaches level 6. Multiply is at level 5.',
      progress: { done: 5, of: 6 },
    })
  })

  it('then not yet by the subtraction skills (DV3)', () => {
    expect(
      divideStanding([], {
        multiplyLevel: 8,
        learnedSkillIds: [DIVIDE_NEEDS[0], 'basic.directAddition'],
      })
    ).toEqual({
      state: 'not-yet',
      code: 'not-ready',
      reason: 'opens when taking away on the abacus is solid: 1 of 3 skills.',
      progress: { done: 1, of: 3 },
    })
    expect(divideStanding([], ready)).toEqual({ state: 'ready' })
  })

  it('opens on learned skills, not on Linear readiness (the readout, 2026-11-30)', () => {
    // Mastered and well practised, but under Linear's recent accuracy: learned, not Linear-ready
    const learnedOf = (ids: readonly string[]) => {
      const explanation = explainLinearReadinessFromEvidence({
        evidenceBySkill: new Map(
          ids.map((id) => [id, { isSolid: false, advancesFrontier: true, opportunities: 800 }])
        ),
        activeSkillIds: new Set(ids),
        vetoedCategories: new Set(),
      })
      expect(explanation.readyBeforeVetoSkillIds.size).toBe(0)
      return [...explanation.learnedSkillIds]
    }
    expect(
      divideStanding([], { multiplyLevel: 6, learnedSkillIds: learnedOf(DIVIDE_NEEDS) })
    ).toEqual({ state: 'ready' })
    expect(
      divideStanding([], { multiplyLevel: 6, learnedSkillIds: learnedOf(DIVIDE_NEEDS.slice(0, 1)) })
    ).toMatchObject({ state: 'not-yet', progress: { done: 1, of: 3 } })
  })

  it('a capped top held stays ready, with SH1 on the level; the full top held looks mastered', () => {
    // 4 rods fit 8 of the 10 levels
    const at8 = [session(8), session(8), session(8)]
    const capped = { ...ready, abacusRods: 4 }
    expect(divideStanding(at8, capped)).toEqual({ state: 'ready' })
    expect(divideLevelInfo(at8, undefined, capped)).toEqual({
      level: 8,
      of: 10,
      max: 8,
      label: DIVIDE_LEVELS[7].label,
      labels: DIVIDE_LEVELS.map((l) => l.label),
      note: 'Levels past 8 need a wider abacus.',
      rods: { count: 4, saved: false },
    })
    const at10 = [session(10), session(10), session(10)]
    const wide = { ...ready, abacusRods: 5 }
    expect(divideStanding(at10, wide)).toEqual({
      state: 'looks-mastered',
      detail: 'At the top level for three sessions in a row.',
    })
    expect(divideLevelInfo(at10, undefined, wide)).not.toHaveProperty('note')
    // The rods ride every level, capped or not, saved for the kid or assumed
    expect(divideLevelInfo(at10, undefined, wide).rods).toEqual({ count: 5, saved: false })
    expect(
      divideLevelInfo(at10, undefined, { ...wide, abacusRods: 13, abacusRodsSaved: true }).rods
    ).toEqual({ count: 13, saved: true })
    // No rods published: the leaf's default, not saved
    expect(divideLevelInfo([], undefined, ready).rods).toEqual({ count: 4, saved: false })
    // Two at the top is not three
    expect(divideStanding(at10.slice(0, 2), wide)).toEqual({ state: 'ready' })
  })

  it('the ladder never climbs past what the rods fit; a nudge past it is held at the cap', () => {
    const nudge = { level: { level: 10, at: '2026-01-01T00:00:00.000Z' } }
    expect(divideLevelInfo([], nudge, { ...ready, abacusRods: 4 }).level).toBe(8)
    expect(divideLevelInfo([], nudge, { ...ready, abacusRods: 5 }).level).toBe(10)
    // Too narrow for anything past level 2
    expect(divideLevelInfo([], undefined, { ...ready, abacusRods: 3 })).toMatchObject({
      level: 1,
      max: 2,
    })
  })

  it("an abacus too narrow for level 1 is not ready, in MU7's form, whatever else stands", () => {
    for (const abacusRods of [1, 2]) {
      expect(divideStanding([], { ...ready, abacusRods }, 'Fern')).toEqual({
        state: 'not-yet',
        code: 'not-ready',
        reason: `Divide needs an abacus with at least 3 rods; Fern's has ${abacusRods}.`,
        rods: { count: abacusRods, saved: false },
      })
    }
    expect(divideStanding([], { abacusRods: 2 })).toMatchObject({
      reason: "Divide needs an abacus with at least 3 rods; This child's has 2.",
    })
    expect(divideStanding([], { ...ready, abacusRods: 3 })).toEqual({ state: 'ready' })
    // Only too few rods carries them: Multiply's level and the skills do not
    expect(divideStanding([], { abacusRods: 5, multiplyLevel: 2 })).not.toHaveProperty('rods')
    expect(
      divideStanding([], { abacusRods: 5, multiplyLevel: 6, learnedSkillIds: [] })
    ).not.toHaveProperty('rods')
  })

  it("the facts' rods decide the level, its note, the pace, and never an empty part", async () => {
    const ctx = { history: [session(10)], name: 'Fern' }
    const facts = { ...ready, abacusRods: 4 }
    expect(dividePlanner.level!(ctx, 'divide', undefined, facts)).toMatchObject({
      level: 8,
      max: 8,
    })
    expect(dividePlanner.level!(ctx, 'divide', undefined, facts)).toMatchObject({
      note: 'Levels past 8 need a wider abacus.',
      rods: { count: 4, saved: false },
    })
    expect(dividePlanner.standing(ctx, 'divide', facts)).toEqual({ state: 'ready' })
    // The pace is the capped level's, as the panel's
    expect(dividePlanner.secondsPerItem!(ctx, 'divide', undefined, facts)).toBe(
      DIVIDE_LEVELS[7].secondsPerItem
    )
    expect(
      dividePlanner.secondsPerItem!(ctx, 'divide', undefined, { ...ready, abacusRods: 5 })
    ).toBe(DIVIDE_LEVELS[9].secondsPerItem)
    const narrow = { ...ready, abacusRods: 2 }
    const spec = {
      part: { kind: 'divide', presentation: 'divide', share: 1, gameAfter: false },
      firstPartNumber: 1,
      minutes: 4,
      fraction: 1,
      level: null,
    }
    const request = { facts: narrow } as Parameters<typeof dividePlanner.plan>[2]
    expect(dividePlanner.standing(ctx, 'divide', narrow)).toMatchObject({ state: 'not-yet' })
    expect(dividePlanner.outline(spec, ctx, request)).toEqual([])
    expect(await dividePlanner.plan(spec, ctx, request)).toEqual([])
  })

  it("a part is built for the kid's rods, the level clamped to what fits (§3.4)", () => {
    const part = buildDividePart({
      level: 10,
      minutes: 4,
      partNumber: 1,
      facts: { ...ready, abacusRods: 4 },
      random: () => 0.42,
    })
    expect(part).toMatchObject({ kind: 'divide', presentation: 'divide', estimatedMinutes: 4 })
    expect(part.content).toMatchObject({ level: 8, rods: 4, showRemainder: true })
    expect(part.content.items.length).toBeGreaterThanOrEqual(2)
    const one = buildDividePart({ level: 1, minutes: 2, partNumber: 1, facts: ready })
    expect(one.content.showRemainder).toBe(false)
    for (const item of one.content.items) expect(item.dividend % item.divisor).toBe(0)
  })
})

describe("Divide's planner through the host", () => {
  let eph: EphemeralDbResult
  let n = 0
  beforeAll(() => {
    eph = createEphemeralDatabase()
    setCurrentEphemeralDb(eph.db)
  })
  afterAll(() => {
    setCurrentEphemeralDb(null)
    eph.cleanup()
  })
  beforeEach(() => {
    flagState.on = true
    flagState.multiply = true
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  const divide = { kind: 'divide', presentation: 'divide', share: 1, gameAfter: true }
  const arithmetic = { kind: 'arithmetic', presentation: 'abacus', share: 1, gameAfter: true }

  it('flag off: absent from /offers, a stored plan part sits out `off`', async () => {
    flagState.on = false
    const { playerId } = await createTestStudent(eph.db, `divide-${++n}`)
    await eph.db.insert(schema.playerSkillMastery).values({
      playerId,
      skillId: 'basic.directAddition',
      isPracticing: true,
      practiceLevel: 'visual',
      lastHadHelp: false,
      createdAt: new Date(),
      lastPracticedAt: null,
    })
    expect((await getOffers(playerId)).kinds.map((k) => k.kind)).not.toContain('divide')
    const plan = await generateSessionPlan({
      playerId,
      durationMinutes: 10,
      plan: { parts: [arithmetic, divide] },
    })
    expect(plan.parts.map((p) => p.kind ?? 'arithmetic')).toEqual(['arithmetic'])
    expect(traceOf(plan.summary)!.satOut).toEqual([{ key: KEY, reason: 'off' }])
  })

  it("reads the kid's own rods: a 3-rod abacus caps the offer at 2 with SH1; 2 rods is not ready", async () => {
    const { playerId } = await createTestStudent(eph.db, `divide-${++n}`)
    await eph.db
      .insert(schema.playerAbacusIdentity)
      .values({ playerId, columns: 3, updatedAt: Date.now() })
    const three = (await getOffers(playerId)).kinds.find((k) => k.key === KEY)
    expect(three?.level).toMatchObject({ level: 1, max: 2 })
    expect(three?.level?.note).toBe('Levels past 2 need a wider abacus.')
    // Saved for this kid: the start screen's line says so
    expect(three?.level?.rods).toEqual({ count: 3, saved: true })
    expect(three?.secondsPerItem).toBe(DIVIDE_LEVELS[0].secondsPerItem)
    await eph.db
      .update(schema.playerAbacusIdentity)
      .set({ columns: 2 })
      .where(eq(schema.playerAbacusIdentity.playerId, playerId))
    await eph.db.insert(schema.playerSkillMastery).values({
      playerId,
      skillId: 'basic.directAddition',
      isPracticing: true,
      practiceLevel: 'visual',
      lastHadHelp: false,
      createdAt: new Date(),
      lastPracticedAt: null,
    })
    const two = (await getOffers(playerId)).kinds.find((k) => k.key === KEY)
    expect(two?.standing).toEqual({
      state: 'not-yet',
      code: 'not-ready',
      reason: expect.stringMatching(/^Divide needs an abacus with at least 3 rods; .+'s has 2\.$/),
      rods: { count: 2, saved: true },
    })
    const plan = await generateSessionPlan({
      playerId,
      durationMinutes: 10,
      plan: { parts: [arithmetic, divide] },
    })
    expect(plan.parts.map((p) => p.kind ?? 'arithmetic')).toEqual(['arithmetic'])
  })

  it("Divide needs Multiply: Divide's flag on with Multiply's off is not offered, its context never loaded", async () => {
    flagState.multiply = false
    const load = vi.spyOn(dividePlanner, 'loadContext')
    try {
      const { playerId } = await createTestStudent(eph.db, `divide-${++n}`)
      expect((await getOffers(playerId)).kinds.map((k) => k.kind)).not.toContain('divide')
      expect(load).not.toHaveBeenCalled()
      flagState.multiply = true
      expect((await getOffers(playerId)).kinds.map((k) => k.kind)).toContain('divide')
      expect(load).toHaveBeenCalled()
    } finally {
      load.mockRestore()
    }
  })

  it('a need that names no registered kind, or a cycle, is off', () => {
    const planners = new Map<string, { needs?: readonly string[] }>([
      ['a', {}],
      ['b', { needs: ['a'] }],
      ['c', { needs: ['nowhere'] }],
      ['d', { needs: ['e'] }],
      ['e', { needs: ['d'] }],
    ])
    const on = kindOnWithNeeds(planners, new Set())
    expect(['a', 'b', 'c', 'd', 'e'].map(on)).toEqual([true, true, false, false, false])
    // A need that is off turns its dependant off
    expect(kindOnWithNeeds(planners, new Set(['a']))('b')).toBe(false)
  })

  it('flag on: offered as not yet while no Multiply level is published (DV1, DV2)', async () => {
    const { playerId } = await createTestStudent(eph.db, `divide-${++n}`)
    const offer = (await getOffers(playerId)).kinds.find((k) => k.key === KEY)
    expect(offer).toMatchObject({
      name: 'Divide',
      family: 'abacus',
      sentence: 'Divide on the abacus, with remainders.',
      startingMinutes: 4,
      standing: {
        state: 'not-yet',
        code: 'not-ready',
        reason: 'opens when Multiply reaches level 6. Multiply is at level 1.',
      },
    })
  })
})
