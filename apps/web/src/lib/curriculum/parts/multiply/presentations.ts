/**
 * Multiply's one presentation (multiply-divide §2): worked on the real
 * abacus, the product typed; recorded and consulted by nothing
 * (`masteryMode` null), with its own idle pause (`autoPause` false, so its
 * tries stay out of every pace reader, §10); its only setting is a
 * grown-up's nudge of the level (A28.8). Pure, client-safe.
 */

import type { Presentation } from '../kind'
import type { Nudge } from '../ladder'
import { MULTIPLY_PRESENTATION, type MultiplyPart } from './content'
import { MULTIPLY_STEPS } from './levels'

export interface MultiplySettings {
  level?: Nudge
}

/** A stored value as the settings, or null when it is not one (the server keeps the defaults) */
export function parseMultiplySettings(value: unknown): MultiplySettings | null {
  if (typeof value !== 'object' || value === null) return null
  const level = (value as { level?: unknown }).level
  if (level === undefined) return {}
  if (typeof level !== 'object' || level === null) return null
  const { level: n, at } = level as { level?: unknown; at?: unknown }
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > MULTIPLY_STEPS) return null
  if (typeof at !== 'string' || Number.isNaN(Date.parse(at))) return null
  return { level: { level: n, at } }
}

export const multiplyAbacus: Presentation<MultiplyPart, MultiplySettings> = {
  id: MULTIPLY_PRESENTATION,
  label: 'Multiply',
  emoji: '✖️',
  family: 'abacus',
  // MU1
  sentence: 'Multiply on the abacus, the way soroban schools teach it.',
  startingMinutes: 4,
  settings: { defaults: {}, parse: parseMultiplySettings },
  masteryMode: null,
  axes: {
    layer: MULTIPLY_PRESENTATION,
    modality: 'symbolic',
    abacusAvailable: true,
    input: 'keypad',
  },
  needsPhysicalAbacus: () => true,
  autoPause: false,
  timeMultiplier: 1,
  // §11: the grown-up's one line per part
  styles: { summary: { label: 'Multiply on the abacus', emoji: '✖️' } },
}
