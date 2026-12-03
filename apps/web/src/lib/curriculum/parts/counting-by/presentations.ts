/**
 * Counting by's one presentation (counting by CB9, A39): a trail of hops on
 * the real abacus, recorded and consulted by nothing (`masteryMode` null),
 * self-paced (`autoPause` false, so its tries stay out of the pace); its
 * only setting is a grown-up's nudge of the level (A28.8). Pure, client-safe.
 */

import type { Presentation } from '../kind'
import type { Nudge } from '../ladder'
import { COUNTING_PRESENTATION, type CountingPart } from './content'
import { COUNTING_STEPS } from './levels'

export interface CountingSettings {
  level?: Nudge
}

/**
 * A stored value as the settings, or null when it is not one (the server
 * keeps the defaults). A nudge past the top (a tenth level, set before A39
 * took the ladder to nine) reads as the top
 */
export function parseCountingSettings(value: unknown): CountingSettings | null {
  if (typeof value !== 'object' || value === null) return null
  const level = (value as { level?: unknown }).level
  if (level === undefined) return {}
  if (typeof level !== 'object' || level === null) return null
  const { level: n, at } = level as { level?: unknown; at?: unknown }
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1) return null
  if (typeof at !== 'string' || Number.isNaN(Date.parse(at))) return null
  return { level: { level: Math.min(n, COUNTING_STEPS), at } }
}

export const countingChain: Presentation<CountingPart, CountingSettings> = {
  id: COUNTING_PRESENTATION,
  // C83
  label: 'Counting by',
  emoji: '🪜',
  family: 'abacus',
  // C99 (A39; was C63's "check in when you pass a target")
  sentence:
    'Keep adding the same number on your abacus and type what it shows at the end of each stretch.',
  startingMinutes: 3,
  settings: { defaults: {}, parse: parseCountingSettings },
  masteryMode: null,
  axes: {
    layer: COUNTING_PRESENTATION,
    modality: 'physical',
    abacusAvailable: true,
    input: 'keypad',
  },
  needsPhysicalAbacus: () => true,
  autoPause: false,
  timeMultiplier: 1,
  // C81
  styles: { summary: { label: 'Counting by', emoji: '🪜' } },
}
