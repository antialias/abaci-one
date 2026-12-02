/**
 * `/offers` answers that reproduce the six start-screen pictures
 * (`docs/practice-kinds/design/start-screen/`, practice-kinds A28.11). Read
 * the abacus, Flash, Friends of 5 and 10, Set the abacus and Listening are
 * fixture kinds: no build registers them yet (K7, K8 and later), so they
 * reach the screen only as `/offers` rows, which is all the screen reads.
 *
 * Paces: `secondsPerTerm` 3.15 at the default comfort gives the pictures'
 * `~20 ~41 ~63 ~84` for Abacus 10 · Visualize 5 · Linear 5; Read the abacus
 * at 9 s and Flash at 12 s an item give picture 6's `~90` for the five-part
 * plan.
 */

import type { PracticePlan } from '@/db/schema/player-session-preferences'
import type { KindOffer, OffersResponse } from '@/lib/curriculum/plan/offers'

export const PICTURE_SECONDS_PER_TERM = 3.15

function kind(row: Omit<KindOffer, 'key' | 'inPlan'>): KindOffer {
  return { ...row, key: `${row.kind}:${row.presentation}`, inPlan: false }
}

const ABACUS = kind({
  kind: 'arithmetic',
  presentation: 'abacus',
  name: 'Abacus',
  emoji: '🧮',
  family: 'abacus',
  sentence: 'Problems on the abacus, column by column.',
  standing: { state: 'ready' },
  level: null,
  startingMinutes: 5,
  hasSettings: true,
  secondsPerItem: null,
})
const VISUALIZE = kind({
  kind: 'arithmetic',
  presentation: 'visualization',
  name: 'Visualize',
  emoji: '🧠',
  family: 'head',
  sentence: 'The same problems, picturing the beads in your head.',
  standing: { state: 'ready' },
  level: null,
  startingMinutes: 5,
  hasSettings: true,
  secondsPerItem: null,
})
const LINEAR = kind({
  kind: 'arithmetic',
  presentation: 'linear',
  name: 'Linear',
  emoji: '📝',
  family: 'sentences',
  sentence: 'Number sentences, like 45 + 27 = ?',
  standing: { state: 'ready' },
  level: null,
  startingMinutes: 5,
  hasSettings: true,
  secondsPerItem: null,
})
const READ = kind({
  kind: 'read-abacus',
  presentation: 'read-abacus',
  name: 'Read the abacus',
  emoji: '👀',
  family: 'abacus',
  sentence: 'See a number on the abacus and type it.',
  standing: { state: 'ready' },
  level: { level: 9, of: 9, label: '4 columns, hidden after 1 second' },
  startingMinutes: 2,
  hasSettings: false,
  secondsPerItem: 9,
})
const FLASH = kind({
  kind: 'flash',
  presentation: 'flash',
  name: 'Flash',
  emoji: '⚡',
  family: 'head',
  sentence: 'Numbers flash one at a time. Add them in your head, then type the total.',
  standing: { state: 'ready' },
  level: { level: 3, of: 9, label: '3 numbers, 1 second each' },
  startingMinutes: 2,
  hasSettings: false,
  secondsPerItem: 12,
})
const FRIENDS = kind({
  kind: 'friends',
  presentation: 'friends',
  name: 'Friends of 5 and 10',
  emoji: '🤝',
  family: 'head',
  sentence: 'Quick pairs that make 5 and 10.',
  standing: { state: 'ready' },
  level: null,
  startingMinutes: 2,
  hasSettings: false,
  secondsPerItem: 6,
})
const SET = kind({
  kind: 'set-abacus',
  presentation: 'set-abacus',
  name: 'Set the abacus',
  emoji: '✋',
  family: 'abacus',
  sentence: 'Set a number on a real abacus. Uses the camera.',
  standing: { state: 'ready' },
  level: null,
  startingMinutes: 2,
  hasSettings: false,
  secondsPerItem: 15,
})
const LISTENING = kind({
  kind: 'listening',
  presentation: 'listening',
  name: 'Listening',
  emoji: '👂',
  family: 'head',
  // Never shown: a locked row shows why instead (C37)
  sentence: '',
  standing: {
    state: 'not-yet',
    reason: 'opens when Flash reaches level 3.',
    code: 'not-ready',
  },
  level: null,
  startingMinutes: 2,
  hasSettings: false,
  secondsPerItem: 12,
})

function response(
  plan: PracticePlan,
  offer: OffersResponse['offer'],
  standings: Record<string, KindOffer['standing']> = {}
): OffersResponse {
  const keys = new Set(plan.parts.map((p) => `${p.kind}:${p.presentation}`))
  // In the add list's order (picture 4): the parts to add, then the locked
  const order = [ABACUS, VISUALIZE, LINEAR, READ, FLASH, FRIENDS, SET, LISTENING]
  return {
    plan,
    durationMinutes: 20,
    kinds: order.map((k) => ({
      ...k,
      inPlan: keys.has(k.key),
      standing: standings[k.key] ?? k.standing,
    })),
    offer,
  }
}

/** Pictures 1–4: Abacus 10 🎮 Visualize 5 🎮 Linear 5; Flash is ready. */
export const THREE_PART_OFFERS: OffersResponse = response(
  {
    parts: [
      { kind: 'arithmetic', presentation: 'abacus', share: 10, gameAfter: true },
      { kind: 'arithmetic', presentation: 'visualization', share: 5, gameAfter: true },
      { kind: 'arithmetic', presentation: 'linear', share: 5, gameAfter: true },
    ],
  },
  { type: 'ready', key: 'flash:flash' }
)

const FIVE_PART_PLAN: PracticePlan = {
  parts: [
    { kind: 'arithmetic', presentation: 'abacus', share: 6, gameAfter: false },
    { kind: 'read-abacus', presentation: 'read-abacus', share: 2, gameAfter: true },
    { kind: 'arithmetic', presentation: 'visualization', share: 5, gameAfter: false },
    { kind: 'flash', presentation: 'flash', share: 2, gameAfter: true },
    { kind: 'arithmetic', presentation: 'linear', share: 5, gameAfter: true },
  ],
}

/** Picture 5: five parts, no offer. */
export const FIVE_PART_OFFERS: OffersResponse = response(FIVE_PART_PLAN, null)

/** Picture 6: the same five parts; Read the abacus looks mastered. */
export const FIVE_PART_MASTERED_OFFERS: OffersResponse = response(
  FIVE_PART_PLAN,
  { type: 'mastered', key: 'read-abacus:read-abacus' },
  {
    'read-abacus:read-abacus': {
      state: 'looks-mastered',
      detail: 'At the top level for three sessions in a row.',
    },
  }
)
