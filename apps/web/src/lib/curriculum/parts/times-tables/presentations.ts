/**
 * Times tables' one presentation (multiply-divide §2): quick kuku lines on a
 * keypad, recorded and consulted by nothing (`masteryMode` null), timed by
 * its own clock at levels 6 and 7 (`autoPause` false, so `isSelfPacedTry`
 * keeps its tries out of every pace reader); its only setting is a
 * grown-up's nudge of the level (A28.8). Pure, client-safe.
 */

import type { Presentation } from '../kind'
import type { Nudge } from '../ladder'
import { TIMES_TABLES_PRESENTATION, type TimesTablesPart } from './content'
import { TIMES_TABLES_STEPS } from './levels'

export interface TimesTablesSettings {
  level?: Nudge
}

/** A stored value as the settings, or null when it is not one (the server keeps the defaults) */
export function parseTimesTablesSettings(value: unknown): TimesTablesSettings | null {
  if (typeof value !== 'object' || value === null) return null
  const level = (value as { level?: unknown }).level
  if (level === undefined) return {}
  if (typeof level !== 'object' || level === null) return null
  const { level: n, at } = level as { level?: unknown; at?: unknown }
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > TIMES_TABLES_STEPS) return null
  if (typeof at !== 'string' || Number.isNaN(Date.parse(at))) return null
  return { level: { level: n, at } }
}

/** TT1 */
export const TIMES_TABLES_SENTENCE = 'Quick times-table facts, from the 2s to the 9s.'

export const timesTablesQuickfire: Presentation<TimesTablesPart, TimesTablesSettings> = {
  id: TIMES_TABLES_PRESENTATION,
  label: 'Times tables',
  emoji: '🔢',
  family: 'abacus',
  sentence: TIMES_TABLES_SENTENCE,
  startingMinutes: 2,
  settings: { defaults: {}, parse: parseTimesTablesSettings },
  masteryMode: null,
  axes: {
    layer: TIMES_TABLES_PRESENTATION,
    modality: 'symbolic',
    abacusAvailable: false,
    input: 'keypad',
  },
  needsPhysicalAbacus: () => false,
  autoPause: false,
  timeMultiplier: 1,
}
