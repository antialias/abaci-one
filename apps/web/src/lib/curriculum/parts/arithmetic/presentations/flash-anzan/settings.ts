/**
 * Flash's settings (A47): a grown-up's dials (`settings.dials`, a hand
 * change), the find-the-level switch (`settings.finding`), and the old
 * panel's nudge of the nine-step level (`settings.level`, still read: it is a
 * hand change at the dials that level meant). Each `at` is the server's time
 * of the save that changed it (`stampLevelTimes`). The start screen builds
 * each tap on the settings as parsed, so all three are kept together. Pure,
 * client-safe.
 */

import type { FlashFindingSettings } from './finding'
import { parseFlashDials } from './dials'
import { FLASH_STEPS } from './levels'

export type FlashSettings = FlashFindingSettings

const isTime = (at: unknown): at is string =>
  typeof at === 'string' && !Number.isNaN(Date.parse(at))

/**
 * A stored value as Flash's settings, or null when it is not one (the server
 * keeps the defaults): any of the three keys present but malformed refuses
 * the whole value, as the old nudge's check did
 */
export function parseFlashSettings(value: unknown): FlashSettings | null {
  if (typeof value !== 'object' || value === null) return null
  const { level, dials, finding } = value as Record<string, unknown>
  const out: FlashSettings = {}

  if (level !== undefined) {
    if (typeof level !== 'object' || level === null) return null
    const { level: n, at } = level as { level?: unknown; at?: unknown }
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > FLASH_STEPS) return null
    if (!isTime(at)) return null
    out.level = { level: n, at }
  }

  if (dials !== undefined) {
    const parsed = parseFlashDials(dials)
    const at = (dials as { at?: unknown } | null)?.at
    if (!parsed || !isTime(at)) return null
    out.dials = { ...parsed, at }
  }

  if (finding !== undefined) {
    if (typeof finding !== 'object' || finding === null) return null
    const { on, at } = finding as { on?: unknown; at?: unknown }
    if (typeof on !== 'boolean' || !isTime(at)) return null
    out.finding = { on, at }
  }

  return out
}
