/**
 * Read the abacus's one presentation (practice-kinds §5.2, A28.10's K7):
 * its own mastery mode, recorded and consulted by nothing; its only setting
 * is a grown-up's nudge of the level (A28.8). Pure, client-safe.
 */

import type { Presentation } from '../kind'
import type { Nudge } from '../ladder'
import type { ReadAbacusPart } from './content'
import { READ_ABACUS_STEPS } from './levels'

export interface ReadAbacusSettings {
  level?: Nudge
}

/** A stored value as the settings, or null when it is not one (the server keeps the defaults) */
export function parseReadAbacusSettings(value: unknown): ReadAbacusSettings | null {
  if (typeof value !== 'object' || value === null) return null
  const level = (value as { level?: unknown }).level
  if (level === undefined) return {}
  if (typeof level !== 'object' || level === null) return null
  const { level: n, at } = level as { level?: unknown; at?: unknown }
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > READ_ABACUS_STEPS) return null
  if (typeof at !== 'string' || Number.isNaN(Date.parse(at))) return null
  return { level: { level: n, at } }
}

export const readAbacusStatic: Presentation<ReadAbacusPart, ReadAbacusSettings> = {
  id: 'static',
  label: 'Read the abacus',
  emoji: '👀',
  family: 'abacus',
  sentence: 'See a number on the abacus and type it.',
  startingMinutes: 2,
  settings: { defaults: {}, parse: parseReadAbacusSettings },
  masteryMode: 'read_abacus',
  axes: { layer: 'read_abacus', modality: 'visual', abacusAvailable: false, input: 'keypad' },
  needsPhysicalAbacus: () => false,
  autoPause: true,
  timeMultiplier: 1,
}
