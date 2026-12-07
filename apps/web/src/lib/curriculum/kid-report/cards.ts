/**
 * The moves' plain names and teaching cards: one card per abacus move (the
 * skill ids of `SKILL_CATEGORIES`), in six families. The words are the
 * owner's approved draft (A56), ported as written: a card's name, a sum to
 * try, the abacus value after each step with a caption per step, what is
 * happening (for the grown-up) and the short thing to say to the kid.
 *
 * A card's sum needs exactly its move, by the app's own skill analysis, and
 * its values are the app's own instruction steps for that sum; the travelling
 * carry and borrow also need one easier move by that analysis
 * (`__tests__/cards.test.ts` checks both).
 *
 * Pure data and the few helpers that write it; no picture (a page draws the
 * values with the app's static abacus).
 */

export interface MoveCard {
  skillId: string
  /** The plain name a grown-up reads */
  name: string
  /** Its family's title */
  family: string
  /** The sum to try, as numbers */
  start: number
  term: number
  /** The sum to try, written: "4 + 6", "10 − 3" */
  sum: string
  /** The abacus value at the start and after each step */
  values: readonly number[]
  /** One caption per value */
  captions: readonly string[]
  /** What is happening, for the grown-up */
  what: string
  /** The short thing to say to the kid */
  say: string
}

export interface MoveFamily {
  title: string
  intro: string
  skillIds: readonly string[]
}

/** "bead", "beads" */
const beads = (k: number) => (k === 1 ? 'bead' : 'beads')

/** The sum to try, written, with a true minus sign */
export function sumWords(start: number, term: number): string {
  return `${start} ${term > 0 ? '+' : '−'} ${Math.abs(term)}`
}

/** Each card's sum to try and the app's own step values for it (start first) */
const SUMS: Readonly<
  Record<string, readonly [start: number, term: number, values: readonly number[]]>
> = {
  'basic.directAddition': [2, 2, [2, 4]],
  'basic.heavenBead': [2, 5, [2, 7]],
  'basic.simpleCombinations': [1, 7, [1, 6, 8]],
  'basic.directSubtraction': [4, -2, [4, 2]],
  'basic.heavenBeadSubtraction': [7, -5, [7, 2]],
  'basic.simpleCombinationsSub': [8, -7, [8, 3, 1]],
  'fiveComplements.4=5-1': [1, 4, [1, 6, 5]],
  'fiveComplements.3=5-2': [2, 3, [2, 7, 5]],
  'fiveComplements.2=5-3': [3, 2, [3, 8, 5]],
  'fiveComplements.1=5-4': [4, 1, [4, 9, 5]],
  'fiveComplementsSub.-4=-5+1': [5, -4, [5, 0, 1]],
  'fiveComplementsSub.-3=-5+2': [5, -3, [5, 0, 2]],
  'fiveComplementsSub.-2=-5+3': [5, -2, [5, 0, 3]],
  'fiveComplementsSub.-1=-5+4': [5, -1, [5, 0, 4]],
  'tenComplements.9=10-1': [1, 9, [1, 11, 10]],
  'tenComplements.8=10-2': [2, 8, [2, 12, 10]],
  'tenComplements.7=10-3': [3, 7, [3, 13, 10]],
  'tenComplements.6=10-4': [4, 6, [4, 14, 10]],
  'tenComplements.5=10-5': [5, 5, [5, 15, 10]],
  'tenComplements.4=10-6': [6, 4, [6, 16, 10]],
  'tenComplements.3=10-7': [7, 3, [7, 17, 10]],
  'tenComplements.2=10-8': [8, 2, [8, 18, 10]],
  'tenComplements.1=10-9': [9, 1, [9, 19, 10]],
  'tenComplementsSub.-9=+1-10': [10, -9, [10, 0, 1]],
  'tenComplementsSub.-8=+2-10': [10, -8, [10, 0, 2]],
  'tenComplementsSub.-7=+3-10': [10, -7, [10, 0, 3]],
  'tenComplementsSub.-6=+4-10': [10, -6, [10, 0, 4]],
  'tenComplementsSub.-5=+5-10': [10, -5, [10, 0, 5]],
  'tenComplementsSub.-4=+6-10': [10, -4, [10, 0, 6]],
  'tenComplementsSub.-3=+7-10': [10, -3, [10, 0, 7]],
  'tenComplementsSub.-2=+8-10': [10, -2, [10, 0, 8]],
  'tenComplementsSub.-1=+9-10': [10, -1, [10, 0, 9]],
  'advanced.cascadingCarry': [99, 1, [99, 199, 109, 100]],
  'advanced.cascadingBorrow': [100, -1, [100, 0, 90, 99]],
}

type Words = Pick<MoveCard, 'name' | 'captions' | 'what' | 'say'>

/** The words of a card, from its move and its sum */
function wordsOf(skillId: string, a: number, t: number): Words {
  const b = a + t
  const n = Math.abs(t)
  const category = skillId.split('.', 1)[0]
  if (category === 'tenComplements') {
    const m = 10 - n
    return {
      name: `Adding ${n} when there's no room`,
      captions: [String(a), 'one ten on', `${m} off: ${b}`],
      what: `There is no room for ${n} more on this rod. So one ten goes on the next rod and ${m} ${m === 1 ? 'comes' : 'come'} off this one, because ${n} is ten take away ${m}.`,
      say: `No room for ${n}? Ten on, ${m} off.`,
    }
  }
  if (category === 'tenComplementsSub') {
    const m = 10 - n
    return {
      name: `Taking away ${n} when there ${n === 1 ? 'isn’t 1' : `aren’t ${n}`} to take`,
      captions: [String(a), 'one ten off', `${m} on: ${b}`],
      what: `This rod does not have ${n} to give. So one ten comes off the next rod and ${m} ${m === 1 ? 'goes' : 'go'} on this one, because taking ${n} is taking ten and giving ${m} back.`,
      say: `Can't take ${n}? Ten off, ${m} on.`,
    }
  }
  if (category === 'fiveComplements') {
    const m = 5 - n
    return {
      name: `Adding ${n} with the five bead`,
      captions: [String(a), 'five bead on', `${m} off: ${b}`],
      what: `There ${n === 1 ? 'is' : 'are'} not ${n} small ${beads(n)} left to push. So the five bead comes down and ${m} small ${beads(m)} ${m === 1 ? 'comes' : 'come'} off, because ${n} is five take away ${m}.`,
      say: `No room for ${n}? Five on, ${m} off.`,
    }
  }
  if (category === 'fiveComplementsSub') {
    const m = 5 - n
    return {
      name: `Taking away ${n} with the five bead`,
      captions: [String(a), 'five bead off', `${m} on: ${b}`],
      what: `There ${n === 1 ? 'is' : 'are'} not ${n} small ${beads(n)} up to take. So the five bead goes back and ${m} small ${beads(m)} ${m === 1 ? 'goes' : 'go'} on, because taking ${n} is taking five and giving ${m} back.`,
      say: `Can't take ${n}? Five off, ${m} on.`,
    }
  }
  switch (skillId) {
    case 'basic.directAddition':
      return {
        name: 'Adding with the small beads',
        captions: [String(a), `${n} on: ${b}`],
        what: 'The plainest move: there is room, so the small beads just go on.',
        say: `Push ${n} more.`,
      }
    case 'basic.heavenBead':
      return {
        name: 'Adding 5 with the five bead',
        captions: [String(a), `five bead on: ${b}`],
        what: 'There is room, so the five bead just comes down.',
        say: 'Five on.',
      }
    case 'basic.simpleCombinations':
      return {
        name: 'Adding 6, 7, 8 or 9 in one go',
        captions: [String(a), 'five bead on', `${n - 5} on: ${b}`],
        what: `There is room for all of it: the five bead and ${n - 5} small ${beads(n - 5)} go on together.`,
        say: `${n} is five and ${n - 5}. Both on.`,
      }
    case 'basic.directSubtraction':
      return {
        name: 'Taking away with the small beads',
        captions: [String(a), `${n} off: ${b}`],
        what: 'The plainest take-away: the beads are there, so they just come off.',
        say: `Take ${n} off.`,
      }
    case 'basic.heavenBeadSubtraction':
      return {
        name: 'Taking away 5 with the five bead',
        captions: [String(a), `five bead off: ${b}`],
        what: 'The five bead is down, so it just goes back.',
        say: 'Five off.',
      }
    case 'basic.simpleCombinationsSub':
      return {
        name: 'Taking away 6, 7, 8 or 9 in one go',
        captions: [String(a), 'five bead off', `${n - 5} off: ${b}`],
        what: `It is all there to take: the five bead and ${n - 5} small ${beads(n - 5)} come off together.`,
        say: `${n} is five and ${n - 5}. Both off.`,
      }
    case 'advanced.cascadingCarry':
      return {
        name: 'A carry that runs along the rods',
        captions: [String(a), 'one hundred on', 'the tens rod clears', `the ones rod clears: ${b}`],
        what: 'No room on the ones rod and none on the tens rod, so the carry travels: one hundred on, then both full rods clear.',
        say: 'Full, and full again? Go to the next rod, then clear behind you.',
      }
    case 'advanced.cascadingBorrow':
      return {
        name: 'A borrow that runs along the rods',
        captions: [String(a), 'one hundred off', 'the tens rod fills', `the ones rod fills: ${b}`],
        what: 'Nothing to take on the ones rod and nothing on the tens rod, so the borrow travels: one hundred off, then both empty rods fill.',
        say: 'Empty, and empty again? Take from the next rod, then fill behind you.',
      }
  }
  throw new Error(`No card words for ${skillId}`)
}

/** The six families, in teaching order, with their titles and intros */
export const MOVE_FAMILIES: readonly MoveFamily[] = [
  {
    title: 'The plain moves',
    intro: 'Beads go on or come off with nothing in the way.',
    skillIds: [
      'basic.directAddition',
      'basic.heavenBead',
      'basic.simpleCombinations',
      'basic.directSubtraction',
      'basic.heavenBeadSubtraction',
      'basic.simpleCombinationsSub',
    ],
  },
  {
    title: 'Adding with the five bead',
    intro: 'Not enough small beads left, so the five bead helps.',
    skillIds: ['4=5-1', '3=5-2', '2=5-3', '1=5-4'].map((k) => `fiveComplements.${k}`),
  },
  {
    title: 'Taking away with the five bead',
    intro: 'Not enough small beads up, so the five bead helps.',
    skillIds: ['-4=-5+1', '-3=-5+2', '-2=-5+3', '-1=-5+4'].map((k) => `fiveComplementsSub.${k}`),
  },
  {
    title: 'Adding when the rod is full: ten on, some off',
    intro: 'The rod has no room, so a ten goes on next door.',
    skillIds: [
      '9=10-1',
      '8=10-2',
      '7=10-3',
      '6=10-4',
      '5=10-5',
      '4=10-6',
      '3=10-7',
      '2=10-8',
      '1=10-9',
    ].map((k) => `tenComplements.${k}`),
  },
  {
    title: 'Taking away when the rod is short: ten off, some on',
    intro: 'The rod does not have enough, so a ten comes off next door.',
    skillIds: [
      '-9=+1-10',
      '-8=+2-10',
      '-7=+3-10',
      '-6=+4-10',
      '-5=+5-10',
      '-4=+6-10',
      '-3=+7-10',
      '-2=+8-10',
      '-1=+9-10',
    ].map((k) => `tenComplementsSub.${k}`),
  },
  {
    title: 'Carries and borrows that travel',
    intro: 'More than one rod is full, or empty, at once.',
    skillIds: ['advanced.cascadingCarry', 'advanced.cascadingBorrow'],
  },
]

/** Every card, by skill id, in family order */
export const MOVE_CARDS: Readonly<Record<string, MoveCard>> = Object.fromEntries(
  MOVE_FAMILIES.flatMap((f) =>
    f.skillIds.map((skillId) => {
      const sum = SUMS[skillId]
      if (!sum) throw new Error(`No sum for ${skillId}`)
      const [start, term, values] = sum
      const words = wordsOf(skillId, start, term)
      const card: MoveCard = {
        skillId,
        name: words.name,
        family: f.title,
        start,
        term,
        sum: sumWords(start, term),
        values,
        captions: words.captions,
        what: words.what,
        say: words.say,
      }
      return [skillId, card] as const
    })
  )
)

const CARDS_BY_ID: ReadonlyMap<string, MoveCard> = new Map(Object.entries(MOVE_CARDS))

/** A move's card, or null for a skill with none */
export function moveCard(skillId: string): MoveCard | null {
  return CARDS_BY_ID.get(skillId) ?? null
}

/** The family a move's card is in, or null */
export function moveFamily(skillId: string): MoveFamily | null {
  return MOVE_FAMILIES.find((f) => f.skillIds.includes(skillId)) ?? null
}
