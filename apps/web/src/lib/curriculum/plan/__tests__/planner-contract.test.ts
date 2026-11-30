/**
 * @vitest-environment node
 *
 * The planner contract as the host and `/offers` call it (practice-kinds
 * A28.7, §8 A31), on `EphemeralDatabase` through the real planner, with a
 * fixture kind registered in the test ("read the abacus"):
 *
 * - a kind's load never throws for want of its own content; with no part
 *   running the host throws the first blocker in plan order (arithmetic's
 *   `NoSkillsEnabledError`, as before K6a-2), else `NoEligiblePartsError`,
 *   whose message is pinned;
 * - `level` and `secondsPerItem` reach the spec, the trace and `/offers`;
 * - a kind whose flag is off is absent from `/offers` and sits out `off`;
 * - the session fields come from the running parts' planners, else the
 *   host's defaults.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '@/db/schema'
import { DEFAULT_PLAN_CONFIG } from '@/db/schema/session-plans'
import type { AnyPartKind, LevelInfo } from '@/lib/curriculum/parts/kind'
import {
  createEphemeralDatabase,
  createTestStudent,
  type EphemeralDbResult,
  getCurrentEphemeralDb,
  setCurrentEphemeralDb,
} from '@/test/journey-simulator/EphemeralDatabase'
import {
  type ReadAbacusPart,
  readAbacusKind,
} from '../../parts/__tests__/fixtures/read-abacus-kind'

vi.mock('server-only', () => ({}))
vi.mock('@/db', () => ({
  get db() {
    return getCurrentEphemeralDb()
  },
  schema,
}))
const flagState = { readAbacus: false }
const flagReads: string[] = []
vi.mock('@/lib/feature-flags', () => ({
  getFlag: async (key: string) => {
    flagReads.push(key)
    return key === 'read_abacus.enabled' ? { enabled: flagState.readAbacus, config: null } : null
  },
  getFlagEnabled: async () => false,
}))

const { generateSessionPlan } = await import('@/lib/curriculum/session-planner')
const { NoEligiblePartsError, NoSkillsEnabledError } = await import('../errors')
const { getOffers } = await import('../offers')
const { traceOf } = await import('../trace')
const { partPlanners } = await import('../../parts/planner-registry')
const { partKinds } = await import('../../parts/registry')
type AnyPartPlanner = import('../../parts/planner-registry').AnyPartPlanner
type PlanSpec = import('../../parts/planner-registry').PlanSpec

const LEVEL: LevelInfo = { level: 2, of: 5, label: 'Two rods' }

interface FixtureOptions {
  flag?: string
  sessionFields?: boolean
}

/** The fixture's planner: two items a part, its own pace, level and session fields. */
function fixturePlanner(options: FixtureOptions = {}) {
  const loads: string[] = []
  const specs: PlanSpec[] = []
  const planner: AnyPartPlanner = {
    kind: readAbacusKind.id,
    ...(options.flag && { flag: options.flag }),
    loadContext: async (playerId) => {
      loads.push(playerId)
      return { playerId }
    },
    standing: () => ({ state: 'ready' }),
    level: (_ctx, presentation) => (presentation === 'static' ? LEVEL : null),
    secondsPerItem: () => 7,
    outline: () => [{ type: 'static', problemCount: 2 }],
    async plan(spec) {
      specs.push(spec)
      const part: ReadAbacusPart = {
        kind: 'read_abacus',
        partNumber: spec.firstPartNumber,
        content: {
          items: [
            { itemId: 'a', beadState: [1, 0], expectedValue: 5, skillsRequired: [] },
            { itemId: 'b', beadState: [0, 2], expectedValue: 2, skillsRequired: [] },
          ],
        },
      }
      return [{ ...part, presentation: 'static', estimatedMinutes: spec.minutes }]
    },
    ...(options.sessionFields !== false && {
      sessionFields: () => ({ avgTimePerProblemSeconds: 7, focusDescription: 'Reading beads' }),
    }),
  }
  return { planner, loads, specs }
}

const kinds = partKinds as Map<string, AnyPartKind>
const planners = partPlanners as Map<string, AnyPartPlanner>
// The real Read the abacus (K7) shares the fixture's id: put back after each test
const realKind = kinds.get(readAbacusKind.id)
const realPlanner = planners.get(readAbacusKind.id)
function restoreReal() {
  if (realKind) kinds.set(readAbacusKind.id, realKind)
  else kinds.delete(readAbacusKind.id)
  if (realPlanner) planners.set(readAbacusKind.id, realPlanner)
  else planners.delete(readAbacusKind.id)
}

function register(options?: FixtureOptions) {
  const fixture = fixturePlanner(options)
  kinds.set(readAbacusKind.id, readAbacusKind as unknown as AnyPartKind)
  planners.set(readAbacusKind.id, fixture.planner)
  return fixture
}

const arithmetic = (presentation: string, share = 1) => ({
  kind: 'arithmetic',
  presentation,
  share,
  gameAfter: true,
})
const readAbacus = (share = 1) => ({
  kind: 'read_abacus',
  presentation: 'static',
  share,
  gameAfter: true,
})

describe('the planner contract (K6a-2, §8 A31)', () => {
  let eph: EphemeralDbResult
  let n = 0

  /** A kid with no skills, or with these skills at a practice level */
  async function kid(skills: Array<[string, 'abacus' | 'visual']> = []): Promise<string> {
    const { playerId } = await createTestStudent(eph.db, `contract-${++n}`)
    for (const [skillId, practiceLevel] of skills) {
      await eph.db.insert(schema.playerSkillMastery).values({
        playerId,
        skillId,
        isPracticing: true,
        practiceLevel,
        lastHadHelp: false,
        createdAt: new Date(),
        lastPracticedAt: null,
      })
    }
    return playerId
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
    flagState.readAbacus = false
    flagReads.length = 0
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  afterEach(() => {
    restoreReal()
    vi.restoreAllMocks()
  })

  it("an arithmetic plan with no skills throws today's NoSkillsEnabledError, after the same events", async () => {
    const playerId = await kid()
    for (const plan of [
      { parts: [arithmetic('abacus'), arithmetic('visualization')] },
      undefined,
    ]) {
      const events: string[] = []
      const error = await generateSessionPlan({
        playerId,
        durationMinutes: 10,
        ...(plan && { plan }),
        onProgress: (e) => events.push(e.type),
      }).catch((e: unknown) => e)
      expect(error).toBeInstanceOf(NoSkillsEnabledError)
      expect((error as Error).name).toBe('NoSkillsEnabledError')
      expect((error as Error).message).toBe(
        'Cannot generate a practice session: no skills are enabled for this student. ' +
          'Please enable at least one skill in the skill selector before starting a session.'
      )
      expect(events).toEqual(['plan_loading_data', 'plan_analyzing_skills'])
    }
    // The only kind flags read are the kinds' that name one, Read the
    // abacus (K7), Friends (K9), Counting by (CB9), Times tables
    // (multiply-divide T14), Multiply and Divide, the two presentations' that
    // do, Flash (K8) and Listening (K10), and arithmetic's number size (N8)
    expect(new Set(flagReads.filter((k) => k !== 'linear_readiness.enabled'))).toEqual(
      new Set([
        'practice_kinds.read_abacus',
        'practice_kinds.friends',
        'practice_kinds.counting_by',
        'practice_kinds.times_tables',
        'practice_kinds.multiply',
        'practice_kinds.divide',
        'practice_kinds.flash_anzan',
        'practice_kinds.listening',
        'practice_kinds.number_size',
      ])
    )
  })

  it('pins NoEligiblePartsError: the sat-out parts by label, then the kinds’ remedies', async () => {
    const playerId = await kid([['basic.directAddition', 'abacus']])
    const error = await generateSessionPlan({
      playerId,
      durationMinutes: 10,
      plan: { parts: [arithmetic('visualization')] },
    }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(NoEligiblePartsError)
    expect((error as Error).message).toBe(
      'Cannot generate a practice session: none of the requested part types have eligible ' +
        'skills. Visualize skipped — no visual skills yet. Enable abacus practice, or advance ' +
        'skills to visual/linear readiness.'
    )
    expect((error as InstanceType<typeof NoEligiblePartsError>).skippedParts).toEqual([
      { type: 'visualization', reason: 'no-visual-skills', key: 'arithmetic:visualization' },
    ])
  })

  it("a two-kind plan: arithmetic sits out no-skills and the fixture's part runs", async () => {
    const fixture = register()
    const playerId = await kid()
    const session = await generateSessionPlan({
      playerId,
      durationMinutes: 10,
      plan: { parts: [arithmetic('abacus'), readAbacus()] },
    })
    expect(session.parts.map((p) => [p.kind, p.presentation])).toEqual([['read_abacus', 'static']])
    const trace = traceOf(session.summary)!
    expect(trace.satOut).toEqual([{ key: 'arithmetic:abacus', reason: 'no-skills' }])
    expect(trace.standing['arithmetic:abacus']).toMatchObject({
      state: 'not-yet',
      code: 'no-skills',
    })
    expect(session.summary.skippedParts).toEqual([
      { type: 'abacus', reason: 'no-skills', key: 'arithmetic:abacus' },
    ])
    // The level reaches the spec and the trace
    expect(fixture.specs.map((s) => s.level)).toEqual([LEVEL])
    expect(trace.parts.map((p) => p.level)).toEqual([LEVEL])
    // The fields are the fixture's, else the host's: arithmetic did not run
    expect(session.avgTimePerProblemSeconds).toBe(7)
    expect(session.masteredSkillIds).toEqual([])
    expect(session.summary.focusDescription).toBe('Reading beads')
    expect(session.estimatedProblemCount).toBe(2)
  })

  it("the fixture alone: the session fields are its own, not arithmetic's, else the host's defaults", async () => {
    const playerId = await kid([['basic.directAddition', 'visual']])
    register()
    const own = await generateSessionPlan({
      playerId,
      durationMinutes: 10,
      plan: { parts: [readAbacus()] },
    })
    expect([
      own.avgTimePerProblemSeconds,
      own.masteredSkillIds,
      own.summary.focusDescription,
    ]).toEqual([7, [], 'Reading beads'])
    await getCurrentEphemeralDb().delete(schema.sessionPlans)

    planners.delete(readAbacusKind.id)
    register({ sessionFields: false })
    const bare = await generateSessionPlan({
      playerId,
      durationMinutes: 10,
      plan: { parts: [readAbacus()] },
    })
    expect([
      bare.avgTimePerProblemSeconds,
      bare.masteredSkillIds,
      bare.summary.focusDescription,
    ]).toEqual([DEFAULT_PLAN_CONFIG.defaultSecondsPerProblem, [], 'General practice'])
    await getCurrentEphemeralDb().delete(schema.sessionPlans)

    // With arithmetic running too, arithmetic's come first (plan order)
    register()
    const both = await generateSessionPlan({
      playerId,
      durationMinutes: 10,
      plan: { parts: [arithmetic('abacus'), readAbacus()] },
    })
    expect(both.parts.map((p) => p.kind ?? 'arithmetic')).toEqual(['arithmetic', 'read_abacus'])
    expect(both.masteredSkillIds).toEqual(['basic.directAddition'])
    expect(both.avgTimePerProblemSeconds).not.toBe(7)
    await getCurrentEphemeralDb().delete(schema.sessionPlans)
  })

  it('with DEBUG_SESSION_PLANNER on and no onProgress, the per-part timing lines print', async () => {
    const playerId = await kid([['basic.directAddition', 'visual']])
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const before = process.env.DEBUG_SESSION_PLANNER
    process.env.DEBUG_SESSION_PLANNER = 'true'
    try {
      await generateSessionPlan({
        playerId,
        durationMinutes: 10,
        plan: { parts: [arithmetic('abacus'), arithmetic('visualization')] },
      })
    } finally {
      if (before === undefined) delete process.env.DEBUG_SESSION_PLANNER
      else process.env.DEBUG_SESSION_PLANNER = before
    }
    const lines = log.mock.calls.map((c) => String(c[0]))
    for (const type of ['abacus', 'visualization']) {
      expect(lines.some((l) => new RegExp(`^  ${type}: \\d+ms \\(\\d+ problems`).test(l))).toBe(
        true
      )
    }
    await getCurrentEphemeralDb().delete(schema.sessionPlans)
  })

  it('/offers carries the kind’s level and pace; arithmetic’s stay null', async () => {
    register()
    const playerId = await kid([['basic.directAddition', 'visual']])
    const offers = await getOffers(playerId)
    const byKey = new Map(offers.kinds.map((k) => [k.key, k]))
    expect(byKey.get('read_abacus:static')).toMatchObject({ level: LEVEL, secondsPerItem: 7 })
    expect(byKey.get('arithmetic:abacus')).toMatchObject({ level: null, secondsPerItem: null })
  })

  it('a kind whose flag is off is absent from /offers, sits out `off` and is not loaded', async () => {
    const fixture = register({ flag: 'read_abacus.enabled' })
    const playerId = await kid([['basic.directAddition', 'visual']])

    const off = await getOffers(playerId)
    expect(off.kinds.map((k) => k.kind)).not.toContain('read_abacus')
    const session = await generateSessionPlan({
      playerId,
      durationMinutes: 10,
      plan: { parts: [arithmetic('abacus'), readAbacus()] },
    })
    expect(session.parts.map((p) => p.kind ?? 'arithmetic')).toEqual(['arithmetic'])
    expect(traceOf(session.summary)!.satOut).toEqual([{ key: 'read_abacus:static', reason: 'off' }])
    expect(fixture.loads).toEqual([])
    await getCurrentEphemeralDb().delete(schema.sessionPlans)

    flagState.readAbacus = true
    const on = await getOffers(playerId)
    expect(on.kinds.map((k) => k.key)).toContain('read_abacus:static')
    expect(flagReads).toContain('read_abacus.enabled')
  })
})
