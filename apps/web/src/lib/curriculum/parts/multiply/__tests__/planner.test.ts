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
import type { KidFacts } from '../../kind'
import type { LevelSession } from '../../ladder'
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
const standing = (...args: Parameters<NonNullable<Planner['standing']>>) =>
  (multiplyPlanner.standing as NonNullable<Planner['standing']>)(...args)
const TEN = 'tenComplements.9=10-1'

const session = (level: number, right: number, i = 0): LevelSession => ({
  sessionId: `s${i}`,
  completedAt: new Date(Date.UTC(2026, 9, 30 - i)).toISOString(),
  level,
  firstTries: Array.from({ length: 10 }, (_, k) => k < right),
})
const ctx = (history: LevelSession[] = []) => ({ history, name: 'Fern' })
const facts = (over: Partial<KidFacts> = {}): KidFacts => ({
  solidSkillIds: NEEDS,
  practisingSkillIds: [TEN],
  abacusRods: 5,
  ...over,
})

describe("Multiply's standing (T6)", () => {
  it('not yet at 0 and 2 of 3 (MU2), ready at 3', () => {
    expect(standing(ctx(), 'multiply', facts({ solidSkillIds: [] }))).toEqual({
      state: 'not-yet',
      reason: 'opens when adding on the abacus is solid: 0 of 3 skills.',
      code: 'not-ready',
      progress: { done: 0, of: 3 },
    })
    expect(standing(ctx(), 'multiply', facts({ solidSkillIds: NEEDS.slice(0, 2) }))).toMatchObject({
      state: 'not-yet',
      progress: { done: 2, of: 3 },
    })
    expect(standing(ctx(), 'multiply', facts())).toEqual({ state: 'ready' })
  })

  it('a held capped top stays ready, with SH1 on the level; the full held top looks mastered', () => {
    const capped = facts({ abacusRods: 4 })
    const atSix = ctx([session(6, 10, 0), session(6, 10, 1), session(6, 10, 2)])
    expect(standing(atSix, 'multiply', capped)).toEqual({ state: 'ready' })
    expect(level(atSix, 'multiply', undefined, capped)).toMatchObject({
      level: 6,
      of: 8,
      max: 6,
      note: "Levels past 6 need a wider abacus. Fern's abacus is set to 4 rods — if it has more, change it in Abacus Studio.",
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
    })
    expect(info.labels).toHaveLength(8)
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
    expect(capNoteOf(facts({ abacusRods: 4 }), 'Fern')).toBe(rodsCapNote(6, 'Fern', 4))
    // No rods published: the default 4
    expect(capNoteOf(facts({ abacusRods: undefined }), 'Fern')).toBe(rodsCapNote(6, 'Fern', 4))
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
