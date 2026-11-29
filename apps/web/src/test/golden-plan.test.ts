/**
 * @vitest-environment node
 *
 * Golden plan (practice-kinds plan of record, A28.10 K6a-1 acceptance).
 *
 * Every seeded profile (`TEST_PROFILES`) × the 7 non-empty subsets of today's
 * three parts × every weight in {1, 2} per enabled part ×
 * `linear_readiness.enabled` on/off × {10, 15, 20} minutes, plus 5 minutes for
 * the three single-part subsets, through `generateSessionPlan`, with
 * `Math.random` pinned (`SeededRandom`, reset for every case) and `Date.now`
 * pinned (`vi.setSystemTime`, not fake timers: the planner yields with
 * `setTimeout(0)`). The body is the one today's start dialog sends:
 * `enabledParts` plus `partTimeWeights` already divided by their sum
 * (`StartPracticeModalContext.tsx` `partTimeWeights`), which the route passes
 * as `config.partTimeWeights`.
 *
 * Each case is one line: the parts as `type:estimatedMinutes/slots[:abacus]`,
 * the skipped parts, and a hash of the today-fields projection (every stored
 * part field and every slot, its generated problem included, minus the ids,
 * which are random; minus the fields K6a-1 adds: `presentation`, `gameAfter`,
 * `summary.composition`, `skippedParts[].key/detail`).
 *
 * `golden-plan.snap.txt` was recorded from `generateSessionPlan` before any
 * K6a-1 production change (parent `6c34f5eb6`). Never update it to make this
 * pass: a difference is a behaviour change and needs its own decision.
 *
 * From K6a-1 the same cases also go in as `plan` bodies (the start screen's:
 * whole shares, 1 or 2, a game after every part) and must give the same
 * lines. The 5-minute multi-part cases are the one place the 2-minute floor
 * changes today's sessions (A28.3); they are pinned in their own snapshot,
 * `golden-plan-5min-floor.snap.txt`, recorded by K6a-1.
 *
 * Slow: about 5,500 plans per body (about 2.5 minutes each on a laptop, so
 * about 6 minutes for the file); see the timeouts below.
 */

import { createHash } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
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

vi.mock('@/db', () => ({
  get db() {
    return getCurrentEphemeralDb()
  },
  schema,
}))

const flagState = { linearReadiness: false }
vi.mock('@/lib/feature-flags', () => ({
  getFlag: async (key: string) =>
    key === 'linear_readiness.enabled'
      ? { enabled: flagState.linearReadiness, config: null }
      : null,
  getFlagEnabled: async (key: string) =>
    key === 'linear_readiness.enabled' ? flagState.linearReadiness : false,
}))

const { generateSessionPlan } = await import('@/lib/curriculum/session-planner')

const FROZEN_NOW = new Date('2026-06-01T12:00:00.000Z')
const CASE_SEED = 20261128

type PartKey = 'abacus' | 'visualization' | 'linear'
const PART_KEYS: PartKey[] = ['abacus', 'visualization', 'linear']

/** The 7 non-empty subsets of today's three parts, in a fixed order. */
const SUBSETS: PartKey[][] = [1, 2, 3, 4, 5, 6, 7].map((mask) =>
  PART_KEYS.filter((_, i) => mask & (1 << i))
)

/** Every assignment of a weight in {1, 2} to each part of the subset. */
function weightAssignments(subset: PartKey[]): Record<PartKey, number>[] {
  const out: Record<PartKey, number>[] = []
  for (let bits = 0; bits < 1 << subset.length; bits++) {
    const w: Record<PartKey, number> = { abacus: 0, visualization: 0, linear: 0 }
    subset.forEach((k, i) => {
      w[k] = bits & (1 << i) ? 2 : 1
    })
    out.push(w)
  }
  return out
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

/** Today's fields of a plan, ids masked, K6a-1's additions left out. */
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
  } = plan.summary as typeof plan.summary & {
    composition?: unknown
  }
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

interface Case {
  key: string
  subset: PartKey[]
  weights: Record<PartKey, number>
  flag: boolean
  durationMinutes: number
}

function goldenCases(durations: number[], subsetFilter: (s: PartKey[]) => boolean): Case[] {
  const cases: Case[] = []
  for (const flag of [false, true]) {
    for (const subset of SUBSETS.filter(subsetFilter)) {
      for (const weights of weightAssignments(subset)) {
        for (const durationMinutes of durations) {
          const w = subset.map((k) => `${k}=${weights[k]}`).join(',')
          cases.push({
            key: `flag=${flag ? 'on' : 'off'} ${w} ${durationMinutes}min`,
            subset,
            weights,
            flag,
            durationMinutes,
          })
        }
      }
    }
  }
  return cases
}

type Runner = (playerId: string, c: Case) => Promise<SessionPlan | { error: string }>

/** Run every case for every profile; one line per case. */
async function runMatrix(
  playerIds: Map<string, string>,
  cases: Case[],
  run: Runner
): Promise<string> {
  const lines: string[] = []
  for (const profile of TEST_PROFILES) {
    const playerId = playerIds.get(profile.name)!
    lines.push(`## ${profile.name}`)
    for (const c of cases) {
      flagState.linearReadiness = c.flag
      const originalRandom = Math.random
      Math.random = new SeededRandom(CASE_SEED).createMathRandomMock()
      let line: string
      try {
        const result = await run(playerId, c)
        if ('error' in result) {
          line = `error ${result.error}`
        } else {
          line = caseLine(result)
          await getCurrentEphemeralDb()
            .delete(schema.sessionPlans)
            .where(eq(schema.sessionPlans.id, result.id))
        }
      } finally {
        Math.random = originalRandom
      }
      lines.push(`${c.key} → ${line}`)
    }
  }
  return `${lines.join('\n')}\n`
}

const legacyRunner: Runner = async (playerId, c) => {
  const body = legacyBody(c.weights)
  try {
    return await generateSessionPlan({
      playerId,
      durationMinutes: c.durationMinutes,
      enabledParts: body.enabledParts,
      config: { partTimeWeights: body.partTimeWeights },
      problemGenerationMode: 'adaptive-bkt',
    })
  } catch (err) {
    return { error: (err as Error).name }
  }
}

const planRunner: Runner = async (playerId, c) => {
  try {
    return await generateSessionPlan({
      playerId,
      durationMinutes: c.durationMinutes,
      plan: {
        parts: c.subset.map((presentation) => ({
          kind: 'arithmetic',
          presentation,
          share: c.weights[presentation],
          gameAfter: true,
        })),
      },
      problemGenerationMode: 'adaptive-bkt',
    })
  } catch (err) {
    return { error: (err as Error).name }
  }
}

describe('golden plan (A28.10, K6a-1)', () => {
  let ephemeralDb: EphemeralDbResult
  const playerIds = new Map<string, string>()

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

  it('today’s bodies at 10, 15 and 20 minutes, and single parts at 5, match the recording', async () => {
    const cases = [
      ...goldenCases([10, 15, 20], () => true),
      ...goldenCases([5], (s) => s.length === 1),
    ]
    const text = await runMatrix(playerIds, cases, legacyRunner)
    await expect(text).toMatchFileSnapshot('./__snapshots__/golden-plan.snap.txt')
    // The start screen's body: whole shares, the same sessions
    const fromPlans = await runMatrix(playerIds, cases, planRunner)
    expect(fromPlans).toBe(text)
  }, 3_600_000)

  it('the 5-minute multi-part sessions under the floor match their own recording', async () => {
    const cases = goldenCases([5], (s) => s.length > 1)
    const text = await runMatrix(playerIds, cases, legacyRunner)
    await expect(text).toMatchFileSnapshot('./__snapshots__/golden-plan-5min-floor.snap.txt')
    const fromPlans = await runMatrix(playerIds, cases, planRunner)
    expect(fromPlans).toBe(text)
  }, 3_600_000)
})
