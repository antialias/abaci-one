/**
 * Flash's pure pieces (K8): the ladder and its C52 labels, the settings,
 * the standing's C44 sentence, the level and pace, the history, the part
 * (exactly the level's terms, its pacing stored), the server's payload, and
 * evidence null; and the presentation flag through `availableKinds`,
 * `canonicalize` and `buildOffers`.
 */

import { describe, expect, it, vi } from 'vitest'
import type { PlayerSkillMastery } from '@/db/schema/player-skill-mastery'
import type { SessionPart, SlotResult } from '@/db/schema/session-plans'

const flags = new Map<string, boolean>()
vi.mock('server-only', () => ({}))
vi.mock('@/lib/feature-flags', () => ({
  getFlag: async (key: string) =>
    flags.has(key) ? { enabled: flags.get(key), config: null } : null,
  getFlagConfig: async <T>(_key: string, fallback: T) => fallback,
  getFlagEnabled: async (key: string) => flags.get(key) ?? false,
}))

const { arithmeticKind } = await import('../../../server')
const { availableKinds } = await import('../../../../planner-registry')
const { canonicalize } = await import('../../../../../plan/practice-plan')
const { buildOffers } = await import('../../../../../plan/offers')
const { FLASH_LEVELS, FLASH_STEPS, flashLevel, flashSecondsPerItem } = await import('../levels')
const { flashAnzan, parseFlashSettings } = await import('../presentation')
const { flashLevelSessionsOf } = await import('../history')
const { buildFlashPart, flashLevelInfo, flashOutline, flashStanding } = await import('../planner')
const { flashPayloadOf } = await import('../server')

const AT = '2026-10-01T00:00:00.000Z'

function mastery(skillId: string): PlayerSkillMastery {
  return {
    playerId: 'p',
    skillId,
    isPracticing: true,
    practiceLevel: 'visual',
    lastHadHelp: false,
    createdAt: new Date(),
    lastPracticedAt: null,
  } as unknown as PlayerSkillMastery
}

const READY = ['basic.directAddition', 'basic.heavenBead', 'basic.simpleCombinations']

function flashCtx(history = [] as ReturnType<typeof flashLevelSessionsOf>) {
  return {
    history,
    readySkillIds: new Set(READY),
    frontier: null,
    readySkills: READY.map(mastery),
  }
}

function spec(level: number, minutes = 2) {
  return {
    part: { kind: 'arithmetic', presentation: 'flash_anzan', share: 1, gameAfter: true },
    firstPartNumber: 2,
    minutes,
    fraction: 0.5,
    level: { level, of: FLASH_STEPS, label: flashLevel(level).label },
  }
}

describe('the ladder (A28.8, C52)', () => {
  it('nine steps of numbers and seconds each, labelled as C52 writes them', () => {
    expect(FLASH_LEVELS.map((l) => [l.terms, l.perTermMs])).toEqual([
      [2, 1500],
      [3, 1500],
      [3, 1000],
      [5, 1500],
      [5, 1000],
      [7, 1500],
      [7, 1000],
      [5, 700],
      [7, 700],
    ])
    expect(FLASH_LEVELS.map((l) => l.label)).toEqual([
      '2 numbers, 1.5 seconds each',
      '3 numbers, 1.5 seconds each',
      '3 numbers, 1 second each',
      '5 numbers, 1.5 seconds each',
      '5 numbers, 1 second each',
      '7 numbers, 1.5 seconds each',
      '7 numbers, 1 second each',
      '5 numbers, 0.7 seconds each',
      '7 numbers, 0.7 seconds each',
    ])
  })

  it('sizes an item as numbers × seconds each + 6', () => {
    expect(flashSecondsPerItem(1)).toBe(9)
    expect(flashSecondsPerItem(3)).toBe(9)
    expect(flashSecondsPerItem(9)).toBeCloseTo(10.9)
  })
})

describe('the presentation (§5.1, K8)', () => {
  it('is Flash ⚡, of the head family, 2 minutes to start, recorded not counted', () => {
    expect(flashAnzan).toMatchObject({
      id: 'flash_anzan',
      label: 'Flash',
      emoji: '⚡',
      family: 'head',
      startingMinutes: 2,
      sentence: 'Numbers flash one at a time. Add them in your head, then type the total.',
      masteryMode: null,
      autoPause: false,
    })
    expect(flashAnzan.needsPhysicalAbacus({} as SessionPart)).toBe(false)
  })

  it('takes a level nudge of 1 to 9 and nothing else', () => {
    expect(parseFlashSettings({})).toEqual({})
    expect(parseFlashSettings({ level: { level: 9, at: AT } })).toEqual({
      level: { level: 9, at: AT },
    })
    expect(parseFlashSettings({ level: { level: 10, at: AT } })).toBeNull()
    expect(parseFlashSettings({ level: { level: 0, at: AT } })).toBeNull()
    expect(parseFlashSettings({ level: { level: 2, at: 'soon' } })).toBeNull()
    expect(parseFlashSettings('x')).toBeNull()
  })
})

describe('the standing (C44 = C41)', () => {
  it('ready when some skill is linear-ready before the vetoes', () => {
    expect(flashStanding(flashCtx())).toEqual({ state: 'ready' })
  })

  it('looks mastered once held at level 9 three sessions running', () => {
    const at9 = (id: string) => ({ sessionId: id, completedAt: AT, level: 9, firstTries: [true] })
    expect(flashStanding(flashCtx([at9('a'), at9('b')]))).toEqual({ state: 'ready' })
    expect(flashStanding(flashCtx([at9('a'), at9('b'), at9('c')]))).toEqual({
      state: 'looks-mastered',
      detail: 'At the top level for three sessions in a row.',
    })
  })

  it("not yet with the frontier's sentence and progress", () => {
    const frontier = {
      rank: 0,
      category: 'basic' as const,
      name: 'Basic Skills',
      skillIds: [],
      solidCount: 2,
      total: 6,
    }
    expect(
      flashStanding({ history: [], readySkillIds: new Set(), frontier, readySkills: [] })
    ).toEqual({
      state: 'not-yet',
      code: 'not-ready',
      reason: 'opens when Basic Skills are practiced and mastered. 2 of 6 there.',
      progress: { done: 2, of: 6 },
    })
  })
})

describe('the level and the part', () => {
  it('starts at level 1; a nudge sets it', () => {
    expect(flashLevelInfo(flashCtx(), undefined)).toEqual({
      level: 1,
      of: 9,
      label: '2 numbers, 1.5 seconds each',
      labels: FLASH_LEVELS.map((l) => l.label),
    })
    expect(flashLevelInfo(flashCtx(), { level: { level: 4, at: AT } }).level).toBe(4)
  })

  it('climbs on the shared ladder over its own history', () => {
    const history = flashLevelSessionsOf([
      {
        id: 's1',
        completedAt: AT,
        parts: [
          { kind: 'arithmetic', partNumber: 1, type: 'flash_anzan', presentation: 'flash_anzan' },
        ] as unknown as SessionPart[],
        results: Array.from({ length: 10 }, (_, i) => ({
          slotId: `slot-${i}`,
          partNumber: 1,
          slotIndex: i,
          isCorrect: true,
          kind: 'first',
          round: 0,
          practiceOnly: false,
          timestamp: new Date(AT),
          payload: { kind: 'arithmetic', presentation: 'flash_anzan', level: 2 },
        })) as unknown as SlotResult[],
      },
    ])
    expect(history).toEqual([
      { sessionId: 's1', completedAt: AT, level: 2, firstTries: Array(10).fill(true) },
    ])
    expect(flashLevelInfo(flashCtx(history), undefined).level).toBe(3)
  })

  it('level 3: every problem has exactly 3 terms, the part 1000 ms a term', () => {
    const part = buildFlashPart(spec(3), flashCtx(), undefined, 6)
    expect(part).toMatchObject({
      kind: 'arithmetic',
      partNumber: 2,
      type: 'flash_anzan',
      presentation: 'flash_anzan',
      format: 'vertical',
      useAbacus: false,
      level: 3,
      pacing: { perTermMs: 1000 },
      gameAfter: true,
    })
    expect(part.slots).toHaveLength(6)
    for (const slot of part.slots) {
      expect(slot.problem!.terms).toHaveLength(3)
      expect(slot.problem!.answer).toBe(slot.problem!.terms.reduce((a, b) => a + b, 0))
      for (const skill of slot.problem!.skillsRequired) expect(READY).toContain(skill)
    }
  })

  it('level 8: 5 terms at 700 ms', () => {
    const part = buildFlashPart(spec(8), flashCtx(), undefined, 4)
    expect(part.pacing).toEqual({ perTermMs: 700 })
    for (const slot of part.slots) expect(slot.problem!.terms).toHaveLength(5)
  })

  it('the count is minutes over the level’s seconds an item', () => {
    // 2 minutes at level 3: 120 / 9 = 13
    expect(flashOutline(spec(3))).toEqual([{ type: 'flash_anzan', problemCount: 13 }])
    expect(flashOutline(spec(3), 2)).toEqual([{ type: 'flash_anzan', problemCount: 2 }])
  })
})

describe('the level the ready skills can make (review F1)', () => {
  const BASICS = [
    'basic.directAddition',
    'basic.heavenBead',
    'basic.simpleCombinations',
    'basic.directSubtraction',
    'basic.heavenBeadSubtraction',
    'basic.simpleCombinationsSub',
  ]
  const ctxOf = (skills: string[]) => ({
    history: [],
    readySkillIds: new Set(skills),
    frontier: null,
    readySkills: skills.map(mastery),
  })

  it('direct addition alone at level 6: runs lower, every problem at the level it runs', () => {
    for (let i = 0; i < 20; i++) {
      const part = buildFlashPart(spec(6), ctxOf(['basic.directAddition']), undefined, 6)
      const run = flashLevel(part.level)
      expect(run.terms).toBeLessThanOrEqual(5)
      expect(part.pacing).toEqual({ perTermMs: run.perTermMs })
      expect(part.slots).toHaveLength(6)
      for (const slot of part.slots) expect(slot.problem!.terms).toHaveLength(run.terms)
    }
  })

  it('a dropped level sizes its items at the level it runs', () => {
    const part = buildFlashPart(spec(6, 2), ctxOf(['basic.directAddition']), undefined)
    expect(part.slots).toHaveLength(Math.floor(120 / flashSecondsPerItem(part.level)))
  })

  it('all six basics at level 9 run at level 9', () => {
    for (let i = 0; i < 20; i++) {
      const part = buildFlashPart(spec(9), ctxOf(BASICS), undefined, 6)
      expect(part.level).toBe(9)
      expect(part.pacing).toEqual({ perTermMs: 700 })
      for (const slot of part.slots) expect(slot.problem!.terms).toHaveLength(7)
    }
  })
})

describe('a try (recorded, not counted)', () => {
  const part = {
    kind: 'arithmetic',
    partNumber: 2,
    type: 'flash_anzan',
    presentation: 'flash_anzan',
    format: 'vertical',
    useAbacus: false,
    estimatedMinutes: 2,
    level: 3,
    pacing: { perTermMs: 1000 },
    slots: [
      {
        slotId: 'slot-a',
        index: 0,
        purpose: 'focus',
        constraints: {},
        problem: { terms: [3, 4, 1], answer: 8, skillsRequired: ['basic.directAddition'] },
      },
    ],
  } as unknown as SessionPart

  it("the payload carries the part's level and pacing, and the screen's well-formed observations", () => {
    expect(
      flashPayloadOf(part, {
        kind: 'arithmetic',
        level: 9,
        pacing: { perTermMs: 1 },
        termsRevealedAtMs: [700, 1700.4, 2700],
        replays: 1,
      })
    ).toEqual({
      kind: 'arithmetic',
      presentation: 'flash_anzan',
      level: 3,
      pacing: { perTermMs: 1000 },
      termsRevealedAtMs: [700, 1700, 2700],
      replays: 1,
    })
    expect(
      flashPayloadOf(part, { kind: 'arithmetic', termsRevealedAtMs: ['x'], replays: -1 })
    ).toEqual({
      kind: 'arithmetic',
      presentation: 'flash_anzan',
      level: 3,
      pacing: { perTermMs: 1000 },
    })
  })

  it('snapshotOf keeps the problem on the row and the level on the payload; evidence is null', () => {
    const t = {
      outcome: 'answered' as const,
      answer: 8,
      payload: { kind: 'arithmetic', replays: 0 },
    }
    const snapshot = arithmeticKind.snapshotOf!(part.slots, 'slot-a', t, part)!
    expect(snapshot.fields).toMatchObject({
      slotId: 'slot-a',
      problem: { terms: [3, 4, 1], answer: 8 },
      skillsExercised: ['basic.directAddition'],
    })
    expect(snapshot.payload).toEqual({
      kind: 'arithmetic',
      presentation: 'flash_anzan',
      level: 3,
      pacing: { perTermMs: 1000 },
      replays: 0,
    })
    const row = { skillsExercised: ['basic.directAddition'] } as SlotResult
    expect(
      arithmeticKind.evidenceOf(part, {
        result: row,
        outcome: 'answered',
        payload: snapshot.payload,
      })
    ).toBeNull()
    // Another presentation's try is still evidence
    expect(
      arithmeticKind.evidenceOf(
        { ...part, type: 'abacus', presentation: 'abacus' },
        {
          result: row,
          outcome: 'answered',
          payload: { kind: 'arithmetic' },
        }
      )
    ).toEqual({ skills: ['basic.directAddition'], presentation: 'abacus' })
    // Arithmetic's other presentations keep their bare payload
    expect(
      arithmeticKind.snapshotOf!(part.slots, 'slot-a', t, { ...part, presentation: 'abacus' })!
        .payload
    ).toEqual({ kind: 'arithmetic' })
  })
})

describe('the flag (practice_kinds.flash_anzan, a presentation flag)', () => {
  const plan = {
    parts: [
      { kind: 'arithmetic', presentation: 'abacus', share: 1, gameAfter: true },
      { kind: 'arithmetic', presentation: 'flash_anzan', share: 1, gameAfter: true },
    ],
  }

  it('off: Flash is off, the rest of arithmetic on; its plan part is dropped `off`', async () => {
    flags.clear()
    const isOn = await availableKinds()
    expect(isOn('arithmetic')).toBe(true)
    expect(isOn('arithmetic', 'abacus')).toBe(true)
    expect(isOn('arithmetic', 'flash_anzan')).toBe(false)
    expect(canonicalize(plan, isOn).dropped).toEqual([
      { key: 'arithmetic:flash_anzan', reason: 'off' },
    ])
    const offers = buildOffers({
      prefs: null,
      completedAt: [],
      isKindOn: isOn,
      standingOf: () => ({ state: 'ready' }),
    })
    expect(offers.kinds.map((k) => k.key)).not.toContain('arithmetic:flash_anzan')
    expect(offers.kinds.map((k) => k.key)).toContain('arithmetic:linear')
  })

  it('on: Flash is in the plan and the offers, in the head family: after Visualize, before Linear', async () => {
    flags.set('practice_kinds.flash_anzan', true)
    const isOn = await availableKinds()
    expect(isOn('arithmetic', 'flash_anzan')).toBe(true)
    expect(canonicalize(plan, isOn).dropped).toEqual([])
    const keys = buildOffers({
      prefs: null,
      completedAt: [],
      isKindOn: isOn,
      standingOf: () => ({ state: 'ready' }),
    }).kinds.map((k) => k.key)
    expect(keys.slice(0, 4)).toEqual([
      'arithmetic:abacus',
      'arithmetic:visualization',
      'arithmetic:flash_anzan',
      'arithmetic:linear',
    ])
    flags.clear()
  })
})
