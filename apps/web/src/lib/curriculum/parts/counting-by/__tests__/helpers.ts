/**
 * Test helpers for Counting by: a seeded random source (so a draw is the
 * same every run) and every skill id the step analysis names.
 */

/** mulberry32: a small seeded generator in [0, 1) */
export function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Every skill the step analysis names, so no chain is refused for its skills */
export const ALL_SKILLS: readonly string[] = [
  'basic.directAddition',
  'basic.heavenBead',
  'basic.simpleCombinations',
  'basic.directSubtraction',
  'basic.heavenBeadSubtraction',
  'basic.simpleCombinationsSub',
  ...[4, 3, 2, 1].map((d) => `fiveComplements.${d}=5-${5 - d}`),
  ...[4, 3, 2, 1].map((d) => `fiveComplementsSub.-${d}=-5+${5 - d}`),
  ...[9, 8, 7, 6, 5, 4, 3, 2, 1].map((d) => `tenComplements.${d}=10-${10 - d}`),
  ...[9, 8, 7, 6, 5, 4, 3, 2, 1].map((d) => `tenComplementsSub.-${d}=+${10 - d}-10`),
  'advanced.cascadingCarry',
  'advanced.cascadingBorrow',
]
