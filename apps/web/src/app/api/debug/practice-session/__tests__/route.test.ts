/**
 * @vitest-environment node
 *
 * The dev route's presets (practice-kinds §4 K4): they name their parts as
 * `(kind, presentation)`, and the owner's hand test, `preset: 'minimal'`,
 * still starts a one-part, one-problem abacus session with no break. Runs the
 * route on `EphemeralDatabase` through the real generator.
 */

import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '@/db/schema'
import { playerSessionPreferences } from '@/db/schema/player-session-preferences'
import type { CountingPart } from '@/lib/curriculum/parts/counting-by/content'
import { countingKind } from '@/lib/curriculum/parts/counting-by/server'
import type { TimesTablesPart } from '@/lib/curriculum/parts/times-tables/content'
import type { MultiplyPart } from '@/lib/curriculum/parts/multiply/content'
import { multiplyKind } from '@/lib/curriculum/parts/multiply/server'
import type { DividePart } from '@/lib/curriculum/parts/divide/content'
import type { ReadAbacusPart } from '@/lib/curriculum/parts/read-abacus/content'
import { readAbacusLevel } from '@/lib/curriculum/parts/read-abacus/levels'
import {
  createEphemeralDatabase,
  createTestStudent,
  type EphemeralDbResult,
  getCurrentEphemeralDb,
  setCurrentEphemeralDb,
} from '@/test/journey-simulator/EphemeralDatabase'

vi.mock('server-only', () => ({}))
vi.mock('@/db', () => ({
  get db() {
    return getCurrentEphemeralDb()
  },
  schema,
}))
vi.mock('@/lib/auth/withAuth', () => ({ withAuth: (handler: unknown) => handler }))
const { viewer } = vi.hoisted(() => ({ viewer: { userId: '' } }))
vi.mock('@/lib/viewer', () => ({ getUserId: async () => viewer.userId }))

const { POST } = await import('../route')

async function post(body: unknown, query = '') {
  const res = await (POST as unknown as (req: Request) => Promise<Response>)(
    new Request(`http://test/api/debug/practice-session${query}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  )
  return { status: res.status, json: (await res.json()) as Record<string, unknown> }
}

async function planOf(sessionId: string) {
  const [plan] = await getCurrentEphemeralDb()
    .select()
    .from(schema.sessionPlans)
    .where(eq(schema.sessionPlans.id, sessionId))
  return plan
}

describe('dev route presets name (kind, presentation) (K4)', () => {
  let eph: EphemeralDbResult

  beforeEach(async () => {
    eph = createEphemeralDatabase()
    setCurrentEphemeralDb(eph.db)
    ;({ userId: viewer.userId } = await createTestStudent(eph.db, 'devroute'))
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
    setCurrentEphemeralDb(null)
    eph.cleanup()
  })

  it("the owner's hand test: preset minimal starts one abacus part of one problem, no break", async () => {
    const { status, json } = await post({ preset: 'minimal' })
    expect(status, JSON.stringify(json)).toBe(200)
    expect(json.preset).toBe('minimal')
    expect(json.redirectUrl).toBe(`/practice/${json.playerId}?debug=1`)

    const plan = await planOf(json.sessionId as string)
    expect(plan.status).toBe('in_progress')
    expect(plan.parts.map((p) => [p.kind ?? 'arithmetic', p.presentation ?? p.type])).toEqual([
      ['arithmetic', 'abacus'],
    ])
    expect(plan.parts[0].slots).toHaveLength(1)
    expect(plan.gameBreakSettings?.enabled).toBe(false)
  })

  it('preset game-break: abacus then visualization, one problem each, the break on', async () => {
    const { status, json } = await post({ preset: 'game-break' })
    expect(status, JSON.stringify(json)).toBe(200)
    const plan = await planOf(json.sessionId as string)
    expect(plan.parts.map((p) => [p.kind ?? 'arithmetic', p.presentation ?? p.type])).toEqual([
      ['arithmetic', 'abacus'],
      ['arithmetic', 'visualization'],
    ])
    expect(plan.parts.map((p) => p.slots.length)).toEqual([1, 1])
    expect(plan.gameBreakSettings).toMatchObject({ enabled: true, selectedGame: 'matching' })
  })

  it('preset retry-attribution: abacus then visualization, four problems each, a 1-minute break', async () => {
    const { status, json } = await post({ preset: 'retry-attribution' })
    expect(status, JSON.stringify(json)).toBe(200)
    const plan = await planOf(json.sessionId as string)
    expect(plan.status).toBe('in_progress')
    expect(plan.parts.map((p) => [p.kind ?? 'arithmetic', p.presentation ?? p.type])).toEqual([
      ['arithmetic', 'abacus'],
      ['arithmetic', 'visualization'],
    ])
    expect(plan.parts.map((p) => p.slots.length)).toEqual([4, 4])
    expect(plan.gameBreakSettings).toEqual({
      enabled: true,
      maxDurationMinutes: 1,
      selectionMode: 'auto-start',
      selectedGame: 'matching',
      skipSetupPhase: true,
      useAdaptiveSelection: false,
    })
  })

  it("breaks: false turns the preset's game breaks off; true keeps them", async () => {
    const off = await post({ preset: 'retry-attribution', breaks: false })
    expect(off.status, JSON.stringify(off.json)).toBe(200)
    const offPlan = await planOf(off.json.sessionId as string)
    expect(offPlan.gameBreakSettings).toMatchObject({ enabled: false, selectedGame: 'matching' })
    expect(offPlan.parts.map((p) => p.slots.length)).toEqual([4, 4])

    const on = await post({ preset: 'retry-attribution', breaks: true })
    expect(on.status, JSON.stringify(on.json)).toBe(200)
    expect((await planOf(on.json.sessionId as string)).gameBreakSettings?.enabled).toBe(true)
  })

  it('breaks: false reaches the preferences setupOnly saves', async () => {
    const { status, json } = await post({ preset: 'game-break', setupOnly: true, breaks: false })
    expect(status, JSON.stringify(json)).toBe(200)
    const [prefs] = await getCurrentEphemeralDb()
      .select()
      .from(playerSessionPreferences)
      .where(eq(playerSessionPreferences.playerId, json.playerId as string))
    expect(JSON.parse(prefs.config).gameBreakEnabled).toBe(false)
  })

  it('breaks that is not a boolean is a 400, and creates nothing', async () => {
    const before = await getCurrentEphemeralDb().select().from(schema.players)
    const { status, json } = await post({ preset: 'retry-attribution', breaks: 'no' })
    expect(status).toBe(400)
    expect(json.error).toBe('breaks must be true or false')
    expect(await getCurrentEphemeralDb().select().from(schema.players)).toHaveLength(before.length)
  })

  it('setupOnly saves the preset as preferences: a weight per presentation it names', async () => {
    const { status, json } = await post({ preset: 'minimal', setupOnly: true })
    expect(status, JSON.stringify(json)).toBe(200)
    const [prefs] = await getCurrentEphemeralDb()
      .select()
      .from(playerSessionPreferences)
      .where(eq(playerSessionPreferences.playerId, json.playerId as string))
    expect(JSON.parse(prefs.config).partWeights).toEqual({
      abacus: 1,
      visualization: 0,
      linear: 0,
    })
    // ...and the plan Start runs (K6a-1)
    expect(JSON.parse(prefs.config).plan).toEqual({
      parts: [{ kind: 'arithmetic', presentation: 'abacus', share: 1, gameAfter: true }],
    })
  })

  it('setupOnly for a kid who already has preferences replaces them (K8 review F6)', async () => {
    const first = await post({ preset: 'minimal', setupOnly: true })
    expect(first.status, JSON.stringify(first.json)).toBe(200)
    const again = await post({
      preset: 'game-break',
      setupOnly: true,
      playerId: first.json.playerId,
    })
    expect(again.status, JSON.stringify(again.json)).toBe(200)
    expect(again.json.playerId).toBe(first.json.playerId)
    const rows = await getCurrentEphemeralDb()
      .select()
      .from(playerSessionPreferences)
      .where(eq(playerSessionPreferences.playerId, first.json.playerId as string))
    expect(rows).toHaveLength(1)
    expect(
      JSON.parse(rows[0].config).plan.parts.map((p: { presentation: string }) => p.presentation)
    ).toEqual(['abacus', 'visualization'])
  })

  it('?kind=&presentation= runs that one part with the preset (K6a-1), traced as the dev route', async () => {
    const { status, json } = await post(
      { preset: 'game-break' },
      '?kind=arithmetic&presentation=visualization'
    )
    expect(status, JSON.stringify(json)).toBe(200)
    const plan = await planOf(json.sessionId as string)
    expect(plan.parts.map((p) => [p.kind ?? 'arithmetic', p.presentation ?? p.type])).toEqual([
      ['arithmetic', 'visualization'],
    ])
    expect(plan.parts[0].slots).toHaveLength(1)
    expect((plan.summary as { composition?: { source: string } }).composition?.source).toBe('debug')

    const unknown = await post({ preset: 'minimal' }, '?kind=arithmetic&presentation=nope')
    expect(unknown.status).toBe(400)
  })

  it('preset listening: abacus, then a Listening part at level 3 built directly (K10)', async () => {
    const { status, json } = await post({ preset: 'listening' })
    expect(status, JSON.stringify(json)).toBe(200)
    const plan = await planOf(json.sessionId as string)
    expect(plan.parts.map((p) => [p.kind ?? 'arithmetic', p.presentation ?? p.type])).toEqual([
      ['arithmetic', 'abacus'],
      ['arithmetic', 'listening'],
    ])
    const listening = plan.parts[1] as (typeof plan.parts)[1] & {
      level: number
      pacing: unknown
    }
    expect(listening.type).toBe('listening')
    expect(listening.partNumber).toBe(2)
    expect(listening.level).toBe(3)
    expect(listening.pacing).toEqual({ gapMs: 1200, perTermMs: 2100 })
    expect(listening.slots).toHaveLength(2)
    for (const slot of listening.slots) expect(slot.problem?.terms).toHaveLength(3)
  })

  it('preset counting-by: abacus, then a Counting by part at level 1, three stretches, built directly (CB9)', async () => {
    const { status, json } = await post({ preset: 'counting-by' })
    expect(status, JSON.stringify(json)).toBe(200)
    const plan = await planOf(json.sessionId as string)
    expect(plan.parts.map((p) => [p.kind ?? 'arithmetic', p.presentation ?? p.type])).toEqual([
      ['arithmetic', 'abacus'],
      ['counting_by', 'chain'],
    ])
    expect(plan.parts[0].slots).toHaveLength(2)
    const counting = plan.parts[1] as unknown as CountingPart
    expect(counting.partNumber).toBe(2)
    expect(counting.content.level).toBe(1)
    expect(counting.content.relaxed).toBeUndefined()
    expect(counting.content.items).toHaveLength(3)
    expect(countingKind.isPlayable(counting.content)).toBe(true)
  })

  it('preset counting-by-long: Counting by alone, eight stretches; countingAt sets the level', async () => {
    const long = await post({ preset: 'counting-by-long' })
    expect(long.status, JSON.stringify(long.json)).toBe(200)
    const plan = await planOf(long.json.sessionId as string)
    expect(plan.parts.map((p) => p.kind)).toEqual(['counting_by'])
    expect((plan.parts[0] as unknown as CountingPart).content.items).toHaveLength(8)

    const at = await post({ preset: 'counting-by', countingAt: 8 })
    expect(at.status, JSON.stringify(at.json)).toBe(200)
    const nine = (await planOf(at.json.sessionId as string)).parts[1] as unknown as CountingPart
    expect(nine.content.level).toBe(8)
    // The preset's kid has no complements, so the part is relaxed; a
    // running sum keeps its run whole all the same (A39 7)
    expect(nine.content.relaxed).toBe(true)
    expect(nine.content.items.map((i) => i.cue)).toEqual([
      { cue: 'count', n: 10 },
      { cue: 'count', n: 20 },
      { cue: 'count', n: 30 },
    ])
  })

  it('countingAt outside 1 to 9, or not a whole number, is a 400', async () => {
    for (const countingAt of [0, 10, 2.5, '3']) {
      const { status, json } = await post({ preset: 'counting-by', countingAt })
      expect(status).toBe(400)
      expect(json.error).toBe('countingAt: Counting by has levels 1 to 9')
    }
  })

  it('preset times-tables: Times tables alone at level 1, two minutes, built directly (multiply-divide §12.2)', async () => {
    const { status, json } = await post({ preset: 'times-tables' })
    expect(status, JSON.stringify(json)).toBe(200)
    const plan = await planOf(json.sessionId as string)
    expect(plan.parts.map((p) => [p.kind, p.presentation])).toEqual([['times_tables', 'tables']])
    expect(plan.gameBreakSettings?.enabled).toBe(false)
    const part = plan.parts[0] as unknown as TimesTablesPart
    expect(part.partNumber).toBe(1)
    expect(part.content.level).toBe(1)
    // Two minutes at six seconds a line
    expect(part.content.items).toHaveLength(20)

    const at = await post({ preset: 'times-tables', level: 6, items: 3 })
    expect(at.status, JSON.stringify(at.json)).toBe(200)
    const six = (await planOf(at.json.sessionId as string)).parts[0] as unknown as TimesTablesPart
    expect(six.content.level).toBe(6)
    expect(six.content.items).toHaveLength(3)
  })

  it('times-tables: a level outside 1 to 7, or items outside 1 to 64, is a 400', async () => {
    for (const level of [0, 8, 2.5, '3']) {
      const { status, json } = await post({ preset: 'times-tables', level })
      expect(status).toBe(400)
      expect(json.error).toBe('level: Times tables has levels 1 to 7')
    }
    for (const items of [0, 65, 1.5]) {
      const { status, json } = await post({ preset: 'times-tables', items })
      expect(status).toBe(400)
      expect(json.error).toBe('items: 1 to 64')
    }
  })

  it('preset multiply: Multiply alone at level 5 on 4 rods, four problems, built directly (§12.2)', async () => {
    const { status, json } = await post({ preset: 'multiply' })
    expect(status, JSON.stringify(json)).toBe(200)
    const plan = await planOf(json.sessionId as string)
    expect(plan.parts.map((p) => [p.kind, (p as { presentation?: string }).presentation])).toEqual([
      ['multiply', 'multiply'],
    ])
    const part = plan.parts[0] as unknown as MultiplyPart
    expect(part.content).toMatchObject({ level: 5, rods: 4 })
    expect(part.content.items).toHaveLength(4)
    expect(multiplyKind.isPlayable(part.content)).toBe(true)
    for (const { a, b } of part.content.items) {
      expect(a).toBeGreaterThanOrEqual(10)
      expect(b).toBeLessThan(10)
    }

    // A level past what 4 rods fit is held at the top they fit (6); 5 rods reach 8
    const held = await post({ preset: 'multiply', multiplyAt: 8 })
    const six = (await planOf(held.json.sessionId as string)).parts[0] as unknown as MultiplyPart
    expect(six.content.level).toBe(6)
    const wide = await post({ preset: 'multiply', multiplyAt: 8, multiplyRods: 5 })
    const eight = (await planOf(wide.json.sessionId as string)).parts[0] as unknown as MultiplyPart
    expect(eight.content).toMatchObject({ level: 8, rods: 5 })
  })

  it('presets read-abacus-2s and read-abacus-1s: Read the abacus alone, five pictures, at the levels that hide after 2 s and 1 s (A38.3)', async () => {
    const { updateFlag } = await import('@/lib/feature-flags')
    expect(await updateFlag('practice_kinds.read_abacus', { enabled: true })).toBe(true)
    try {
      for (const [preset, ms] of [
        ['read-abacus-2s', 2000],
        ['read-abacus-1s', 1000],
      ] as const) {
        const { status, json } = await post({ preset })
        expect(status, JSON.stringify(json)).toBe(200)
        const plan = await planOf(json.sessionId as string)
        expect(
          plan.parts.map((p) => [p.kind, (p as { presentation?: string }).presentation])
        ).toEqual([['read_abacus', 'static']])
        const part = plan.parts[0] as unknown as ReadAbacusPart
        expect(part.content.items).toHaveLength(5)
        // The card's name is its time: the preset's level is the one that hides after it
        expect(readAbacusLevel(part.content.level).hideAfterMs, preset).toBe(ms)
      }
    } finally {
      await updateFlag('practice_kinds.read_abacus', { enabled: false })
    }
  })

  it('rods too few for level 1 build no Multiply part (MU7); 3 rods build level 1', async () => {
    for (const multiplyRods of [1, 2]) {
      const { status, json } = await post({ preset: 'multiply', multiplyAt: 1, multiplyRods })
      expect(status, JSON.stringify(json)).toBe(200)
      expect(json.multiplyNotBuilt).toMatch(
        new RegExp(`^Multiply needs an abacus with at least 3 rods; .+'s has ${multiplyRods}\\.$`)
      )
      const plan = await planOf(json.sessionId as string)
      expect(plan.parts.map((p) => p.kind)).toEqual(['arithmetic'])
    }
    const three = await post({ preset: 'multiply', multiplyAt: 1, multiplyRods: 3 })
    expect(three.json.multiplyNotBuilt).toBeUndefined()
    const part = (await planOf(three.json.sessionId as string)).parts[0] as unknown as MultiplyPart
    expect(part.content).toMatchObject({ level: 1, rods: 3, top: 2 })
    expect(part.content.items.length).toBeGreaterThan(0)
  })

  it('multiplyAt outside 1 to 8, or multiplyRods outside 1 to 21, is a 400', async () => {
    for (const multiplyAt of [0, 9, 2.5, '3']) {
      const { status, json } = await post({ preset: 'multiply', multiplyAt })
      expect(status).toBe(400)
      expect(json.error).toBe('multiplyAt: Multiply has levels 1 to 8')
    }
    for (const multiplyRods of [0, 22, 4.5]) {
      const { status } = await post({ preset: 'multiply', multiplyRods })
      expect(status).toBe(400)
    }
  })

  it('seedPacedHistory adds completed sessions the ladders read (K10)', async () => {
    const { status, json } = await post({
      preset: 'listening',
      setupOnly: true,
      seedPacedHistory: [
        { presentation: 'flash_anzan', level: 2 },
        { presentation: 'listening', level: 8 },
      ],
    })
    expect(status, JSON.stringify(json)).toBe(200)
    const { loadPacedHistoryRows } = await import(
      '@/lib/curriculum/parts/arithmetic/presentations/paced/history-query'
    )
    const { flashLevelSessionsOf } = await import(
      '@/lib/curriculum/parts/arithmetic/presentations/flash-anzan/history'
    )
    const { listeningLevelSessionsOf } = await import(
      '@/lib/curriculum/parts/arithmetic/presentations/listening/history'
    )
    const rows = await loadPacedHistoryRows(json.playerId as string)
    expect(rows).toHaveLength(2)
    expect(flashLevelSessionsOf(rows).map((s) => [s.level, s.firstTries.length])).toEqual([[2, 10]])
    expect(listeningLevelSessionsOf(rows).map((s) => s.level)).toEqual([8])
  })

  it('seedPacedHistory seeds a Flash session on the dials, its level found (A47)', async () => {
    const dials = { numbers: 4, perTermMs: 1000, sums: 3 }
    const { status, json } = await post({
      preset: 'flash',
      setupOnly: true,
      seedPacedHistory: [{ presentation: 'flash_anzan', dials }],
    })
    expect(status, JSON.stringify(json)).toBe(200)
    const { loadPacedHistoryRows } = await import(
      '@/lib/curriculum/parts/arithmetic/presentations/paced/history-query'
    )
    const { flashHistoryOf } = await import(
      '@/lib/curriculum/parts/arithmetic/presentations/flash-anzan/history'
    )
    const [session] = flashHistoryOf(await loadPacedHistoryRows(json.playerId as string))
    expect(session.run).toMatchObject({ mode: 'everyday', dials, foundAt: expect.any(String) })
    const bad = await post({
      preset: 'flash',
      setupOnly: true,
      seedPacedHistory: [{ presentation: 'flash_anzan', dials: { ...dials, numbers: 9 } }],
    })
    expect(bad.status).toBe(400)
  })

  it('seedPacedHistory into a named existing player is refused, and writes nothing', async () => {
    const first = await post({ preset: 'minimal', setupOnly: true })
    const kid = first.json.playerId as string
    const { status, json } = await post({
      preset: 'listening',
      setupOnly: true,
      playerId: kid,
      seedPacedHistory: [{ presentation: 'flash_anzan', level: 3 }],
    })
    expect(status).toBe(400)
    expect(json.error).toBe(
      'seedPacedHistory writes made-up sessions, so it is only for the debug player this request creates; leave out playerId to seed history'
    )
    const { loadPacedHistoryRows } = await import(
      '@/lib/curriculum/parts/arithmetic/presentations/paced/history-query'
    )
    expect(await loadPacedHistoryRows(kid)).toEqual([])
  })

  it('a level outside its ladder, or a presentation with none, is a 400', async () => {
    const nine = await post({
      preset: 'listening',
      setupOnly: true,
      seedPacedHistory: [{ presentation: 'listening', level: 9 }],
    })
    expect(nine.status).toBe(400)
    expect(nine.json.error).toBe('seedPacedHistory: listening has levels 1 to 8, not 9')
    const nope = await post({
      preset: 'listening',
      setupOnly: true,
      seedPacedHistory: [{ presentation: 'nope', level: 3 }],
    })
    expect(nope.status).toBe(400)
    expect(nope.json.error).toBe('seedPacedHistory: no ladder to seed for "nope"')
  })

  it('preset number-size: Abacus at size level 1, two stretch problems into 3 digits, its size written (N9.3)', async () => {
    const { status, json } = await post({ preset: 'number-size' })
    expect(status, JSON.stringify(json)).toBe(200)
    const plan = await planOf(json.sessionId as string)
    expect(plan.status).toBe('in_progress')
    expect(plan.gameBreakSettings?.enabled).toBe(false)
    expect(plan.parts.map((p) => [p.kind, p.presentation])).toEqual([['arithmetic', 'abacus']])
    const [part] = plan.parts
    expect(part.size).toEqual({ level: 1, digits: 2, stretch: { digits: 3, count: 2 } })
    expect(part.slots).toHaveLength(4)
    // Purposes unshuffled: the stretch slots at every second place
    expect(part.slots.map((s) => s.stretch?.digits ?? null)).toEqual([null, 3, null, 3])
    for (const slot of part.slots) {
      const terms = slot.problem!.terms
      if (slot.stretch) {
        expect(slot.purpose).toBe('challenge')
        expect(terms[0]).toBeGreaterThanOrEqual(100)
        for (const t of terms) expect(Math.abs(t)).toBeLessThan(1000)
      } else {
        for (const t of terms) expect(Math.abs(t)).toBeLessThan(100)
      }
    }
  }, 60_000)

  it('sizeLevel 2 beside an Abacus part: 3-digit numbers on all three, Linear included, no stretch at the top', async () => {
    // Linear on the visual coupling (its readiness flag off), so a new kid has it
    const { updateFlag } = await import('@/lib/feature-flags')
    expect(await updateFlag('linear_readiness.enabled', { enabled: false })).toBe(true)
    const { status, json } = await post({ preset: 'number-size-trio', sizeLevel: 2 })
    await updateFlag('linear_readiness.enabled', { enabled: true })
    expect(status, JSON.stringify(json)).toBe(200)
    const plan = await planOf(json.sessionId as string)
    expect(plan.parts.map((p) => p.presentation)).toEqual(['abacus', 'visualization', 'linear'])
    for (const part of plan.parts) {
      expect(part.size, part.presentation).toEqual({ level: 2, digits: 3, stretch: null })
      expect(part.slots.some((s) => s.stretch)).toBe(false)
      for (const slot of part.slots) {
        expect(slot.constraints.digitRange?.max).toBe(3)
        for (const t of slot.problem!.terms) expect(Math.abs(t)).toBeLessThan(1000)
      }
    }
  }, 120_000)

  it("sizeLevel 2 on Visualize alone: held behind the new kid's Abacus at level 1, as in production", async () => {
    const { status, json } = await post(
      { preset: 'number-size', sizeLevel: 2 },
      '?kind=arithmetic&presentation=visualization'
    )
    expect(status, JSON.stringify(json)).toBe(200)
    const plan = await planOf(json.sessionId as string)
    expect(plan.parts.map((p) => p.presentation)).toEqual(['visualization'])
    const [part] = plan.parts
    expect(part.size).toBeUndefined()
    for (const slot of part.slots) {
      for (const t of slot.problem!.terms) expect(Math.abs(t)).toBeLessThan(100)
    }
  }, 60_000)

  it('sizeLevel outside the ladder is a 400', async () => {
    for (const sizeLevel of [0, 3, 1.5, '2']) {
      const { status, json } = await post({ preset: 'number-size', sizeLevel })
      expect(status).toBe(400)
      expect(json.error).toBe('sizeLevel: number size has levels 1 to 2')
    }
  })

  it('preset divide: one Divide part built directly, no break; level, rods and facts shape it (multiply-divide §12.2)', async () => {
    const { status, json } = await post({
      preset: 'divide',
      level: 7,
      rods: 4,
      facts: { learned: ['basic.directSubtraction'] },
    })
    expect(status, JSON.stringify(json)).toBe(200)
    const plan = await planOf(json.sessionId as string)
    expect(plan.parts.map((p) => [p.kind, p.presentation])).toEqual([['divide', 'divide']])
    const divide = plan.parts[0] as unknown as DividePart
    expect(divide.content).toMatchObject({ level: 7, rods: 4, showRemainder: true })
    expect(divide.content.items.length).toBeGreaterThanOrEqual(2)
    expect(plan.gameBreakSettings?.enabled).toBe(false)
    // A level past what the rods fit is held at the cap
    const capped = await post({ preset: 'divide', level: 10, rods: 4 })
    const top = (await planOf(capped.json.sessionId as string)).parts[0] as unknown as DividePart
    expect(top.content.level).toBe(8)
    // `solid`, the old name of `learned`, is still read
    const old = await post({ preset: 'divide', facts: { solid: ['basic.directSubtraction'] } })
    expect(old.status, JSON.stringify(old.json)).toBe(200)
  })

  it('preset divide: a level, rods or facts out of range is a 400', async () => {
    for (const body of [
      { level: 0 },
      { level: 11 },
      { rods: 22 },
      { rods: 2.5 },
      { facts: ['x'] },
      { facts: { learned: [1] } },
      { facts: { solid: [1] } },
    ]) {
      const { status } = await post({ preset: 'divide', ...body })
      expect(status, JSON.stringify(body)).toBe(400)
    }
  })

  it('an unknown preset is a 400 that lists the presets', async () => {
    const { status, json } = await post({ preset: 'nope' })
    expect(status).toBe(400)
    expect(json.error).toContain('minimal')
  })
})
