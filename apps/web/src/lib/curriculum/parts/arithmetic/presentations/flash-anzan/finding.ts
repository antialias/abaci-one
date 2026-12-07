/**
 * How the next Flash session starts (A47 §4): whether finding the level is
 * on and why, the run its part starts with, and when the level was found.
 * Worked out from the kid's Flash sessions and a grown-up's settings each
 * time a session is built or the start screen asks; never stored.
 *
 * Each reason has the time it arose; the newest wins (ties: the approved
 * table's order, then `new-dials`). A grown-up's off (`settings.finding =
 * { on: false, at }`) silences every reason that arose at or before it,
 * until a new one arises. A hand change and a grown-up's on stand until a
 * Flash session happens after them (a session left unfinished happened at
 * its last Flash try, A49). Pure, client-safe.
 */

import {
  clampDials,
  dialsOfLegacyLevel,
  everydayRunOf,
  FLASH_DIAL_ORDER,
  FLASH_EASIEST,
  FLASH_FINDING,
  type FlashBounds,
  type FlashDials,
  type FlashReason,
  type FlashRun,
  findingRunOf,
  parseFlashDials,
  stepDial,
} from './dials'

/** One session that ran Flash, as the next start reads it (newest first) */
export interface FlashHistorySession {
  /**
   * When it happened (ISO): a completed session's `completedAt`; one left
   * unfinished, its newest counted Flash first try (A49)
   */
  at: string
  /** Whether it completed (false: abandoned or still open, A49) */
  finished: boolean
  /** The part's run as it stood at the end; null for a session from before A47 */
  run: FlashRun | null
  /** A session from before A47: the old level it ran (its tries' `payload.level`) */
  level: number | null
  /** Whether its counted first tries held `FLASH_FINDING.giveUps` give-ups or more */
  gaveUp: boolean
}

/** A grown-up's Flash settings, parsed (`settings.dials`, `settings.finding`, the old `settings.level`) */
export interface FlashFindingSettings {
  /** The old panel's nudge: a hand change at the dials that level meant */
  level?: { level: number; at: string }
  dials?: { numbers: number; perTermMs: number; sums: number; at: string }
  finding?: { on: boolean; at: string }
}

/** The next session's start */
export interface FlashStart {
  /** The run the part starts with; its dials are the level the start screen shows */
  run: FlashRun
  /** Why finding is on; null when it is off */
  reason: FlashReason | null
  /** When the level was found (the newest run's), null when it never has been */
  foundAt: string | null
  /**
   * Off because a grown-up turned it off and nothing found the level since
   * (the "Off." line); false with a `foundAt` means the "Found on" line
   */
  offByHand: boolean
  /** For `gap`: whole weeks since the last Flash (the box's <N>) */
  gapWeeks?: number
}

/** Ties between reasons that arose at the same moment: the approved table's order */
const TIE_ORDER: readonly FlashReason[] = [
  'first',
  'hand',
  'gap',
  'gave-up',
  'unfinished',
  'switch',
  'new-dials',
]

const DAY_MS = 24 * 60 * 60 * 1000

interface Arisen {
  reason: FlashReason
  /** When it arose, ms; `first` arose never (−∞) */
  at: number
}

/** The newest hand change: `settings.dials`, or the old nudge at the dials its level meant */
function handOf(settings: FlashFindingSettings | null): { dials: FlashDials; at: number } | null {
  const hands: { dials: FlashDials; at: number }[] = []
  const dials = parseFlashDials(settings?.dials)
  const dialsAt = Date.parse(settings?.dials?.at ?? '')
  if (dials && !Number.isNaN(dialsAt)) hands.push({ dials, at: dialsAt })
  const nudge = settings?.level
  const nudgeAt = Date.parse(nudge?.at ?? '')
  if (nudge && Number.isInteger(nudge.level) && !Number.isNaN(nudgeAt)) {
    hands.push({ dials: dialsOfLegacyLevel(nudge.level), at: nudgeAt })
  }
  return hands.reduce<{ dials: FlashDials; at: number } | null>(
    (newest, h) => (!newest || h.at > newest.at ? h : newest),
    null
  )
}

/** The dials a session ended at: its run's, else its old level's */
function dialsOfSession(session: FlashHistorySession): FlashDials {
  if (session.run) return session.run.dials
  return session.level !== null ? dialsOfLegacyLevel(session.level) : FLASH_EASIEST
}

/** One step easier on each dial that has room, numbers first */
function easierOnEach(dials: FlashDials, bounds: FlashBounds): FlashDials {
  let easier = clampDials(dials, bounds)
  for (const id of FLASH_DIAL_ORDER) easier = stepDial(easier, id, -1, bounds) ?? easier
  return easier
}

/**
 * The next session's start, from the kid's Flash sessions (newest first),
 * a grown-up's settings, the bounds this kid's ready skills set, and now
 */
export function findingOf(
  history: readonly FlashHistorySession[],
  settings: FlashFindingSettings | null,
  bounds: FlashBounds,
  now: Date | string
): FlashStart {
  const nowMs = typeof now === 'string' ? Date.parse(now) : now.getTime()
  const newest = history[0] ?? null
  const newestAt = newest ? Date.parse(newest.at) : Number.NEGATIVE_INFINITY
  const hand = handOf(settings)
  const handStands = hand !== null && hand.at > newestAt
  const switchAt = Date.parse(settings?.finding?.at ?? '')
  const finding = Number.isNaN(switchAt)
    ? null
    : { on: settings?.finding?.on === true, at: switchAt }

  // Every reason that stands, with the time it arose
  const arisen: Arisen[] = []
  if (!newest) arisen.push({ reason: 'first', at: Number.NEGATIVE_INFINITY })
  if (hand && handStands) arisen.push({ reason: 'hand', at: hand.at })
  const gapAt = newestAt + FLASH_FINDING.gapDays * DAY_MS
  if (newest && gapAt <= nowMs) arisen.push({ reason: 'gap', at: gapAt })
  if (newest?.gaveUp) arisen.push({ reason: 'gave-up', at: newestAt })
  if (newest?.run?.mode === 'finding') arisen.push({ reason: 'unfinished', at: newestAt })
  if (finding?.on && finding.at > newestAt) arisen.push({ reason: 'switch', at: finding.at })
  if (newest && history.every((s) => s.run === null)) {
    arisen.push({ reason: 'new-dials', at: newestAt })
  }

  // A grown-up's off silences what arose at or before it
  const off = finding && !finding.on ? finding.at : null
  const standing = arisen.filter((a) => off === null || a.at > off)
  const chosen = standing.reduce<Arisen | null>((best, a) => {
    if (!best || a.at > best.at) return a
    if (a.at === best.at && TIE_ORDER.indexOf(a.reason) < TIE_ORDER.indexOf(best.reason)) return a
    return best
  }, null)

  // The level shown with no reason: a standing hand change, else where the kid ended
  const shown = clampDials(
    hand && handStands ? hand.dials : newest ? dialsOfSession(newest) : FLASH_EASIEST,
    bounds
  )
  const newestRun = newest?.run ?? null
  const foundAt = newestRun?.mode === 'everyday' ? newestRun.foundAt : null

  if (!chosen) {
    const carried = newestRun?.mode === 'everyday' && !handStands ? newestRun : null
    return {
      run: everydayRunOf(shown, bounds, carried ?? { lastHarder: null, next: 'numbers', foundAt }),
      reason: null,
      foundAt,
      offByHand: off !== null && (foundAt === null || Date.parse(foundAt) <= off),
    }
  }

  const reason = chosen.reason
  let run: FlashRun
  switch (reason) {
    case 'first':
      run = findingRunOf(reason, FLASH_EASIEST, bounds)
      break
    case 'hand':
      run = findingRunOf(reason, hand?.dials ?? shown, bounds)
      break
    case 'switch':
    case 'new-dials':
      run = findingRunOf(reason, shown, bounds)
      break
    case 'gap':
    case 'gave-up':
      run = findingRunOf(reason, easierOnEach(shown, bounds), bounds)
      break
    case 'unfinished': {
      // Carries on from where it stopped: its dials, found flags (and how
      // each was found), foothold; not the last start's gap
      const stopped = newestRun?.mode === 'finding' ? newestRun : null
      if (stopped) {
        const { gapWeeks: _lastGap, ...carried } = stopped
        run = { ...carried, reason, dials: clampDials(stopped.dials, bounds), bounds }
      } else {
        run = findingRunOf(reason, shown, bounds)
      }
      break
    }
  }
  const gapWeeks = reason === 'gap' ? Math.floor((nowMs - newestAt) / (7 * DAY_MS)) : undefined
  // The card's gap line reads it from the run (A47 §10)
  if (gapWeeks !== undefined && run.mode === 'finding') run = { ...run, gapWeeks }
  return {
    run,
    reason,
    foundAt,
    offByHand: false,
    ...(gapWeeks !== undefined ? { gapWeeks } : {}),
  }
}
