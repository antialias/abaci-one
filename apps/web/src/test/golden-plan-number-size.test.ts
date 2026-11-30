/**
 * @vitest-environment node
 *
 * BY DEFAULT THIS CHECKS A SAMPLE (a stride over the cases, as
 * `golden-plan.test.ts` samples); `GOLDEN_PLAN_FULL=1` runs every case and
 * is the only mode that writes `golden-plan-number-size.snap.txt`.
 *
 * Golden plan with number size on (number size N9.2 acceptance). The same
 * seeded profiles, seeds, frozen clock and cases as `golden-plan.test.ts`
 * (the 10/15/20-minute matrix and the single parts at 5 minutes, through
 * today's legacy body), with `practice_kinds.number_size` switched on in the
 * test's flag mock at its seeded config (`stretchShare 0.2, minTerms 5`).
 *
 * - Every profile the size entry answers not-ready for all three
 *   presentations (the list is the recording's, asserted non-empty) gives
 *   exactly the line `golden-plan.snap.txt` recorded with the flag off: the
 *   parts and slots are byte-identical. For one case each, the whole stored
 *   plan is compared with the flag-off plan: only
 *   `summary.composition.parts[].level` differs.
 * - The Advanced profile, made ready deterministically (`minTerms 0`: the
 *   length rule off, its solid skills as seeded), gets in every Abacus part
 *   `round(0.2 × n)` stretch slots of 3 digits, purpose `challenge`, a first
 *   term ≥ 100, every term under 1,000, every step's skills in its solid
 *   set, and `size: { level: 1, digits: 2, stretch: { digits: 3, count } }`;
 *   its Visualize and Linear parts do not stretch (Abacus's history is at
 *   level 1). Its lines are recorded too.
 *
 * A line from this file is the same projection `golden-plan.test.ts` hashes
 * (the parts and slots minus their ids, the summary minus the composition).
 */

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import * as schema from '@/db/schema'
import type { SessionPlan } from '@/db/schema/session-plans'
import { SeededRandom } from '@/lib/SeededRandom'
import { createTestStudent as seedStudent } from '@/lib/seed/create-student'
import { TEST_PROFILES } from '@/lib/seed/profiles'
import {
  GOLDEN_PLAN_FULL as FULL,
  MISSING,
  readRecording,
  sampleOf,
  yieldToRunner,
} from './golden-plan-sample'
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

/** The test-only switch: number size on, at the seeded config unless a pass changes it */
const flagState = {
  linearReadiness: false,
  size: true,
  sizeConfig: { stretchShare: 0.2, minTerms: 5 } as unknown,
}
vi.mock('@/lib/feature-flags', () => ({
  getFlag: async (key: string) =>
    key === 'linear_readiness.enabled'
      ? { enabled: flagState.linearReadiness, config: null }
      : key === 'practice_kinds.number_size'
        ? { enabled: flagState.size, config: flagState.sizeConfig }
        : null,
  getFlagEnabled: async (key: string) =>
    key === 'linear_readiness.enabled' ? flagState.linearReadiness : false,
}))

const { generateSessionPlan } = await import('@/lib/curriculum/session-planner')
const { arithmeticPlanner } = await import('@/lib/curriculum/parts/arithmetic/planner')
const { stretchCountOf } = await import('@/lib/curriculum/parts/arithmetic/size/build')

// As golden-plan.test.ts
const FROZEN_NOW = new Date('2026-06-01T12:00:00.000Z')
const CASE_SEED = 20261128
type PartKey = 'abacus' | 'visualization' | 'linear'
const PART_KEYS: PartKey[] = ['abacus', 'visualization', 'linear']
const SUBSETS: PartKey[][] = [1, 2, 3, 4, 5, 6, 7].map((mask) =>
  PART_KEYS.filter((_, i) => mask & (1 << i))
)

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

interface Case {
  key: string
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

const NEW_PART_FIELDS = new Set(['presentation', 'gameAfter'])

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

/** One case through today's legacy body, with `Math.random` pinned; the plan is kept for `check` */
async function runCase(
  playerId: string,
  c: Case,
  check?: (plan: SessionPlan) => void
): Promise<string> {
  flagState.linearReadiness = c.flag
  const total = c.weights.abacus + c.weights.visualization + c.weights.linear
  const originalRandom = Math.random
  Math.random = new SeededRandom(CASE_SEED).createMathRandomMock()
  try {
    const plan = await generateSessionPlan({
      playerId,
      durationMinutes: c.durationMinutes,
      enabledParts: {
        abacus: c.weights.abacus > 0,
        visualization: c.weights.visualization > 0,
        linear: c.weights.linear > 0,
      },
      config: {
        partTimeWeights: {
          abacus: c.weights.abacus / total,
          visualization: c.weights.visualization / total,
          linear: c.weights.linear / total,
        },
      },
      problemGenerationMode: 'adaptive-bkt',
    }).catch((err: Error) => ({ error: err.name }))
    if ('error' in plan) return `error ${plan.error}`
    check?.(plan)
    await getCurrentEphemeralDb()
      .delete(schema.sessionPlans)
      .where(eq(schema.sessionPlans.id, plan.id))
    return caseLine(plan)
  } finally {
    Math.random = originalRandom
  }
}

/** The stored plan with what differs between two builds masked: ids, times, each part's level */
function storedShape(plan: SessionPlan): unknown {
  const json = JSON.parse(JSON.stringify(plan)) as Record<string, unknown> & {
    parts: { slots: { slotId?: string }[] }[]
    summary: { composition?: { parts?: { level?: unknown }[] } }
  }
  for (const part of json.parts) for (const slot of part.slots) delete slot.slotId
  for (const part of json.summary.composition?.parts ?? []) part.level = '<level>'
  delete json.id
  delete json.createdAt
  return json
}

describe('golden plan with number size on (N9.2)', () => {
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

  const cases = () => [
    ...goldenCases([10, 15, 20], () => true),
    ...goldenCases([5], (s) => s.length === 1),
  ]

  /** Each presentation's entry for a profile, as `code` or `ready` */
  async function entriesOf(playerId: string): Promise<string> {
    const ctx = await arithmeticPlanner.loadContext(playerId, FROZEN_NOW)
    const size = ctx.size
    if (!size) return 'no size context'
    return PART_KEYS.map((p) => {
      const e = size.entries[p]
      return `${p}=${e.ready ? 'ready' : e.code}`
    }).join(' ')
  }

  /** The Advanced, ready: what every part of a plan must hold */
  function checkReadyPlan(solid: ReadonlySet<string>, counted: { stretch: number }) {
    return (plan: SessionPlan) => {
      for (const part of plan.parts) {
        const wide = part.slots.filter((s) => s.stretch)
        if (part.type !== 'abacus') {
          expect(wide).toHaveLength(0)
          expect(part).not.toHaveProperty('size')
          continue
        }
        expect(wide).toHaveLength(stretchCountOf(part.slots.length, 0.2))
        counted.stretch += wide.length
        expect(part.size).toEqual(
          wide.length > 0
            ? { level: 1, digits: 2, stretch: { digits: 3, count: wide.length } }
            : undefined
        )
        for (const slot of wide) {
          expect(slot.purpose).toBe('challenge')
          expect(slot.stretch).toEqual({ digits: 3 })
          const { terms, generationTrace } = slot.problem!
          expect(terms[0]).toBeGreaterThanOrEqual(100)
          for (const term of terms) expect(Math.abs(term)).toBeLessThan(1000)
          for (const step of generationTrace?.steps ?? []) {
            for (const skill of step.skillsUsed) {
              expect(solid.has(skill) || skill === 'basic.directAddition').toBe(true)
            }
          }
        }
      }
    }
  }

  async function run(full: boolean) {
    const recorded = readRecording('golden-plan.snap.txt')
    const all = cases()
    const lines: string[] = []
    const notReady: string[] = []
    const actual: string[] = []
    const expected: string[] = []
    flagState.sizeConfig = { stretchShare: 0.2, minTerms: 5 }
    for (const [p, profile] of TEST_PROFILES.entries()) {
      const playerId = playerIds.get(profile.name)!
      const entries = await entriesOf(playerId)
      const allNotReady = !entries.includes('=ready')
      if (allNotReady) notReady.push(profile.name)
      lines.push(`## ${profile.name} | ${entries}`)
      const sample = full ? all : sampleOf(all, p, 23, TEST_PROFILES.length)
      for (const c of sample) {
        const line = await runCase(playerId, c)
        lines.push(`${c.key} → ${line}`)
        if (allNotReady) {
          actual.push(`${profile.name} ${c.key} → ${line}`)
          expected.push(
            `${profile.name} ${c.key} → ${recorded.get(profile.name)?.get(c.key) ?? MISSING}`
          )
        }
      }
      await yieldToRunner()
    }
    // The Advanced, made ready: the length rule off
    flagState.sizeConfig = { stretchShare: 0.2, minTerms: 0 }
    const advanced = playerIds.get('Advanced')!
    const ctx = await arithmeticPlanner.loadContext(advanced, FROZEN_NOW)
    expect(ctx.size!.entries.abacus).toEqual({ ready: true })
    const solid = ctx.size!.solidSkillIds
    const counted = { stretch: 0 }
    lines.push(`## Advanced (minTerms 0) | ${await entriesOf(advanced)}`)
    const advancedCases = full
      ? all
      : sampleOf(
          all,
          TEST_PROFILES.findIndex((x) => x.name === 'Advanced'),
          5,
          TEST_PROFILES.length
        )
    for (const c of advancedCases) {
      lines.push(`${c.key} → ${await runCase(advanced, c, checkReadyPlan(solid, counted))}`)
    }
    await yieldToRunner()
    flagState.sizeConfig = { stretchShare: 0.2, minTerms: 5 }
    return { text: `${lines.join('\n')}\n`, notReady, actual, expected, counted }
  }

  it.runIf(FULL)(
    'the full matrix, flag on: not-ready profiles match the flag-off recording; the ready Advanced stretches',
    async () => {
      const { text, notReady, actual, expected, counted } = await run(true)
      console.log(`[golden-plan-number-size] not ready on all three: ${notReady.join(', ')}`)
      expect(notReady.length).toBeGreaterThan(0)
      expect(actual).toEqual(expected)
      expect(counted.stretch).toBeGreaterThan(0)
      await expect(text).toMatchFileSnapshot('./__snapshots__/golden-plan-number-size.snap.txt')
    },
    3_600_000
  )

  it.skipIf(FULL)(
    'a sample, flag on: not-ready profiles match the flag-off recording; the ready Advanced stretches',
    async () => {
      const { text, notReady, actual, expected, counted } = await run(false)
      expect(notReady.length).toBeGreaterThan(0)
      expect(actual).toEqual(expected)
      expect(counted.stretch).toBeGreaterThan(0)
      // Each sampled line is the full recording's, section by section
      const sections = (lines: Iterable<string>) => {
        const out = new Map<string, string>()
        let section = ''
        for (const line of lines) {
          if (line.startsWith('## ')) section = line.slice(3).split(' | ')[0]
          else if (line) out.set(`${section} :: ${line.slice(0, line.indexOf(' → '))}`, line)
        }
        return out
      }
      const recorded = sections(
        readFileSync(
          path.join(__dirname, '__snapshots__', 'golden-plan-number-size.snap.txt'),
          'utf8'
        ).split('\n')
      )
      const sampled = sections(text.split('\n'))
      expect(sampled.size).toBeGreaterThan(0)
      expect([...sampled].map(([k, line]) => `${k} → ${line}`)).toEqual(
        [...sampled.keys()].map((k) => `${k} → ${recorded.get(k) ?? MISSING}`)
      )
    },
    600_000
  )

  it('one case per not-ready profile: only composition.parts[].level differs from the flag-off plan', async () => {
    flagState.sizeConfig = { stretchShare: 0.2, minTerms: 5 }
    const c = cases().find((x) => x.key === 'flag=on abacus=1,visualization=1,linear=1 10min')!
    let compared = 0
    for (const profile of TEST_PROFILES.slice(0, 8)) {
      const playerId = playerIds.get(profile.name)!
      if ((await entriesOf(playerId)).includes('=ready')) continue
      const shapes: unknown[] = []
      for (const size of [false, true]) {
        flagState.size = size
        await runCase(playerId, c, (plan) => shapes.push(storedShape(plan)))
      }
      flagState.size = true
      expect(shapes[1]).toEqual(shapes[0])
      compared++
    }
    expect(compared).toBeGreaterThan(0)
  }, 600_000)
})
