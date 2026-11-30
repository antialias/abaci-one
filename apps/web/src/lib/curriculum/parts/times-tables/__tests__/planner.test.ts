/**
 * @vitest-environment node
 *
 * Times tables' planner (multiply-divide §2, §4.1, L1, §6.4, T6): the
 * standing, pure (always ready; looks mastered after three sessions at the
 * top), then through the host on `EphemeralDatabase`: the flag; the offer
 * (TT1, the seven TT3 labels); a part's items at the level's pace; the
 * ladder over its own history (a timeout a wrong first try); looks mastered;
 * and the table facts it publishes to the other kinds, its shaky lines dealt
 * three times a pass.
 */

import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '@/db/schema'
import type { SlotResult } from '@/db/schema/session-plans'
import {
  createEphemeralDatabase,
  createTestStudent,
  type EphemeralDbResult,
  getCurrentEphemeralDb,
  setCurrentEphemeralDb,
} from '@/test/journey-simulator/EphemeralDatabase'
import { type TimesTablesPart, timesTablesAnswerOf } from '../content'
import { TIMES_TABLES_LEVELS } from '../levels'
import type { TimesTablesSession } from '../history'
import { lineIdOf } from '../plan'
import { timesTablesPlanner, timesTablesStanding } from '../planner'

vi.mock('server-only', () => ({}))
vi.mock('@/db', () => ({
  get db() {
    return getCurrentEphemeralDb()
  },
  schema,
}))
const flagState = { on: true }
vi.mock('@/lib/feature-flags', () => ({
  getFlag: async (key: string) =>
    key === 'practice_kinds.times_tables' ? { enabled: flagState.on, config: null } : null,
  getFlagConfig: async <T>(_key: string, fallback: T) => fallback,
  getFlagEnabled: async () => false,
}))

const { generateSessionPlan } = await import('@/lib/curriculum/session-planner')
const { getOffers } = await import('../../../plan/offers')
const { traceOf } = await import('../../../plan/trace')
const { availableKinds, loadPlanners } = await import('../../planner-registry')

const KEY = 'times_tables:tables'
const HELD_TOP = {
  state: 'looks-mastered',
  detail: 'At the top level for three sessions in a row.',
}

/** A seeded source (mulberry32) */
function seeded(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('the standing, pure (T6)', () => {
  const at = (level: number, i: number): TimesTablesSession => ({
    sessionId: `s${i}`,
    completedAt: new Date(Date.UTC(2026, 10, 20 - i)).toISOString(),
    level,
    firstTries: [false],
    lineTries: [],
  })

  it('always ready: no history, below the top, two sessions at the top', () => {
    expect(timesTablesStanding({ history: [] })).toEqual({ state: 'ready' })
    expect(timesTablesStanding({ history: [at(6, 0), at(6, 1), at(6, 2)] })).toEqual({
      state: 'ready',
    })
    expect(timesTablesStanding({ history: [at(7, 0), at(7, 1), at(6, 2)] })).toEqual({
      state: 'ready',
    })
  })

  it('looks mastered after the newest three sessions all ran at level 7 (SH2)', () => {
    expect(timesTablesStanding({ history: [at(7, 0), at(7, 1), at(7, 2), at(1, 3)] })).toEqual(
      HELD_TOP
    )
  })

  it('needs nothing from another kind: ready whatever the facts', () => {
    const ctx = { history: [], tableFacts: null }
    expect(timesTablesPlanner.standing(ctx, 'tables', {})).toEqual({ state: 'ready' })
    expect(
      timesTablesPlanner.standing(ctx, 'tables', { practisingSkillIds: [], learnedSkillIds: [] })
    ).toEqual({ state: 'ready' })
  })
})

const arithmetic = (presentation: string) => ({
  kind: 'arithmetic',
  presentation,
  share: 1,
  gameAfter: true,
})
const timesTables = (settings?: unknown) => ({
  kind: 'times_tables',
  presentation: 'tables',
  share: 1,
  gameAfter: true,
  ...(settings !== undefined && { settings }),
})

function partOf(parts: readonly unknown[]): TimesTablesPart {
  const part = parts.find((p) => (p as { kind?: string }).kind === 'times_tables')
  if (!part) throw new Error('no times tables part')
  return part as TimesTablesPart
}

describe("Times tables' planner through the host", () => {
  let eph: EphemeralDbResult
  let n = 0
  let day = 1

  async function kid(): Promise<string> {
    const { playerId } = await createTestStudent(eph.db, `times-tables-${++n}`)
    await eph.db.insert(schema.playerSkillMastery).values({
      playerId,
      skillId: 'basic.directAddition',
      isPracticing: true,
      practiceLevel: 'visual',
      lastHadHelp: false,
      createdAt: new Date(),
      lastPracticedAt: null,
    })
    return playerId
  }

  /** A completed session of the part: `right` first tries right, the rest timed out */
  async function completedSession(
    playerId: string,
    right: number | ((i: number) => boolean),
    settings?: unknown
  ) {
    const plan = await generateSessionPlan({
      playerId,
      durationMinutes: 5,
      plan: { parts: [timesTables(settings)] },
      overrideProblemsPerPart: 10,
    })
    const part = partOf(plan.parts)
    const results = part.content.items.map((item, i) => {
      const answered = typeof right === 'number' ? i < right : right(i)
      return {
        slotId: item.itemId,
        partNumber: part.partNumber,
        slotIndex: i,
        studentAnswer: answered ? timesTablesAnswerOf(item) : 0,
        isCorrect: answered,
        responseTimeMs: 2000,
        skillsExercised: [],
        usedOnScreenAbacus: false,
        timestamp: new Date(),
        hadHelp: false,
        incorrectAttempts: 0,
        kind: 'first',
        round: 0,
        outcome: answered ? 'answered' : 'timeout',
        practiceOnly: false,
        evidence: null,
        payload: {
          kind: 'times_tables',
          presentation: 'tables',
          item: { a: item.a, b: item.b },
          level: part.content.level,
          limitMs: null,
        },
      } as unknown as SlotResult
    })
    await eph.db
      .update(schema.sessionPlans)
      .set({ status: 'completed', completedAt: new Date(Date.UTC(2026, 9, day++)), results })
      .where(eq(schema.sessionPlans.id, plan.id))
    return part
  }

  async function nextPart(playerId: string, settings?: unknown) {
    const plan = await generateSessionPlan({
      playerId,
      durationMinutes: 5,
      plan: { parts: [timesTables(settings)] },
    })
    await eph.db.delete(schema.sessionPlans).where(eq(schema.sessionPlans.id, plan.id))
    return partOf(plan.parts)
  }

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
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('flag off: absent from /offers, a stored plan part sits out `off`, no facts loaded', async () => {
    flagState.on = false
    const playerId = await kid()
    const offers = await getOffers(playerId)
    expect(offers.kinds.map((k) => k.kind)).not.toContain('times_tables')
    const session = await generateSessionPlan({
      playerId,
      durationMinutes: 10,
      plan: { parts: [arithmetic('abacus'), timesTables()] },
    })
    expect(session.parts.map((p) => p.kind ?? 'arithmetic')).toEqual(['arithmetic'])
    expect(traceOf(session.summary)!.satOut).toEqual([{ key: KEY, reason: 'off' }])
    // The host loads no context for an off kind, so no facts are published
    const load = vi.spyOn(timesTablesPlanner, 'loadContext')
    try {
      const { facts } = await loadPlanners(playerId, new Date(), undefined, await availableKinds())
      expect(facts.tableFacts).toBeUndefined()
      expect(load).not.toHaveBeenCalled()
    } finally {
      load.mockRestore()
    }
  })

  it('flag on: in /offers, ready, at level 1 of 7 (TT1, TT3)', async () => {
    const playerId = await kid()
    const offer = (await getOffers(playerId)).kinds.find((k) => k.key === KEY)
    expect(offer).toMatchObject({
      name: 'Times tables',
      family: 'abacus',
      sentence: 'Quick times-table facts, from the 2s to the 9s.',
      startingMinutes: 2,
      standing: { state: 'ready' },
      level: {
        level: 1,
        of: 7,
        label: '2s and 5s',
        labels: [
          '2s and 5s',
          '3s and 4s',
          '6s and 7s',
          '8s and 9s',
          'All tables',
          'All tables, 5 seconds each',
          'All tables, 3 seconds each',
        ],
      },
      secondsPerItem: 6,
    })
    expect(TIMES_TABLES_LEVELS.map((l) => l.label)).toEqual(offer?.level?.labels)
  })

  it('a session: its items at the level, at its pace (2 minutes at 6 s a line = 20)', async () => {
    const playerId = await kid()
    const session = await generateSessionPlan({
      playerId,
      durationMinutes: 4,
      plan: { parts: [arithmetic('abacus'), timesTables()] },
    })
    expect(session.parts.map((p) => p.kind ?? 'arithmetic')).toEqual(['arithmetic', 'times_tables'])
    const part = partOf(session.parts)
    expect(part.presentation).toBe('tables')
    expect(part.content.level).toBe(1)
    expect(part.content.items).toHaveLength(20)
    // The plan summary's part line, by the ordinary id lookup
    expect(session.summary.parts.map((p) => p.description)).toEqual([
      expect.any(String),
      'Times tables',
    ])
    for (const { a, b } of part.content.items)
      expect([a, b].some((x) => x === 2 || x === 5)).toBe(true)
  })

  it('climbs at 9 of 10; a timeout is a wrong first try: drops at 5', async () => {
    const playerId = await kid()
    expect((await completedSession(playerId, 9)).content.level).toBe(1)
    expect((await nextPart(playerId)).content.level).toBe(2)
    expect((await completedSession(playerId, 8)).content.level).toBe(2)
    expect((await nextPart(playerId)).content.level).toBe(2)
    expect((await completedSession(playerId, 5)).content.level).toBe(2)
    expect((await nextPart(playerId)).content.level).toBe(1)
  })

  it('looks mastered after three sessions at level 7; a nudge sets the clock levels', async () => {
    const playerId = await kid()
    const nudge = { level: { level: 7, at: new Date(Date.UTC(2026, 9, day++)).toISOString() } }
    const standing = async () =>
      (await getOffers(playerId)).kinds.find((k) => k.key === KEY)?.standing
    for (let i = 0; i < 2; i++)
      expect((await completedSession(playerId, 7, nudge)).content.level).toBe(7)
    expect(await standing()).toEqual({ state: 'ready' })
    expect((await completedSession(playerId, 7, nudge)).content.level).toBe(7)
    expect(await standing()).toEqual(HELD_TOP)
  })

  it('publishes the table facts; the shaky lines come three times a pass', async () => {
    // Seeded: a pass that ends on two copies of one shaky line rightly takes
    // its last card from the next pass, which moves the exact counts below
    vi.spyOn(Math, 'random').mockImplementation(seeded(11))
    const playerId = await kid()
    expect((await loadPlanners(playerId, new Date())).facts.tableFacts).toBeUndefined()
    // Three sessions at level 1 (7 of 10 right holds the level), the first three of each wrong
    const parts: TimesTablesPart[] = []
    for (let s = 0; s < 3; s++) parts.push(await completedSession(playerId, (i) => i >= 3))
    for (const p of parts) expect(p.content.level).toBe(1)
    const { facts } = await loadPlanners(playerId, new Date())
    expect(facts.tableFacts).toBeDefined()
    const { known, shaky } = facts.tableFacts!
    // Only lines missed are shaky, and a line missed in the newest session is
    const missed = new Set(parts.flatMap((p) => p.content.items.slice(0, 3).map(lineIdOf)))
    for (const line of shaky) expect(missed.has(line)).toBe(true)
    for (const item of parts[2].content.items.slice(0, 3)) expect(shaky).toContain(lineIdOf(item))
    expect(known.filter((l) => shaky.includes(l))).toEqual([])

    // A pass of the next part deals each shaky line three times
    const lines = 28
    const next = await generateSessionPlan({
      playerId,
      durationMinutes: 5,
      plan: { parts: [timesTables()] },
      overrideProblemsPerPart: lines + 2 * shaky.length,
    })
    expect(partOf(next.parts).content.level).toBe(1)
    const dealt = partOf(next.parts).content.items.map(lineIdOf)
    for (const line of shaky) expect(dealt.filter((l) => l === line)).toHaveLength(3)
    for (const line of known) expect(dealt.filter((l) => l === line)).toHaveLength(1)
  })
})
