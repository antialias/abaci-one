/**
 * Divide's one presentation (multiply-divide §2): on the physical abacus,
 * recorded and consulted by nothing (`masteryMode` null), paced by the kid
 * with its own idle pause (`autoPause` false, §10); its only setting is a
 * grown-up's nudge of the level (A28.8). Pure, client-safe.
 */

import type { Presentation } from '../kind'
import type { Nudge } from '../ladder'
import { DIVIDE_PRESENTATION, type DividePart } from './content'
import { DIVIDE_SENTENCE } from './copy'
import { DIVIDE_STEPS } from './levels'

export interface DivideSettings {
  level?: Nudge
}

/** A stored value as the settings, or null when it is not one (the server keeps the defaults) */
export function parseDivideSettings(value: unknown): DivideSettings | null {
  if (typeof value !== 'object' || value === null) return null
  const level = (value as { level?: unknown }).level
  if (level === undefined) return {}
  if (typeof level !== 'object' || level === null) return null
  const { level: n, at } = level as { level?: unknown; at?: unknown }
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > DIVIDE_STEPS) return null
  if (typeof at !== 'string' || Number.isNaN(Date.parse(at))) return null
  return { level: { level: n, at } }
}

export const divideAbacus: Presentation<DividePart, DivideSettings> = {
  id: DIVIDE_PRESENTATION,
  label: 'Divide',
  emoji: '➗',
  family: 'abacus',
  sentence: DIVIDE_SENTENCE,
  startingMinutes: 4,
  settings: { defaults: {}, parse: parseDivideSettings },
  masteryMode: null,
  axes: {
    layer: 'abacus',
    modality: 'symbolic',
    abacusAvailable: true,
    input: 'keypad',
  },
  needsPhysicalAbacus: () => true,
  autoPause: false,
  timeMultiplier: 1,
  // §11: the grown-up's one line per part on the summary
  styles: { summary: { label: 'Divide on the abacus', emoji: '➗' } },
}
