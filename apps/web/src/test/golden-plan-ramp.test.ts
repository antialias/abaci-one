/**
 * @vitest-environment node
 *
 * BY DEFAULT THIS CHECKS A SAMPLE. `npx vitest run` and CI run a fixed,
 * deterministic sample of the 70 ramp cases below: the profile at index p
 * runs the cases whose index i has i ≡ p (mod 13), so every case runs for at
 * least one profile and every profile runs 5 or 6 cases, each through both
 * bodies (legacy and `plan`). 13 shares no factor with the case list's
 * cycles (2 lengths, 10 per setting, 70 in all), so a profile's cases spread
 * over both lengths, the weights and several settings. Each sampled line
 * must equal the line recorded for that profile and key in
 * `golden-plan-ramp.snap.txt`; a line missing from it is a failure. The
 * sample leaves out the other (profile, case) pairs, and it never writes the
 * recording (`golden-plan-sample.ts` holds the sampling shared with
 * `golden-plan.test.ts`).
 *
 * Run the full matrix (every profile × every case, and the only mode that can
 * write the recording) after any change to `src/lib/curriculum/session-planner.ts`,
 * a kind's `planner.ts`, `src/lib/curriculum/parts/planner-registry.ts`, the
 * problem generator, the linear ramp, vetoes or session mode, or the seed
 * profiles (`src/lib/seed/`):
 *
 *   GOLDEN_PLAN_FULL=1 npx vitest run --pool=forks src/test/golden-plan-ramp.test.ts
 *
 * Golden plan, the linear ramp (practice-kinds A28.10, K6a-1 review).
 *
 * `golden-plan.test.ts` never runs Linear with the abacus: with
 * `linear_readiness.enabled` on, one profile of 33 (Advanced) runs Linear,
 * and its categories have passed the ramp gate. These cases run what it does
 * not, on every seeded profile, through the body today's start dialog sends:
 *
 * - `gate=unpassed`: the flag's gate config asks for more first-try linear
 *   results than any profile has (`minOpportunities` 1,000,000), so every
 *   linear-ready category has not passed its gate and Linear keeps the
 *   abacus (`useAbacus: true`, the `:abacus` mark);
 * - `veto=basic` and `veto=all`: the teacher's "not yet" on one category and
 *   on every category (`linear_readiness_veto` rows), with and without the
 *   unpassed gate;
 * - `mode=computed`: the student's own `getSessionMode` (remediation,
 *   progression or maintenance) as `sessionMode`, which the golden cases
 *   leave out.
 *
 * `golden-plan-ramp.snap.txt` was recorded at `3343ca4c9` (this branch's
 * test-only commit: production code = main `6c34f5eb6`). Never update it to
 * make this pass. The second case runs the same sessions as `plan` bodies
 * (K6a-1 on) and must give the same lines; it does not run at the recording.
 */

import { createHash } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { SKILL_CATEGORIES } from '@/constants/skillCategories'
import * as schema from '@/db/schema'
import type { SessionPlan } from '@/db/schema/session-plans'
import { SeededRandom } from '@/lib/SeededRandom'
import { createTestStudent as seedStudent } from '@/lib/seed/create-student'
import { TEST_PROFILES } from '@/lib/seed/profiles'
import {
  createEphemeralDatabase,
  type EphemeralDbResult,
  getCurrentEphemeralDb,
  setCurrentEphemeralDb,
} from './journey-simulator/EphemeralDatabase'
import { GOLDEN_PLAN_FULL, MISSING, readRecording, sampleOf } from './golden-plan-sample'

vi.mock('@/db', () => ({
  get db() {
    return getCurrentEphemeralDb()
  },
  schema,
}))

const flagState: { linearReadiness: boolean; config: unknown } = {
  linearReadiness: false,
  config: null,
}
vi.mock('@/lib/feature-flags', () => ({
  getFlag: async (key: string) =>
    key === 'linear_readiness.enabled'
      ? { enabled: flagState.linearReadiness, config: flagState.config }
      : null,
  getFlagEnabled: async (key: string) =>
    key === 'linear_readiness.enabled' ? flagState.linearReadiness : false,
}))

const { generateSessionPlan } = await import('@/lib/curriculum/session-planner')
const { getSessionMode } = await import('@/lib/curriculum/session-mode')

const FROZEN_NOW = new Date('2026-06-01T12:00:00.000Z')
const CASE_SEED = 20261128
const UNPASSED_GATE = { gate: { minOpportunities: 1_000_000 } }
const ALL_CATEGORIES = Object.keys(SKILL_CATEGORIES)

type PartKey = 'abacus' | 'visualization' | 'linear'

/** Every subset with Linear in it, weight 1 each, and Linear at 2 beside the abacus */
const WEIGHTS: Record<PartKey, number>[] = [
  { abacus: 0, visualization: 0, linear: 1 },
  { abacus: 1, visualization: 0, linear: 1 },
  { abacus: 1, visualization: 0, linear: 2 },
  { abacus: 0, visualization: 1, linear: 1 },
  { abacus: 1, visualization: 1, linear: 1 },
]

interface Case {
  key: string
  weights: Record<PartKey, number>
  flag: boolean
  config: unknown
  vetoes: string[]
  computedMode: boolean
  durationMinutes: number
}

function rampCases(): Case[] {
  const cases: Case[] = []
  const settings: Array<Omit<Case, 'key' | 'weights' | 'durationMinutes'> & { name: string }> = [
    {
      name: 'flag=on gate=unpassed',
      flag: true,
      config: UNPASSED_GATE,
      vetoes: [],
      computedMode: false,
    },
    {
      name: 'flag=on veto=basic',
      flag: true,
      config: null,
      vetoes: ['basic'],
      computedMode: false,
    },
    {
      name: 'flag=on veto=all',
      flag: true,
      config: null,
      vetoes: ALL_CATEGORIES,
      computedMode: false,
    },
    {
      name: 'flag=on gate=unpassed veto=basic',
      flag: true,
      config: UNPASSED_GATE,
      vetoes: ['basic'],
      computedMode: false,
    },
    { name: 'flag=on mode=computed', flag: true, config: null, vetoes: [], computedMode: true },
    { name: 'flag=off mode=computed', flag: false, config: null, vetoes: [], computedMode: true },
    {
      name: 'flag=on gate=unpassed mode=computed',
      flag: true,
      config: UNPASSED_GATE,
      vetoes: [],
      computedMode: true,
    },
  ]
  for (const { name, ...s } of settings) {
    for (const weights of WEIGHTS) {
      for (const durationMinutes of [10, 15]) {
        const w = (['abacus', 'visualization', 'linear'] as const)
          .filter((k) => weights[k] > 0)
          .map((k) => `${k}=${weights[k]}`)
          .join(',')
        cases.push({ key: `${name} ${w} ${durationMinutes}min`, weights, durationMinutes, ...s })
      }
    }
  }
  return cases
}

/** The body today's dialog sends: weights divided by their sum. */
function legacyBody(weights: Record<PartKey, number>) {
  const total = weights.abacus + weights.visualization + weights.linear
  return {
    enabledParts: {
      abacus: weights.abacus > 0,
      visualization: weights.visualization > 0,
      linear: weights.linear > 0,
    },
    partTimeWeights: {
      abacus: weights.abacus / total,
      visualization: weights.visualization / total,
      linear: weights.linear / total,
    },
  }
}

const NEW_PART_FIELDS = new Set(['presentation', 'gameAfter'])

/** Today's fields of a plan, ids masked, K6a-1's additions left out (as golden-plan.test.ts). */
function todayProjection(plan: SessionPlan): unknown {
  const parts = plan.parts.map((part) => {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(part)) {
      if (NEW_PART_FIELDS.has(k)) continue
      out[k] = v
    }
    out.slots = part.slots.map((slot) => {
      const { slotId: _slotId, ...rest } = slot
      return rest
    })
    return out
  })
  const {
    composition: _composition,
    skippedParts,
    ...summary
  } = plan.summary as typeof plan.summary & { composition?: unknown }
  return {
    parts,
    summary: {
      ...summary,
      ...(skippedParts
        ? { skippedParts: skippedParts.map((s) => ({ type: s.type, reason: s.reason })) }
        : {}),
    },
    targetDurationMinutes: plan.targetDurationMinutes,
    estimatedProblemCount: plan.estimatedProblemCount,
    avgTimePerProblemSeconds: plan.avgTimePerProblemSeconds,
    masteredSkillIds: plan.masteredSkillIds,
    gameBreakSettings: plan.gameBreakSettings,
  }
}

function caseLine(plan: SessionPlan): string {
  const parts = plan.parts
    .map(
      (p) =>
        `${p.type}:${p.estimatedMinutes}/${p.slots.length}${p.type === 'linear' && p.useAbacus ? ':abacus' : ''}`
    )
    .join(' ')
  const skipped = (plan.summary.skippedParts ?? []).map((s) => `${s.type}:${s.reason}`).join(' ')
  const hash = createHash('sha256')
    .update(JSON.stringify(todayProjection(plan)))
    .digest('hex')
    .slice(0, 16)
  return `${parts}${skipped ? ` | skipped ${skipped}` : ''} | ${hash}`
}

type Body = (c: Case) => Record<string, unknown>

const legacy: Body = (c) => {
  const body = legacyBody(c.weights)
  return { enabledParts: body.enabledParts, config: { partTimeWeights: body.partTimeWeights } }
}

const asPlan: Body = (c) => ({
  plan: {
    parts: (['abacus', 'visualization', 'linear'] as const)
      .filter((k) => c.weights[k] > 0)
      .map((presentation) => ({
        kind: 'arithmetic',
        presentation,
        share: c.weights[presentation],
        gameAfter: true,
      })),
  },
})

/** One case for one profile: its line */
async function runCase(playerId: string, c: Case, body: Body): Promise<string> {
  const db = getCurrentEphemeralDb()
  flagState.linearReadiness = c.flag
  flagState.config = c.config
  if (c.vetoes.length > 0) {
    await db
      .insert(schema.linearReadinessVeto)
      .values(c.vetoes.map((category) => ({ playerId, category })))
  }
  const originalRandom = Math.random
  Math.random = new SeededRandom(CASE_SEED).createMathRandomMock()
  let line: string
  try {
    const sessionMode = c.computedMode ? await getSessionMode(playerId) : undefined
    const plan = await generateSessionPlan({
      playerId,
      durationMinutes: c.durationMinutes,
      ...body(c),
      ...(sessionMode ? { sessionMode } : {}),
      problemGenerationMode: 'adaptive-bkt',
    } as Parameters<typeof generateSessionPlan>[0])
    line = caseLine(plan)
    if (sessionMode) line = `${sessionMode.type}: ${line}`
    await db.delete(schema.sessionPlans).where(eq(schema.sessionPlans.id, plan.id))
  } catch (err) {
    line = `error ${(err as Error).name}`
  } finally {
    Math.random = originalRandom
    await db
      .delete(schema.linearReadinessVeto)
      .where(eq(schema.linearReadinessVeto.playerId, playerId))
  }
  return line
}

async function runMatrix(playerIds: Map<string, string>, body: Body): Promise<string> {
  const lines: string[] = []
  for (const profile of TEST_PROFILES) {
    const playerId = playerIds.get(profile.name)!
    lines.push(`## ${profile.name}`)
    for (const c of rampCases()) lines.push(`${c.key} → ${await runCase(playerId, c, body)}`)
  }
  flagState.linearReadiness = false
  flagState.config = null
  return `${lines.join('\n')}\n`
}

/** The sample's stride (see the top): no factor shared with 2, 10 or 70 */
const SAMPLE_STRIDE = 13

/**
 * The sample through one body: per sampled case, the line it gave beside the
 * recorded one (`MISSING` when there is none)
 */
async function runSample(
  playerIds: Map<string, string>,
  body: Body,
  recording: Map<string, Map<string, string>>
) {
  const actual: string[] = []
  const expected: string[] = []
  for (const [p, profile] of TEST_PROFILES.entries()) {
    const playerId = playerIds.get(profile.name)!
    const recorded = recording.get(profile.name)
    for (const c of sampleOf(rampCases(), p, SAMPLE_STRIDE, TEST_PROFILES.length)) {
      actual.push(`${profile.name} ${c.key} → ${await runCase(playerId, c, body)}`)
      expected.push(`${profile.name} ${c.key} → ${recorded?.get(c.key) ?? MISSING}`)
    }
  }
  flagState.linearReadiness = false
  flagState.config = null
  return { actual, expected }
}

describe('golden plan: the linear ramp, vetoes and the session mode (A28.10, K6a-1)', () => {
  let ephemeralDb: EphemeralDbResult
  const playerIds = new Map<string, string>()
  let recorded: string | undefined

  beforeAll(async () => {
    vi.setSystemTime(FROZEN_NOW)
    ephemeralDb = createEphemeralDatabase()
    setCurrentEphemeralDb(ephemeralDb.db)
    const userId = 'golden-plan-user'
    await ephemeralDb.db.insert(schema.users).values({
      id: userId,
      guestId: 'guest-golden-plan',
      createdAt: FROZEN_NOW,
    })
    for (const [i, profile] of TEST_PROFILES.entries()) {
      const originalRandom = Math.random
      Math.random = new SeededRandom(1000 + i).createMathRandomMock()
      try {
        const { playerId } = await seedStudent(profile, userId)
        playerIds.set(profile.name, playerId)
      } finally {
        Math.random = originalRandom
      }
    }
  }, 600_000)

  afterAll(() => {
    setCurrentEphemeralDb(null)
    ephemeralDb?.cleanup()
    vi.useRealTimers()
  })

  it.runIf(GOLDEN_PLAN_FULL)(
    'today’s bodies match the recording',
    async () => {
      recorded = await runMatrix(playerIds, legacy)
      await expect(recorded).toMatchFileSnapshot('./__snapshots__/golden-plan-ramp.snap.txt')
    },
    3_600_000
  )

  it.runIf(GOLDEN_PLAN_FULL)(
    'the same sessions as plan bodies give the same lines',
    async () => {
      expect(recorded).toBeDefined()
      expect(await runMatrix(playerIds, asPlan)).toBe(recorded)
    },
    3_600_000
  )

  it.skipIf(GOLDEN_PLAN_FULL)(
    'a sample of today’s bodies (every case for some profile) matches the recording',
    async () => {
      const { actual, expected } = await runSample(
        playerIds,
        legacy,
        readRecording('golden-plan-ramp.snap.txt')
      )
      expect(actual.length).toBeGreaterThan(0)
      expect(actual).toEqual(expected)
    },
    120_000
  )

  it.skipIf(GOLDEN_PLAN_FULL)(
    'the same sample as plan bodies matches the recording',
    async () => {
      const { actual, expected } = await runSample(
        playerIds,
        asPlan,
        readRecording('golden-plan-ramp.snap.txt')
      )
      expect(actual.length).toBeGreaterThan(0)
      expect(actual).toEqual(expected)
    },
    120_000
  )
})
