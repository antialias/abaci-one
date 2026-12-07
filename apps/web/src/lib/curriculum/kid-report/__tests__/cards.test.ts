/**
 * The move cards (A56): every card is true by the app's own analysis, the
 * families hold every card once, every skill that can reach the report has a
 * card, and the words hold no one's name.
 */

import { describe, expect, it } from 'vitest'
import { SKILL_CATEGORIES } from '@/constants/skillCategories'
import { analyzeStepSkills } from '@/utils/problemGenerator'
import { generateUnifiedInstructionSequence } from '@/utils/unifiedStepGenerator'
import { MOVE_CARDS, MOVE_FAMILIES, type MoveCard, moveCard, sumWords } from '../cards'
import { focusWords, LINE_ADVICE, moveName } from '../words'

const TRAVELLING = 'Carries and borrows that travel'

const familyIndex = (skillId: string) =>
  MOVE_FAMILIES.findIndex((f) => f.skillIds.includes(skillId))

/**
 * What is wrong with a card, by the app's own analysis: its sum must need its
 * move and nothing else (a travelling card: only easier moves besides), and
 * its values must be the app's own instruction steps for that sum
 */
function cardProblems(card: MoveCard): string[] {
  const problems: string[] = []
  const end = card.start + card.term
  const skills = analyzeStepSkills(card.start, card.term, end)
  if (!skills.includes(card.skillId)) problems.push(`${card.sum} does not need ${card.skillId}`)
  const others = skills.filter((s) => s !== card.skillId)
  if (card.family !== TRAVELLING) {
    if (others.length > 0) problems.push(`${card.sum} also needs ${others.join(', ')}`)
  } else {
    const own = familyIndex(card.skillId)
    const harder = others.filter((s) => {
      const i = familyIndex(s)
      return i < 0 || i >= own
    })
    if (harder.length > 0) problems.push(`${card.sum} also needs ${harder.join(', ')}`)
  }
  const steps = generateUnifiedInstructionSequence(card.start, end).steps.map(
    (s) => s.expectedValue
  )
  const expected = [card.start, ...steps]
  if (JSON.stringify(card.values) !== JSON.stringify(expected)) {
    problems.push(
      `${card.sum} steps ${JSON.stringify(expected)}, card ${JSON.stringify(card.values)}`
    )
  }
  if (card.captions.length !== card.values.length) problems.push(`${card.sum}: a caption per step`)
  if (card.values[card.values.length - 1] !== end) problems.push(`${card.sum}: ends at ${end}`)
  if (card.sum !== sumWords(card.start, card.term)) problems.push(`${card.sum}: sum written wrong`)
  return problems
}

describe('every card is true', () => {
  for (const card of Object.values(MOVE_CARDS)) {
    it(`${card.skillId}: ${card.sum}`, () => {
      expect(cardProblems(card)).toEqual([])
    })
  }

  it('a wrong card fails: a sum that needs a second move, wrong steps, the wrong move', () => {
    const right = MOVE_CARDS['tenComplements.6=10-4']
    // 96 + 6 also needs the travelling carry
    const wrong: MoveCard = { ...right, start: 96, sum: '96 + 6', values: [96, 196, 106, 102] }
    expect(cardProblems(wrong).join('; ')).toMatch(/also needs/)
    const wrongSteps: MoveCard = { ...right, values: [4, 10, 14] }
    expect(cardProblems(wrongSteps).join('; ')).toMatch(/steps/)
    const wrongMove: MoveCard = { ...right, skillId: 'tenComplements.7=10-3' }
    expect(cardProblems(wrongMove).join('; ')).toMatch(/does not need/)
  })
})

describe('the families', () => {
  it('hold 34 cards, each once, and every family id is a card', () => {
    const ids = MOVE_FAMILIES.flatMap((f) => f.skillIds)
    expect(ids).toHaveLength(34)
    expect(new Set(ids).size).toBe(34)
    expect(Object.keys(MOVE_CARDS)).toEqual(ids)
    for (const f of MOVE_FAMILIES) {
      for (const id of f.skillIds) expect(moveCard(id)?.family).toBe(f.title)
    }
  })
})

describe('every skill that can reach the report has a card', () => {
  // The report's moves are the skills stored with Abacus and Visualize sums:
  // the generator's `skillsRequired`, from `analyzeStepSkills`, over the ids
  // of SKILL_CATEGORIES. Both are listed here.
  const reachable = new Set<string>()
  for (const [category, def] of Object.entries(SKILL_CATEGORIES)) {
    for (const key of Object.keys(def.skills)) reachable.add(`${category}.${key}`)
  }
  for (let a = 0; a <= 1000; a += a < 200 ? 1 : 7) {
    for (let m = 1; m <= 99; m += m < 20 ? 1 : 9) {
      for (const t of [m, -m]) {
        if (a + t < 0) continue
        for (const s of analyzeStepSkills(a, t, a + t)) reachable.add(s)
      }
    }
  }

  it('34 skills, each with a card', () => {
    expect([...reachable].filter((s) => !moveCard(s))).toEqual([])
    expect(reachable.size).toBe(34)
  })
})

describe('moveName and the Next session words', () => {
  it('a move is named by its card', () => {
    expect(moveName('tenComplements.6=10-4')).toBe("Adding 6 when there's no room")
    expect(moveName('tenComplementsSub.-1=+9-10')).toBe('Taking away 1 when there isn’t 1 to take')
    expect(moveName('advanced.cascadingCarry')).toBe('A carry that runs along the rods')
  })

  it('a skill with neither a card nor a tutorial is never named by its id', () => {
    expect(moveName('madeUp.notAMove')).toBe('a move with no name yet')
  })

  it('a move in focus is taught from its card', () => {
    const move = {
      skillId: 'fiveComplementsSub.-2=-5+3',
      with: { right: 3, of: 8 },
      without: { right: 40, of: 50 },
    }
    expect(focusWords({ kind: 'move', move } as Parameters<typeof focusWords>[0])).toBe(
      'Teach it: Taking away 2 with the five bead. 5 − 2: "Can\'t take 2? Five off, 3 on." Sums that need it came out right 3 of 8 times; this kid\'s other sums 40 of 50.'
    )
  })

  it('each lowest line gives its advice', () => {
    expect(focusWords({ kind: 'line', line: 'getsItRight', mark: 'getting-there' })).toBe(
      `The lowest line is Gets it right (getting there). ${LINE_ADVICE.getsItRight.say}`
    )
    expect(focusWords({ kind: 'line', line: 'holdsNumbers', mark: 'not-yet' })).toBe(
      'The lowest line is Holds numbers in the head (not yet). Play one round of Flash together and ask what they pictured.'
    )
  })
})

describe('no one is named', () => {
  it('every capitalised word in the cards and the advice is an ordinary word', () => {
    const ordinary = new Set(
      "A Adding Ask Asking Beads Both Can't Carries Don't Empty Five Flash Full Go It Leave Look More No Not Nothing Play Push Shown Sit So Speed Take Taking Ten The There This".split(
        ' '
      )
    )
    const texts = [
      ...Object.values(MOVE_CARDS).flatMap((c) => [c.name, c.what, c.say, ...c.captions]),
      ...MOVE_FAMILIES.flatMap((f) => [f.title, f.intro]),
      ...Object.values(LINE_ADVICE).flatMap((a) => [a.say, a.why]),
    ]
    const capitalised = texts.flatMap((t) => t.match(/\b[A-Z][a-z']*/g) ?? [])
    expect(capitalised.filter((w) => !ordinary.has(w))).toEqual([])
  })
})
