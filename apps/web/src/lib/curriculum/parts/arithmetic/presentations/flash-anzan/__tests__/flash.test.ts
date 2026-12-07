/**
 * Flash's pure pieces (K8, A47): the old ladder and its C52 labels, the
 * settings, the standing, the start screen's dials and words for each
 * reason, the part (every slot at its own dials, the run on the part), the
 * server's payload, and evidence null; and the presentation flag through
 * `availableKinds`, `canonicalize` and `buildOffers`.
 */

import { describe, expect, it, vi } from 'vitest'
import type { PlayerSkillMastery } from '@/db/schema/player-skill-mastery'
import type { SessionPart, SlotResult } from '@/db/schema/session-plans'
import type { FlashDials, FlashRun } from '../dials'
import type { FlashHistorySession } from '../finding'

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
const { FLASH_LEVELS, flashSecondsPerItem } = await import('../levels')
const { flashAnzan, parseFlashSettings } = await import('../presentation')
const {
  buildFlashPart,
  flashContextOf,
  flashLevelInfo,
  flashOutline,
  flashSecondsPerItemOf,
  flashStanding,
} = await import('../planner')
const { boundsOf, everydayRunOf, FLASH_EASIEST, findingRunOf, fits } = await import('../dials')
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

function flashCtx(sessions: FlashHistorySession[] = []) {
  return flashContextOf(
    sessions,
    { readyBeforeVetoSkillIds: new Set(READY), frontier: null } as never,
    READY.map(mastery)
  )
}

function spec(settings?: unknown, minutes = 2) {
  return {
    part: {
      kind: 'arithmetic',
      presentation: 'flash_anzan',
      share: 1,
      gameAfter: true,
      ...(settings ? { settings } : {}),
    },
    firstPartNumber: 2,
    minutes,
    fraction: 0.5,
    level: null,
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

  it('keeps a hand change of the dials and the find-the-level switch, each with its time (A47)', () => {
    const dials = { numbers: 4, perTermMs: 700, sums: 3, at: AT }
    const finding = { on: false, at: AT }
    expect(parseFlashSettings({ dials, finding, level: { level: 2, at: AT } })).toEqual({
      dials,
      finding,
      level: { level: 2, at: AT },
    })
    expect(parseFlashSettings({ dials: { ...dials, numbers: 8 } })).toBeNull()
    expect(parseFlashSettings({ dials: { ...dials, perTermMs: 900 } })).toBeNull()
    expect(parseFlashSettings({ dials: { ...dials, at: undefined } })).toBeNull()
    expect(parseFlashSettings({ finding: { on: 'yes', at: AT } })).toBeNull()
    expect(parseFlashSettings({ finding: { on: true } })).toBeNull()
  })
})

const sessionAt = (
  at: string,
  run: FlashRun | null,
  level: number | null = null,
  gaveUp = false
): FlashHistorySession => ({ at, finished: true, run, level, gaveUp })

const everydayAt = (dials: FlashDials, foundAt: string | null = null) =>
  everydayRunOf(dials, boundsOf(READY), { lastHarder: null, next: 'numbers', foundAt })

describe('the standing (C44 = C41, A47 §3.6)', () => {
  it('ready when some skill is linear-ready before the vetoes', () => {
    expect(flashStanding(flashCtx())).toEqual({ state: 'ready' })
  })

  it('looks mastered once three sessions running ended at the top of every dial offered', () => {
    // Without carrying the top is sums 3: 7 numbers at 0.7 seconds (an old level 9 too)
    const top = sessionAt(AT, everydayAt({ numbers: 7, perTermMs: 700, sums: 3 }))
    const old9 = sessionAt(AT, null, 9)
    const below = sessionAt(AT, everydayAt({ numbers: 7, perTermMs: 1000, sums: 3 }))
    expect(flashStanding(flashCtx([top, old9]))).toEqual({ state: 'ready' })
    expect(flashStanding(flashCtx([top, below, old9]))).toEqual({ state: 'ready' })
    expect(flashStanding(flashCtx([top, old9, top]))).toEqual({
      state: 'looks-mastered',
      detail: 'At the top level for three sessions in a row.',
    })
  })

  it('a session left unfinished is no evidence of the top, and a newer one below it takes the standing away (A49)', () => {
    const topDials = { numbers: 7, perTermMs: 700, sums: 3 } as FlashDials
    const top = sessionAt(AT, everydayAt(topDials))
    const left = (dials: FlashDials): FlashHistorySession => ({
      ...sessionAt(AT, everydayAt(dials)),
      finished: false,
    })
    const mastered = {
      state: 'looks-mastered',
      detail: 'At the top level for three sessions in a row.',
    }
    // Two finished at the top and one left unfinished there: not three
    expect(flashStanding(flashCtx([left(topDials), top, top]))).toEqual({ state: 'ready' })
    // Three finished at the top, then one left at the top: still mastered
    expect(flashStanding(flashCtx([left(topDials), top, top, top]))).toEqual(mastered)
    // Three finished at the top, then one left a step below: the next start
    // is below the top, so the screen must not also offer "mastered"
    const below = left({ numbers: 7, perTermMs: 1000, sums: 3 } as FlashDials)
    expect(flashStanding(flashCtx([below, top, top, top]))).toEqual({ state: 'ready' })
    // An older unfinished one below the top does not: the newest is at the top
    expect(flashStanding(flashCtx([top, below, top, top]))).toEqual(mastered)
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
      flashStanding(flashContextOf([], { readyBeforeVetoSkillIds: new Set(), frontier }, []))
    ).toEqual({
      state: 'not-yet',
      code: 'not-ready',
      reason: 'opens when Basic Skills are practiced and mastered. 2 of 6 there.',
      progress: { done: 2, of: 6 },
    })
  })
})

describe('the start screen (A47, decisions §5, approved spec §2)', () => {
  const NOW = new Date('2026-12-06T12:00:00.000Z')
  const DAY_BEFORE = '2026-12-05T10:00:00.000Z'
  const info = (sessions: FlashHistorySession[], settings?: unknown) =>
    flashLevelInfo(flashCtx(sessions), settings, NOW)

  it('a first Flash: finding on at the easiest dials, the three rows in display order', () => {
    const level = info([])
    expect(level).toMatchObject({ level: 1, of: 9, label: '2 numbers, 1.5 seconds each' })
    expect(level.labels).toEqual(FLASH_LEVELS.map((l) => l.label))
    expect(level.dials?.map((d) => [d.id, d.label, d.value])).toEqual([
      ['numbers', 'NUMBERS', 2],
      ['perTermMs', 'SECONDS EACH', 2000],
      ['sums', 'SUMS LIKE', 1],
    ])
    const [numbers, seconds, sums] = level.dials!
    expect(numbers.options.map((o) => [o.label, o.offered])).toEqual([
      ['2', true],
      ['3', true],
      ['4', true],
      ['5', true],
      ['6', false],
      ['7', false],
    ])
    // Minus side first: on SECONDS EACH that is the faster side
    expect(seconds.options.map((o) => o.label)).toEqual(['0.7', '1', '1.5', '2'])
    expect(sums.options.map((o) => [o.label, o.offered])).toEqual([
      ['3 + 5', true],
      ['7 + 8', false],
      ['23 + 50', true],
      ['67 + 14', false],
    ])
    // A step not offered carries why (F6); one offered carries none
    expect(numbers.options.map((o) => o.why)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      'More than 5 numbers need harder sums.',
      'More than 5 numbers need harder sums.',
    ])
    expect(seconds.options.every((o) => o.why === undefined)).toBe(true)
    expect(sums.options.map((o) => o.why)).toEqual([
      undefined,
      'Sums with carrying need a friend of 10 ready.',
      undefined,
      'Sums with carrying need a friend of 10 ready.',
    ])
    expect(level).not.toHaveProperty('dialsWhy')
    expect(level.finding).toEqual({
      on: true,
      heading: 'On for the next session',
      text: "<Name> hasn't done Flash yet. Flash will start easy and climb until it finds the level.",
      after: {
        change: {
          on: true,
          heading: 'On for the next session',
          text: 'The level was changed by hand. Flash will start there and move after every answer until it fits <Name>.',
        },
        switchOn: {
          on: true,
          heading: 'On for the next session',
          text: 'You turned this on. Flash will start at the level below and move after every answer until it fits <Name>.',
        },
        switchOff: {
          on: false,
          text: 'Off. Flash will run at the level below and move only a step at a time.',
        },
      },
    })
  })

  it("a hand change: finding on at the hand's dials; no carrying ready says the carrying line", () => {
    const level = info([], { level: { level: 4, at: AT } })
    expect(level.dials?.map((d) => d.value)).toEqual([5, 1500, 3])
    expect(level.level).toBe(4)
    expect(level.finding?.text).toBe(
      'The level was changed by hand. Flash will start there and move after every answer until it fits <Name>.'
    )
    // At 23 + 50 with no friend of 10 ready, the next sums say why (F6)
    const sums = level.dials![2]
    expect(sums.options.find((o) => o.value === 4)).toMatchObject({
      offered: false,
      why: 'Sums with carrying need a friend of 10 ready.',
    })
    const dials = { numbers: 3, perTermMs: 1000, sums: 3, at: '2026-12-06T09:00:00.000Z' }
    const byDials = info([sessionAt(DAY_BEFORE, everydayAt(FLASH_EASIEST))], { dials })
    expect(byDials.dials?.map((d) => d.value)).toEqual([3, 1000, 3])
    expect(byDials.finding?.on).toBe(true)
  })

  it('a gap of three weeks or more: the weeks in the words', () => {
    const level = info([sessionAt('2026-11-01T10:00:00.000Z', everydayAt(FLASH_EASIEST))])
    expect(level.finding?.text).toBe(
      "It has been 5 weeks since <Name>'s last Flash. Flash will start a little easier and move after every answer."
    )
  })

  it('a give-up, an unfinished finding, the switch, and the first session on the dials', () => {
    const gaveUp = info([sessionAt(DAY_BEFORE, everydayAt(FLASH_EASIEST), null, true)])
    expect(gaveUp.finding?.text).toBe(
      '<Name> gave up more than once last time. Flash will start easier and move after every answer.'
    )
    const unfinished = info([
      sessionAt(DAY_BEFORE, findingRunOf('first', FLASH_EASIEST, boundsOf(READY))),
    ])
    expect(unfinished.finding?.text).toBe('Still finding the level from last time.')
    const switched = info([sessionAt(DAY_BEFORE, everydayAt(FLASH_EASIEST))], {
      finding: { on: true, at: '2026-12-06T09:00:00.000Z' },
    })
    expect(switched.finding?.text).toBe(
      'You turned this on. Flash will start at the level below and move after every answer until it fits <Name>.'
    )
    const old = info([sessionAt(DAY_BEFORE, null, 5)])
    expect(old.finding?.text).toBe(
      'Flash now finds the level in three parts. It will start where <Name> was and move after every answer until it fits.'
    )
    expect(old.dials?.map((d) => d.value)).toEqual([5, 1000, 3])
  })

  it('off by hand, and off with the level found', () => {
    const dials = { numbers: 4, perTermMs: 1500, sums: 3 } as FlashDials
    const off = info([sessionAt(DAY_BEFORE, everydayAt(dials))], {
      finding: { on: false, at: '2026-12-06T09:00:00.000Z' },
    })
    expect(off.finding).toMatchObject({
      on: false,
      text: 'Off. Flash will run at the level below and move only a step at a time.',
    })
    expect(off.finding?.heading).toBeUndefined()
    const found = info([sessionAt(DAY_BEFORE, everydayAt(dials, DAY_BEFORE))])
    expect(found.finding).toMatchObject({
      on: false,
      text: `Found on <Day:${DAY_BEFORE}>. It moves a step at a time by itself.`,
    })
    // F5: the moment, not a day: 7:30 in the evening in Chicago is the next day in UTC
    const evening = '2026-12-07T01:30:00.000Z'
    const foundEvening = info([sessionAt(DAY_BEFORE, everydayAt(dials, evening))])
    expect(foundEvening.finding?.text).toBe(
      'Found on <Day:2026-12-07T01:30:00.000Z>. It moves a step at a time by itself.'
    )
    expect(found.dials?.map((d) => d.value)).toEqual([4, 1500, 3])
  })

  it('the panel time is sized from the start dials: numbers × seconds each + 6', () => {
    expect(flashSecondsPerItemOf(flashCtx(), undefined)).toBe(2 * 2 + 6)
    expect(flashSecondsPerItemOf(flashCtx(), { level: { level: 9, at: AT } })).toBeCloseTo(
      7 * 0.7 + 6
    )
  })
})

describe('the part (A47)', () => {
  it('a first Flash: every slot at the easiest dials, carrying them, the run on the part', () => {
    const part = buildFlashPart(spec(), flashCtx(), 6)
    expect(part).toMatchObject({
      kind: 'arithmetic',
      partNumber: 2,
      type: 'flash_anzan',
      presentation: 'flash_anzan',
      format: 'vertical',
      useAbacus: false,
      pacing: { perTermMs: 2000 },
      gameAfter: true,
      flash: { mode: 'finding', reason: 'first', dials: FLASH_EASIEST },
    })
    expect(part).not.toHaveProperty('level')
    expect(part.slots).toHaveLength(6)
    for (const slot of part.slots) {
      expect(slot.flash).toEqual(FLASH_EASIEST)
      expect(fits(slot.problem!, FLASH_EASIEST)).toBe(true)
      for (const skill of slot.problem!.skillsRequired) expect(READY).toContain(skill)
    }
  })

  it('a hand change at the old level 8: 5 two-digit numbers at 0.7 seconds, no ten crossed', () => {
    const part = buildFlashPart(spec({ level: { level: 8, at: AT } }), flashCtx(), 4)
    expect(part.pacing).toEqual({ perTermMs: 700 })
    for (const slot of part.slots) {
      expect(slot.flash).toEqual({ numbers: 5, perTermMs: 700, sums: 3 })
      expect(fits(slot.problem!, slot.flash as FlashDials)).toBe(true)
    }
  })

  it('everyday: the first problem is one number fewer (decisions)', () => {
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const dials = { numbers: 5, perTermMs: 1000, sums: 3 } as FlashDials
    const part = buildFlashPart(spec(), flashCtx([sessionAt(yesterday, everydayAt(dials))]), 3)
    expect(part.flash).toMatchObject({ mode: 'everyday', dials })
    expect(part.slots.map((s) => s.flash)).toEqual([{ ...dials, numbers: 4 }, dials, dials])
    for (const slot of part.slots) expect(fits(slot.problem!, slot.flash as FlashDials)).toBe(true)
  })

  it('the count is minutes over the start dials’ seconds an item', () => {
    // 2 minutes at the easiest: 120 / (2 × 2 + 6) = 12
    expect(flashOutline(spec(), flashCtx())).toEqual([{ type: 'flash_anzan', problemCount: 12 }])
    expect(flashOutline(spec(), flashCtx(), 2)).toEqual([{ type: 'flash_anzan', problemCount: 2 }])
  })

  it("direct addition alone: every slot's problem fits the dials it carries", () => {
    const ctx = flashContextOf(
      [],
      { readyBeforeVetoSkillIds: new Set(['basic.directAddition']), frontier: null } as never,
      [mastery('basic.directAddition')]
    )
    for (let i = 0; i < 10; i++) {
      const part = buildFlashPart(spec({ level: { level: 6, at: AT } }), ctx, 4)
      for (const slot of part.slots)
        expect(fits(slot.problem!, slot.flash as FlashDials)).toBe(true)
    }
  })

  it('direct addition alone at 5 numbers with 3 + 5: the run starts at the 4 its first slot was made at (F3)', () => {
    const ctx = flashContextOf(
      [],
      { readyBeforeVetoSkillIds: new Set(['basic.directAddition']), frontier: null } as never,
      [mastery('basic.directAddition')]
    )
    const hand = { dials: { numbers: 5, perTermMs: 2000, sums: 1, at: AT } }
    for (let i = 0; i < 5; i++) {
      const part = buildFlashPart(spec(hand), ctx, 4)
      expect(part.flash).toMatchObject({ mode: 'finding', dials: { numbers: 4, sums: 1 } })
      expect(part.slots[0].flash).toEqual((part.flash as { dials: object }).dials)
      expect(part.pacing).toEqual({ perTermMs: 2000 })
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
      finding: false,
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
      finding: false,
      level: 3,
      pacing: { perTermMs: 1000 },
    })
  })

  it("from A47 the payload carries the answered slot's dials and its seconds, never a level", () => {
    const dials = { numbers: 4, perTermMs: 700, sums: 3 }
    expect(
      flashPayloadOf(
        { ...part, flash: { mode: 'finding' } },
        { kind: 'arithmetic', level: 9, pacing: { perTermMs: 1 }, replays: 0 },
        { flash: dials }
      )
    ).toEqual({
      kind: 'arithmetic',
      presentation: 'flash_anzan',
      finding: false,
      flash: dials,
      pacing: { perTermMs: 700 },
      replays: 0,
    })
    const withDials = {
      ...part,
      slots: [{ ...part.slots[0], flash: dials }],
    } as unknown as SessionPart
    const snapshot = arithmeticKind.snapshotOf!(
      withDials.slots,
      'slot-a',
      { outcome: 'answered' as const, answer: 8, payload: { kind: 'arithmetic' } },
      withDials
    )!
    expect(snapshot.payload).toEqual({
      kind: 'arithmetic',
      presentation: 'flash_anzan',
      finding: false,
      flash: dials,
      pacing: { perTermMs: 700 },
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
      finding: false,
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
