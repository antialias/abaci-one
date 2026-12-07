/**
 * Listening's pure pieces (K10, A36): the eight levels and their C59
 * labels, the standing (Flash's test and Flash at level 3, C58), the level
 * on its own ladder, the part (the level's numbers, its pacing stored, the
 * step-down), what is said, the server's payload, evidence null; and the
 * presentation flag through `availableKinds`, `canonicalize` and `buildOffers`.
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
const { LISTENING_LEVELS, LISTENING_STEPS, listeningLevel, listeningSecondsPerItem } = await import(
  '../levels'
)
const { listening } = await import('../presentation')
const { listeningLevelSessionsOf } = await import('../history')
const {
  buildListeningPart,
  listeningContextOf,
  listeningLevelInfo,
  listeningOutline,
  listeningStanding,
} = await import('../planner')
const { listeningPayloadOf } = await import('../server')
const { utterancesOf, clipIdsOfProblems } = await import('../utterances')
const { isSelfPacedTry, itemTimeMsOf, pacedTries } = await import('../../../../presentations')
const { flashStanding, flashContextOf } = await import('../../flash-anzan/planner')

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

/** A ladder session at `level`, every first try `right` */
const session = (id: string, level: number, right = true) => ({
  sessionId: id,
  completedAt: AT,
  level,
  firstTries: Array(10).fill(right),
})

/** Flash history whose next level is `level` (each level held up once climbs one) */
function flashAt(level: number) {
  return Array.from({ length: level - 1 }, (_, i) => session(`f${i}`, level - 1 - i)).slice(0, 1)
}

const BASIC = {
  rank: 0,
  category: 'basic' as never,
  name: 'Basic Skills',
  skillIds: READY,
  solidCount: 2,
  total: 6,
}

function ctxOf({
  history = [] as ReturnType<typeof listeningLevelSessionsOf>,
  flash = flashAt(3),
  skills = READY,
  frontier = BASIC as typeof BASIC | null,
} = {}) {
  return listeningContextOf(
    history,
    flash,
    { readyBeforeVetoSkillIds: new Set(skills), frontier },
    skills.map(mastery)
  )
}

function spec(level: number, minutes = 2) {
  return {
    part: { kind: 'arithmetic', presentation: 'listening', share: 1, gameAfter: true },
    firstPartNumber: 2,
    minutes,
    fraction: 0.5,
    level: { level, of: LISTENING_STEPS, label: listeningLevel(level).label },
  }
}

describe('the ladder (A36, C59)', () => {
  it('eight levels: 2, 3, 5, 7 numbers, each slowly then quickly', () => {
    expect(LISTENING_LEVELS.map((l) => [l.terms, l.gapMs, l.perTermMs, l.label])).toEqual([
      [2, 1200, 2100, '2 numbers, slowly'],
      [2, 500, 1400, '2 numbers, quickly'],
      [3, 1200, 2100, '3 numbers, slowly'],
      [3, 500, 1400, '3 numbers, quickly'],
      [5, 1200, 2100, '5 numbers, slowly'],
      [5, 500, 1400, '5 numbers, quickly'],
      [7, 1200, 2100, '7 numbers, slowly'],
      [7, 500, 1400, '7 numbers, quickly'],
    ])
  })

  it('sizes an item as numbers × (900 + gap) ms + 6 s', () => {
    expect(listeningSecondsPerItem(1)).toBeCloseTo(2 * 2.1 + 6, 9)
    expect(listeningSecondsPerItem(8)).toBeCloseTo(7 * 1.4 + 6, 9)
  })
})

describe('the presentation', () => {
  it('is Listening 👂, of the head family, 2 minutes to start, recorded not counted', () => {
    expect(listening).toMatchObject({
      id: 'listening',
      label: 'Listening',
      emoji: '👂',
      family: 'head',
      startingMinutes: 2,
      masteryMode: null,
    })
  })
})

describe('the standing (C58)', () => {
  it('no Flash history: not yet, Flash at level 1', () => {
    expect(listeningStanding(ctxOf({ flash: [] }))).toEqual({
      state: 'not-yet',
      code: 'not-ready',
      reason: 'opens when Flash reaches level 3. Flash is at level 1.',
      progress: { done: 1, of: 3 },
    })
  })

  it("Flash's next level 2: not yet; 3: ready", () => {
    const two = [session('f1', 1)]
    expect(ctxOf({ flash: two }).flashLevel).toBe(2)
    expect(listeningStanding(ctxOf({ flash: two }))).toMatchObject({
      state: 'not-yet',
      reason: 'opens when Flash reaches level 3. Flash is at level 2.',
      progress: { done: 2, of: 3 },
    })
    const three = [session('f2', 2)]
    expect(ctxOf({ flash: three }).flashLevel).toBe(3)
    expect(listeningStanding(ctxOf({ flash: three }))).toEqual({ state: 'ready' })
  })

  it("no skill passing Flash's test: what Flash says for that kid, never C58 (Flash at level 5)", () => {
    const five = [session('f4', 4)]
    const ctx = ctxOf({ flash: five, skills: [] })
    expect(ctx.flashLevel).toBe(5)
    const flash = flashStanding(
      flashContextOf([], { readyBeforeVetoSkillIds: new Set(), frontier: BASIC } as never, [])
    )
    expect(listeningStanding(ctx)).toEqual(flash)
    expect(listeningStanding(ctx)).toEqual({
      state: 'not-yet',
      code: 'not-ready',
      reason: 'opens when Basic Skills are practiced and mastered. 2 of 6 there.',
      progress: { done: 2, of: 6 },
    })
    // No frontier: Flash's own words for that too
    expect(listeningStanding(ctxOf({ flash: five, skills: [], frontier: null }))).toEqual({
      state: 'not-yet',
      code: 'not-ready',
      reason: 'no skill is marked ready for it yet.',
    })
  })

  it('both missing: the skills are said first (C58 would be wrong while no skill passes)', () => {
    expect(listeningStanding(ctxOf({ flash: [], skills: [] }))).toMatchObject({
      reason: 'opens when Basic Skills are practiced and mastered. 2 of 6 there.',
    })
  })

  it('the flag off (no context): not yet', () => {
    expect(listeningStanding(null)).toMatchObject({ state: 'not-yet' })
  })

  it('looks mastered once held at level 8 three sessions running', () => {
    const top = [session('a', 8), session('b', 8), session('c', 8)]
    expect(listeningStanding(ctxOf({ history: top.slice(0, 2) }))).toEqual({ state: 'ready' })
    expect(listeningStanding(ctxOf({ history: top }))).toEqual({
      state: 'looks-mastered',
      detail: 'At the top level for three sessions in a row.',
    })
  })
})

describe('the level and the part', () => {
  it('starts at level 1 whatever Flash is at; a nudge sets it', () => {
    expect(listeningLevelInfo(ctxOf({ flash: [session('f', 8)] }), undefined)).toEqual({
      level: 1,
      of: 8,
      label: '2 numbers, slowly',
      labels: LISTENING_LEVELS.map((l) => l.label),
    })
    expect(listeningLevelInfo(ctxOf(), { level: { level: 5, at: AT } }).level).toBe(5)
    expect(listeningLevelInfo(ctxOf(), { level: { level: 9, at: AT } }).level).toBe(1)
  })

  it('climbs on its own history, never on Flash’s', () => {
    const history = listeningLevelSessionsOf([
      {
        id: 's1',
        status: 'completed',
        completedAt: AT,
        parts: [
          { kind: 'arithmetic', partNumber: 1, type: 'flash_anzan', presentation: 'flash_anzan' },
          { kind: 'arithmetic', partNumber: 2, type: 'listening', presentation: 'listening' },
        ] as unknown as SessionPart[],
        results: Array.from({ length: 20 }, (_, i) => ({
          slotId: `slot-${i}`,
          partNumber: i < 10 ? 1 : 2,
          slotIndex: i % 10,
          isCorrect: true,
          kind: 'first',
          round: 0,
          practiceOnly: false,
          timestamp: new Date(AT),
          payload: {
            kind: 'arithmetic',
            presentation: i < 10 ? 'flash_anzan' : 'listening',
            level: i < 10 ? 6 : 2,
          },
        })) as unknown as SlotResult[],
      },
    ])
    expect(history).toEqual([session('s1', 2)])
    expect(listeningLevelInfo(ctxOf({ history }), undefined).level).toBe(3)
  })

  it('level 3: every problem has exactly 3 numbers; the part stores level and pacing', () => {
    const part = buildListeningPart(spec(3), ctxOf().readySkills, undefined, 6)
    expect(part.presentation).toBe('listening')
    expect(part.level).toBe(3)
    expect(part.pacing).toEqual({ gapMs: 1200, perTermMs: 2100 })
    expect(part.slots).toHaveLength(6)
    for (const slot of part.slots) expect(slot.problem!.terms).toHaveLength(3)
  })

  it('the count is minutes over the level’s seconds an item', () => {
    const part = buildListeningPart(spec(4, 2), ctxOf().readySkills, undefined)
    expect(part.slots).toHaveLength(Math.floor(120 / listeningSecondsPerItem(part.level)))
    expect(listeningOutline(spec(4, 2))).toEqual([
      { type: 'listening', problemCount: Math.floor(120 / listeningSecondsPerItem(4)) },
    ])
  })

  it('steps down to a level the ready skills can make, and never throws', () => {
    for (let i = 0; i < 20; i++) {
      const part = buildListeningPart(spec(8), [mastery('basic.directAddition')], undefined, 6)
      const run = listeningLevel(part.level)
      expect(part.level).toBeLessThanOrEqual(8)
      expect(part.pacing).toEqual({ gapMs: run.gapMs, perTermMs: run.perTermMs })
      for (const slot of part.slots) expect(slot.problem!.terms).toHaveLength(run.terms)
    }
  })
})

describe('what is said', () => {
  it('one utterance a number: a two-part number is its clips, a minus its own clip', () => {
    expect(utterancesOf([23, -7, 100])).toEqual([
      { clipIds: ['number-20', 'number-3'], text: '23' },
      { clipIds: ['operator-minus', 'number-7'], text: 'minus 7' },
      { clipIds: ['number-1', 'number-hundred'], text: '100' },
    ])
    expect(clipIdsOfProblems([{ terms: [5, -5] }, { terms: [5, 12] }])).toEqual([
      'number-5',
      'operator-minus',
      'number-12',
    ])
  })
})

describe('a try (recorded, not counted)', () => {
  const part = {
    kind: 'arithmetic',
    partNumber: 2,
    type: 'listening',
    presentation: 'listening',
    format: 'vertical',
    useAbacus: false,
    estimatedMinutes: 2,
    level: 4,
    pacing: { gapMs: 500, perTermMs: 1400 },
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

  it("the payload is the part's level and pacing; replays and spoke only when well formed", () => {
    expect(
      listeningPayloadOf(part, {
        kind: 'arithmetic',
        level: 8,
        pacing: { gapMs: 1, perTermMs: 1 },
        replays: 2,
        spoke: 'clips',
      })
    ).toEqual({
      kind: 'arithmetic',
      presentation: 'listening',
      level: 4,
      pacing: { gapMs: 500, perTermMs: 1400 },
      replays: 2,
      spoke: 'clips',
    })
    for (const hostile of [
      { replays: -1, spoke: 'telepathy' },
      { replays: 1.5, spoke: 3 },
      { replays: 1000, spoke: null },
      { replays: '2', spoke: ['clips'] },
      { presentation: 'abacus', termsRevealedAtMs: [1] },
    ]) {
      expect(listeningPayloadOf(part, { kind: 'arithmetic', ...hostile })).toEqual({
        kind: 'arithmetic',
        presentation: 'listening',
        level: 4,
        pacing: { gapMs: 500, perTermMs: 1400 },
      })
    }
    expect(
      listeningPayloadOf(part, { kind: 'arithmetic', replays: 999, spoke: 'browser' })
    ).toMatchObject({ replays: 999, spoke: 'browser' })
  })

  it('snapshotOf keeps the problem on the row and the level on the payload; evidence is null', () => {
    const t = {
      outcome: 'answered' as const,
      answer: 8,
      payload: { kind: 'arithmetic', replays: 1, spoke: 'clips' },
    }
    const snapshot = arithmeticKind.snapshotOf!(part.slots, 'slot-a', t, part)!
    expect(snapshot.fields).toMatchObject({
      slotId: 'slot-a',
      problem: { terms: [3, 4, 1], answer: 8 },
    })
    expect(snapshot.payload).toEqual({
      kind: 'arithmetic',
      presentation: 'listening',
      level: 4,
      pacing: { gapMs: 500, perTermMs: 1400 },
      replays: 1,
      spoke: 'clips',
    })
    const row = { skillsExercised: ['basic.directAddition'] } as SlotResult
    expect(
      arithmeticKind.evidenceOf(part, {
        result: row,
        outcome: 'answered',
        payload: snapshot.payload,
      })
    ).toBeNull()
  })
})

describe("the readers of tries (A33's F2, F4)", () => {
  const listeningTry = {
    payload: { kind: 'arithmetic', presentation: 'listening', level: 4 },
    responseTimeMs: 3000,
    problem: { terms: [3, 4, 1] },
  }
  const abacusTry = {
    payload: { kind: 'arithmetic' },
    responseTimeMs: 3000,
    problem: { terms: [3, 4] },
  }

  it('a Listening try paces itself: no pace, threshold or speed reads it', () => {
    expect(isSelfPacedTry(listeningTry)).toBe(true)
    expect(pacedTries([listeningTry, abacusTry])).toEqual([abacusTry])
  })

  it("its whole time on the item is the answer time plus the part's perTermMs a number", () => {
    const part = { pacing: { gapMs: 500, perTermMs: 1400 } }
    expect(itemTimeMsOf(listeningTry, part)).toBe(3000 + 3 * 1400)
    expect(itemTimeMsOf(abacusTry, part)).toBe(3000)
  })
})

describe('the flag (practice_kinds.listening, a presentation flag)', () => {
  const plan = {
    parts: [
      { kind: 'arithmetic', presentation: 'abacus', share: 1, gameAfter: true },
      { kind: 'arithmetic', presentation: 'listening', share: 1, gameAfter: true },
    ],
  }
  const offersOf = (isOn: Awaited<ReturnType<typeof availableKinds>>) =>
    buildOffers({
      prefs: null,
      completedAt: [],
      isKindOn: isOn,
      standingOf: () => ({ state: 'ready' }),
    }).kinds.map((k) => k.key)

  it('off: Listening is off, the rest of arithmetic on; its plan part sits out `off`', async () => {
    flags.clear()
    const isOn = await availableKinds()
    expect(isOn('arithmetic', 'abacus')).toBe(true)
    expect(isOn('arithmetic', 'listening')).toBe(false)
    expect(canonicalize(plan, isOn).dropped).toEqual([
      { key: 'arithmetic:listening', reason: 'off' },
    ])
    expect(offersOf(isOn)).not.toContain('arithmetic:listening')
  })

  it('on: Listening is in the plan and the offers, after Flash', async () => {
    flags.set('practice_kinds.listening', true)
    flags.set('practice_kinds.flash_anzan', true)
    const isOn = await availableKinds()
    expect(isOn('arithmetic', 'listening')).toBe(true)
    expect(canonicalize(plan, isOn).dropped).toEqual([])
    const keys = offersOf(isOn)
    expect(keys.indexOf('arithmetic:listening')).toBe(keys.indexOf('arithmetic:flash_anzan') + 1)
    flags.clear()
  })
})
