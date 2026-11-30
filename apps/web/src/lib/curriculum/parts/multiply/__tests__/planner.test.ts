/**
 * @vitest-environment node
 *
 * Multiply's planner, pure (multiply-divide T6, amendment 11): not yet at
 * 0 and 2 of the three addition skills, ready at 3; the ladder capped at
 * `min(fit(rods), multiplySkillFit(allowed))` with the note of whichever
 * holds it; a capped held top stays ready; the full held top looks
 * mastered; `facts.multiplyLevel` for Divide.
 */

import { describe, expect, it, vi } from 'vitest'
import { explainLinearReadinessFromEvidence } from '../../../linear-readiness'
import type { KidFacts } from '../../kind'
import type { LevelSession } from '../../ladder'
import type { MultiplySession } from '../history'
import { MULTIPLY_NEEDS } from '../../soroban/levels'

vi.mock('server-only', () => ({}))
vi.mock('@/db', () => ({ db: {}, schema: {} }))

const { capNoteOf, multiplyPlanner, rodsCapNote, skillsCapNote } = await import('../planner')

const NEEDS = [...MULTIPLY_NEEDS]

// The planner's optional methods, which Multiply's has
type Planner = typeof multiplyPlanner
const level = (...args: Parameters<NonNullable<Planner['level']>>) =>
  (multiplyPlanner.level as NonNullable<Planner['level']>)(...args) as NonNullable<
    ReturnType<NonNullable<Planner['level']>>
  >
const secondsPerItem = (...args: Parameters<NonNullable<Planner['secondsPerItem']>>) =>
  (multiplyPlanner.secondsPerItem as NonNullable<Planner['secondsPerItem']>)(...args)
type PlanArgs = Parameters<Planner['plan']>
const planAt = (f: KidFacts) =>
  multiplyPlanner.plan(
    {
      level: { level: 1 },
      minutes: 4,
      firstPartNumber: 1,
      part: { kind: 'multiply', presentation: 'multiply' },
    } as unknown as PlanArgs[0],
    ctx() as PlanArgs[1],
    { facts: f } as unknown as PlanArgs[2]
  )
const standing = (...args: Parameters<NonNullable<Planner['standing']>>) =>
  (multiplyPlanner.standing as NonNullable<Planner['standing']>)(...args)
const TEN = 'tenComplements.9=10-1'

const session = (level: number, right: number, i = 0): LevelSession => ({
  sessionId: `s${i}`,
  completedAt: new Date(Date.UTC(2026, 9, 30 - i)).toISOString(),
  level,
  firstTries: Array.from({ length: 10 }, (_, k) => k < right),
})
const ctx = (history: MultiplySession[] = []) => ({ history, name: 'Fern' })
const facts = (over: Partial<KidFacts> = {}): KidFacts => ({
  learnedSkillIds: NEEDS,
  practisingSkillIds: [TEN],
  abacusRods: 5,
  ...over,
})

describe("Multiply's standing (T6)", () => {
  it('the skills not learned yet carry no rods (only too few rods does)', () => {
    expect(standing(ctx(), 'multiply', facts({ learnedSkillIds: [] }))).not.toHaveProperty('rods')
  })

  it('not yet at 0 and 2 of 3 (MU2), ready at 3', () => {
    expect(standing(ctx(), 'multiply', facts({ learnedSkillIds: [] }))).toEqual({
      state: 'not-yet',
      reason: 'opens when adding on the abacus is solid: 0 of 3 skills.',
      code: 'not-ready',
      progress: { done: 0, of: 3 },
    })
    expect(
      standing(ctx(), 'multiply', facts({ learnedSkillIds: NEEDS.slice(0, 2) }))
    ).toMatchObject({
      state: 'not-yet',
      progress: { done: 2, of: 3 },
    })
    expect(standing(ctx(), 'multiply', facts())).toEqual({ state: 'ready' })
  })

  it('opens on learned skills, not on Linear readiness (the readout, 2026-11-30)', () => {
    // Mastered and well practised, but under Linear's recent accuracy: learned, not Linear-ready
    const learnedOf = (ids: readonly string[]) => {
      const explanation = explainLinearReadinessFromEvidence({
        evidenceBySkill: new Map(
          ids.map((id) => [id, { isSolid: false, advancesFrontier: true, opportunities: 800 }])
        ),
        activeSkillIds: new Set(ids),
        vetoedCategories: new Set(),
      })
      expect(explanation.readyBeforeVetoSkillIds.size).toBe(0)
      return [...explanation.learnedSkillIds]
    }
    expect(standing(ctx(), 'multiply', facts({ learnedSkillIds: learnedOf(NEEDS) }))).toEqual({
      state: 'ready',
    })
    expect(
      standing(ctx(), 'multiply', facts({ learnedSkillIds: learnedOf(NEEDS.slice(0, 1)) }))
    ).toMatchObject({ state: 'not-yet', progress: { done: 1, of: 3 } })
  })

  it('a held capped top stays ready, with SH1 on the level; the full held top looks mastered', () => {
    const capped = facts({ abacusRods: 4 })
    const atSix = ctx([session(6, 10, 0), session(6, 10, 1), session(6, 10, 2)])
    expect(standing(atSix, 'multiply', capped)).toEqual({ state: 'ready' })
    expect(level(atSix, 'multiply', undefined, capped)).toMatchObject({
      level: 6,
      of: 8,
      max: 6,
      note: 'Levels past 6 need a wider abacus.',
      rods: { count: 4, saved: false },
    })
    const atEight = ctx([session(8, 10, 0), session(8, 10, 1), session(8, 10, 2)])
    expect(standing(atEight, 'multiply', facts())).toEqual({
      state: 'looks-mastered',
      detail: 'At the top level for three sessions in a row.',
    })
  })
})

describe("Multiply's level (amendment 11)", () => {
  it('starts at 1 of 8 with every label, no note at the full top', () => {
    const info = level(ctx(), 'multiply', undefined, facts())
    expect(info).toEqual({
      level: 1,
      of: 8,
      label: 'One digit times one digit',
      labels: expect.any(Array),
      rods: { count: 5, saved: false },
    })
    expect(info.labels).toHaveLength(8)
  })

  it('carries the rods it was worked out on, and whether they are saved for the kid', () => {
    expect(level(ctx(), 'multiply', undefined, facts({ abacusRodsSaved: true })).rods).toEqual({
      count: 5,
      saved: true,
    })
    // No rods published: the leaf's default, not saved
    expect(level(ctx(), 'multiply', undefined, facts({ abacusRods: undefined })).rods).toEqual({
      count: 4,
      saved: false,
    })
  })

  it('the skills cap at 4 without a ten-complement, with its own note (MU6)', () => {
    const noTen = facts({ practisingSkillIds: [] })
    const climbed = ctx([session(4, 10, 0)])
    expect(level(climbed, 'multiply', undefined, noTen)).toMatchObject({
      level: 4,
      max: 4,
      note: 'Levels past 4 carry into the next rod. They open once Fern is practising a carry on the abacus, like +9 as +10 − 1.',
    })
    expect(capNoteOf(noTen, 'Fern')).toBe(skillsCapNote(4, 'Fern'))
  })

  it('the tighter cap names the note: 4 rods and no ten-complement is the skills (4 < 6)', () => {
    expect(capNoteOf(facts({ abacusRods: 4, practisingSkillIds: [] }), 'Fern')).toBe(
      skillsCapNote(4, 'Fern')
    )
    expect(capNoteOf(facts({ abacusRods: 4 }), 'Fern')).toBe(rodsCapNote(6))
    // No rods published: the default 4
    expect(capNoteOf(facts({ abacusRods: undefined }), 'Fern')).toBe(rodsCapNote(6))
  })

  it("a nudge past the cap is held at it; a nudge is the grown-up's", () => {
    const at = new Date(Date.UTC(2026, 10, 1)).toISOString()
    expect(
      level(ctx(), 'multiply', { level: { level: 8, at } }, facts({ abacusRods: 4 })).level
    ).toBe(6)
    expect(level(ctx(), 'multiply', { level: { level: 3, at } }, facts()).level).toBe(3)
  })
})

describe("Multiply's facts for Divide (KidFacts.multiplyLevel)", () => {
  it('absent with no history; the ladder level with some', () => {
    expect(multiplyPlanner.facts?.(ctx())).toEqual({})
    expect(multiplyPlanner.facts?.(ctx([session(4, 10)]))).toEqual({ multiplyLevel: 5 })
    expect(multiplyPlanner.facts?.(ctx([session(4, 7)]))).toEqual({ multiplyLevel: 4 })
  })
})

describe('an abacus too narrow for level 1 (MU7, amended 2026-11-30)', () => {
  it('rods 1 and 2: not yet with a true sentence, no "Levels past" note, no part; 3 rods build one', async () => {
    for (const abacusRods of [1, 2]) {
      const narrow = facts({ abacusRods })
      expect(standing(ctx(), 'multiply', narrow)).toEqual({
        state: 'not-yet',
        reason: `Multiply needs an abacus with at least 3 rods; Fern's has ${abacusRods}.`,
        code: 'not-ready',
        // The rods hold it back: the start screen draws them with their control
        rods: { count: abacusRods, saved: false },
      })
      expect(standing(ctx(), 'multiply', { ...narrow, abacusRodsSaved: true })).toMatchObject({
        rods: { count: abacusRods, saved: true },
      })
      expect(level(ctx(), 'multiply', undefined, narrow)).not.toHaveProperty('note')
      expect(capNoteOf(narrow, 'Fern')).toBeUndefined()
      expect(await planAt(narrow)).toEqual([])
    }
    const three = facts({ abacusRods: 3 })
    expect(standing(ctx(), 'multiply', three)).toEqual({ state: 'ready' })
    const [part] = await planAt(three)
    expect(part.content).toMatchObject({ level: 1, rods: 3, top: 2 })
    expect(part.content.items.length).toBeGreaterThan(0)
  })
})

describe('the estimate and the published level read the cap', () => {
  it('a 17-rod kid at level 8 moved to 4 rods: the estimate is level 6’s', () => {
    const atEight = ctx([session(8, 7, 0)])
    expect(secondsPerItem(atEight, 'multiply', undefined, facts({ abacusRods: 17 }))).toBe(60)
    expect(secondsPerItem(atEight, 'multiply', undefined, facts({ abacusRods: 4 }))).toBe(40)
  })

  it('held at 4 with 9 of 10 right publishes 4, not a level never played; uncapped publishes 5', () => {
    const held: MultiplySession = { ...session(4, 9, 0), top: 4 }
    expect(multiplyPlanner.facts?.(ctx([held]))).toEqual({ multiplyLevel: 4 })
    expect(multiplyPlanner.facts?.(ctx([{ ...held, top: 6 }]))).toEqual({ multiplyLevel: 5 })
    // A part stored before `top`: uncapped
    expect(multiplyPlanner.facts?.(ctx([session(4, 9, 0)]))).toEqual({ multiplyLevel: 5 })
  })
})
