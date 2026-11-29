/**
 * @vitest-environment node
 *
 * BY DEFAULT THIS CHECKS A SAMPLE. `npx vitest run` runs a fixed,
 * deterministic sample of the matrix below, through both bodies (legacy and
 * `plan`):
 *
 * - a stride: for each test's case list, the profile at index p runs the
 *   cases whose index i has i ≡ p (mod a stride no larger than the number of
 *   profiles, and prime to the list's cycles of 2 flag states and 3 lengths),
 *   so every case runs for at least one profile and every profile runs
 *   several;
 * - every case for each profile with a `linear:` part (not a skipped one) on
 *   some `flag=on` line of the recording: today only Advanced runs Linear, so
 *   the stride alone would give Linear 2 of 56 cases. The set is read from
 *   the recording, and an empty set fails.
 *
 * Each sampled line must equal the line recorded for that profile and key; a
 * line missing from the recording is a failure. The sample leaves out the
 * other (profile, case) pairs, and it never writes a recording.
 *
 * The full matrix (every profile × every case, and the only mode that can
 * write a recording) is for any change to what the planner reads. CI's
 * coverage job (`.github/workflows/coverage.yml`) runs it on its own for a
 * push that touches `apps/web/src/lib/curriculum/`, `src/lib/seed/`,
 * `src/lib/SeededRandom.ts`, `src/utils/`, `src/constants/`, `src/db/`,
 * `src/types/`, `src/test/` or `drizzle/`, and for a manual run. Locally:
 *
 *   GOLDEN_PLAN_FULL=1 npx vitest run --pool=forks src/test/golden-plan.test.ts
 *
 * (`GOLDEN_PLAN_FULL` is `1` or unset; any other value is refused.)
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
 * The full matrix is slow: about 6,900 plans per body (about 2.5 minutes each
 * on a laptop, so 5 to 6 minutes for the file); see the timeouts below.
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
import {
  GOLDEN_PLAN_FULL as FULL,
  MISSING,
  profilesWhere,
  readRecording,
  sampleOf,
  yieldToRunner,
} from './golden-plan-sample'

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

/** One profile's cases, in order: one line per case. */
async function runMatrixFor(playerId: string, cases: Case[], run: Runner): Promise<string[]> {
  const lines: string[] = []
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
    lines.push(line)
  }
  await yieldToRunner()
  return lines
}

/** Run every case for every profile; one line per case. */
async function runMatrix(
  playerIds: Map<string, string>,
  cases: Case[],
  run: Runner
): Promise<string> {
  const lines: string[] = []
  for (const profile of TEST_PROFILES) {
    lines.push(`## ${profile.name}`)
    const caseLines = await runMatrixFor(playerIds.get(profile.name)!, cases, run)
    lines.push(...caseLines.map((line, i) => `${cases[i].key} → ${line}`))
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

/**
 * The profiles that run Linear in a recording: a `linear:` part (not a
 * skipped one) on some `flag=on` line
 */
function linearProfiles(recording: Map<string, Map<string, string>>): Set<string> {
  return profilesWhere(recording, 'a linear part under flag=on', (lines) =>
    [...lines].some(
      ([key, line]) => key.startsWith('flag=on ') && /(^| )linear:/.test(line.split(' | ')[0])
    )
  )
}

/**
 * Runs the sample (profile p: the cases i ≡ p mod stride, or every case for
 * a profile in `everyCase`) through both bodies and returns, per sampled
 * case, the line each gave beside the recorded one (`MISSING` when there is
 * none)
 */
async function runSample(
  playerIds: Map<string, string>,
  cases: Case[],
  stride: number,
  recording: Map<string, Map<string, string>>,
  everyCase: Set<string>
) {
  const actual: string[] = []
  const expected: string[] = []
  let plans = 0
  for (const [p, profile] of TEST_PROFILES.entries()) {
    const playerId = playerIds.get(profile.name)!
    const sample = everyCase.has(profile.name)
      ? cases
      : sampleOf(cases, p, stride, TEST_PROFILES.length)
    const recorded = recording.get(profile.name)
    for (const [label, run] of [
      ['legacy', legacyRunner],
      ['plan', planRunner],
    ] as const) {
      const lines = (await runMatrixFor(playerId, sample, run)).map(
        (line, i) => `${profile.name} ${label} ${sample[i].key} → ${line}`
      )
      actual.push(...lines)
      expected.push(
        ...sample.map(
          (c) => `${profile.name} ${label} ${c.key} → ${recorded?.get(c.key) ?? MISSING}`
        )
      )
      plans += sample.length
    }
  }
  return { actual, expected, plans }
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

  const mainCases = () => [
    ...goldenCases([10, 15, 20], () => true),
    ...goldenCases([5], (s) => s.length === 1),
  ]
  const floorCases = () => goldenCases([5], (s) => s.length > 1)

  it.runIf(FULL)(
    'today’s bodies at 10, 15 and 20 minutes, and single parts at 5, match the recording',
    async () => {
      const cases = mainCases()
      const text = await runMatrix(playerIds, cases, legacyRunner)
      await expect(text).toMatchFileSnapshot('./__snapshots__/golden-plan.snap.txt')
      // The start screen's body: whole shares, the same sessions
      const fromPlans = await runMatrix(playerIds, cases, planRunner)
      expect(fromPlans).toBe(text)
    },
    3_600_000
  )

  it.runIf(FULL)(
    'the 5-minute multi-part sessions under the floor match their own recording',
    async () => {
      const cases = floorCases()
      const text = await runMatrix(playerIds, cases, legacyRunner)
      await expect(text).toMatchFileSnapshot('./__snapshots__/golden-plan-5min-floor.snap.txt')
      const fromPlans = await runMatrix(playerIds, cases, planRunner)
      expect(fromPlans).toBe(text)
    },
    3_600_000
  )

  it.skipIf(FULL)(
    'a sample of today’s bodies (every case for some profile) matches the recording, both bodies',
    async () => {
      const recording = readRecording('golden-plan.snap.txt')
      const linear = linearProfiles(recording)
      expect(linear.size).toBeGreaterThan(0)
      const { actual, expected, plans } = await runSample(
        playerIds,
        mainCases(),
        23,
        recording,
        linear
      )
      console.log(
        `[golden-plan] golden-plan.snap.txt: every case for ${[...linear].join(', ')}; ${plans} plans`
      )
      expect(plans).toBeGreaterThan(0)
      expect(actual).toEqual(expected)
    },
    600_000
  )

  it.skipIf(FULL)(
    'a sample of the 5-minute multi-part sessions matches their own recording, both bodies',
    async () => {
      const recording = readRecording('golden-plan-5min-floor.snap.txt')
      const linear = linearProfiles(recording)
      expect(linear.size).toBeGreaterThan(0)
      const { actual, expected, plans } = await runSample(
        playerIds,
        floorCases(),
        13,
        recording,
        linear
      )
      console.log(
        `[golden-plan] golden-plan-5min-floor.snap.txt: every case for ${[...linear].join(', ')}; ${plans} plans`
      )
      expect(plans).toBeGreaterThan(0)
      expect(actual).toEqual(expected)
    },
    600_000
  )
})
