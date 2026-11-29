/**
 * Friends of 5 and 10's one presentation (A34.1): quick facts, recorded and
 * consulted by nothing (`masteryMode` null), timed by its own clock
 * (`autoPause` false); its only setting is a grown-up's nudge of the level
 * (A28.8). Pure, client-safe.
 */

import type { Presentation } from '../kind'
import type { Nudge } from '../ladder'
import { FRIENDS_PRESENTATION, type FriendsPart } from './content'
import { FRIENDS_STEPS } from './levels'

export interface FriendsSettings {
  level?: Nudge
}

/** A stored value as the settings, or null when it is not one (the server keeps the defaults) */
export function parseFriendsSettings(value: unknown): FriendsSettings | null {
  if (typeof value !== 'object' || value === null) return null
  const level = (value as { level?: unknown }).level
  if (level === undefined) return {}
  if (typeof level !== 'object' || level === null) return null
  const { level: n, at } = level as { level?: unknown; at?: unknown }
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > FRIENDS_STEPS) return null
  if (typeof at !== 'string' || Number.isNaN(Date.parse(at))) return null
  return { level: { level: n, at } }
}

export const friendsQuickfire: Presentation<FriendsPart, FriendsSettings> = {
  id: FRIENDS_PRESENTATION,
  label: 'Friends of 5 and 10',
  emoji: '🤝',
  family: 'abacus',
  // C53
  sentence: 'Quick facts: what goes with a number to make 5 or 10.',
  startingMinutes: 2,
  settings: { defaults: {}, parse: parseFriendsSettings },
  masteryMode: null,
  axes: {
    layer: FRIENDS_PRESENTATION,
    modality: 'symbolic',
    abacusAvailable: false,
    input: 'keypad',
  },
  needsPhysicalAbacus: () => false,
  autoPause: false,
  timeMultiplier: 1,
}
