/**
 * What Flash (K8) and Listening (K10) share of a part's settings and its
 * tries' payload: a grown-up's nudge of the level is the only setting, and
 * the screen's `replays` is kept only when well formed. Pure, client-safe.
 */

import type { Nudge } from '../../../ladder'

export interface PacedSettings {
  level?: Nudge
}

/** A stored value as the settings of a ladder of `steps`, or null when it is not one */
export function parsePacedSettings(value: unknown, steps: number): PacedSettings | null {
  if (typeof value !== 'object' || value === null) return null
  const level = (value as { level?: unknown }).level
  if (level === undefined) return {}
  if (typeof level !== 'object' || level === null) return null
  const { level: n, at } = level as { level?: unknown; at?: unknown }
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > steps) return null
  if (typeof at !== 'string' || Number.isNaN(Date.parse(at))) return null
  return { level: { level: n, at } }
}

/** A stored part's level on a ladder of `steps`: an integer from 1, clamped; 1 when it has none */
export function pacedLevelOf(part: object, steps: number): number {
  const stored = (part as { level?: unknown }).level
  return typeof stored === 'number' && Number.isInteger(stored) && stored >= 1
    ? Math.min(steps, stored)
    : 1
}

/** The screen's count of replays, when it is an integer 0 to 999 */
export function replaysOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < 1000
    ? value
    : undefined
}

/** C15: the looks-mastered offer's detail, as Read the abacus's ladder says it */
export const HELD_TOP_DETAIL = 'At the top level for three sessions in a row.'
