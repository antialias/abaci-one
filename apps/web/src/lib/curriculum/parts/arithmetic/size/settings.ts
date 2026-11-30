/**
 * Number size's settings on a plan part (number size N6): a grown-up's
 * Easier or Harder, `{ level: { level, at } }`, on the Abacus, Visualize and
 * Linear parts. Pure, client-safe.
 */

import type { Nudge } from '../../ladder'
import { parsePacedSettings } from '../presentations/paced/settings'
import { SIZE_STEPS } from './levels'

export interface SizeSettings {
  level: Nudge
}

/**
 * A stored value as the size settings, or null when it is not a well-formed
 * nudge. An object with no `level` is null too, so `canonicalize` writes no
 * `settings: {}` on a part that has none (A30 (14) compares canonical plans).
 */
export function parseSizeSettings(value: unknown): SizeSettings | null {
  const parsed = parsePacedSettings(value, SIZE_STEPS)
  return parsed?.level ? { level: parsed.level } : null
}

/** The nudge a part's settings hold (Linear's sit beside its `abacus`), if well formed */
export function sizeNudgeOf(settings: unknown): Nudge | undefined {
  return parseSizeSettings(settings)?.level
}
