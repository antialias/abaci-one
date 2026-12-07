/**
 * The arithmetic kind's `tryReadingOf` (the per-kid report): what a report
 * reads off one stored try. The pad's record through `tryEntryOf` (A51); a
 * Flash try's setting through Flash's own dials (A47, `payload.flash`) or,
 * on a row from before the dials, the old ladder's level (`payload.level`,
 * else the part's), in plain words. Pure, server-safe: no `.tsx`, no database.
 */

import type { SessionPart } from '@/db/schema/session-plans'
import type { KindTryRecord, TryReading, TrySetting } from '../kind'
import { tryEntryOf } from './entry'
import { arithmeticPresentationOf } from './presentations'
import {
  FLASH_EASIEST,
  type FlashDials,
  flashDialLabel,
  parseFlashDials,
  sameDials,
} from './presentations/flash-anzan/dials'
import { FLASH_STEPS, flashLevel } from './presentations/flash-anzan/levels'
import { FLASH_ANZAN } from './presentations/flash-anzan/presentation'
import { pacedLevelOf } from './presentations/paced/settings'

const seconds = (ms: number) => {
  const s = String(Math.round(ms / 100) / 10)
  return `${s} ${s === '1' ? 'second' : 'seconds'}`
}

function dialsSetting(dials: FlashDials): TrySetting {
  const secs = flashDialLabel('perTermMs', dials.perTermMs)
  return {
    key: `dials:${dials.numbers}:${dials.perTermMs}:${dials.sums}`,
    words: `${dials.numbers} numbers, ${secs} ${secs === '1' ? 'second' : 'seconds'} each, sums like ${flashDialLabel('sums', dials.sums)}`,
    isStart: sameDials(dials, FLASH_EASIEST),
  }
}

function levelSetting(level: number): TrySetting {
  const { terms, perTermMs } = flashLevel(level)
  return {
    key: `level:${level}`,
    words: `${terms} numbers, ${seconds(perTermMs)} each`,
    isStart: level === 1,
  }
}

/** A Flash try's setting: its dials, else its old level */
function flashSettingOf(part: SessionPart, payload: Record<string, unknown>): TrySetting {
  const dials = parseFlashDials(payload.flash)
  if (dials) return dialsSetting(dials)
  const stored = typeof payload.level === 'number' ? { level: payload.level } : part
  return levelSetting(pacedLevelOf(stored, FLASH_STEPS))
}

export function arithmeticTryReadingOf(part: SessionPart, t: KindTryRecord): TryReading {
  const payload = (t.payload ?? {}) as Record<string, unknown>
  const entry = tryEntryOf(payload.entry)
  return {
    entry: entry ? { refused: entry.refused.length } : null,
    setting: arithmeticPresentationOf(part) === FLASH_ANZAN ? flashSettingOf(part, payload) : null,
  }
}
