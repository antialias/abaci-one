/**
 * The kid's stored session preferences and the plan they hold (practice-kinds
 * A28.1): read, derived when the row has no plan, and merged on save.
 *
 * Server-only: reads and writes `player_session_preferences`.
 */

import { and, eq } from 'drizzle-orm'
import { db } from '@/db'
import {
  DEFAULT_SESSION_PREFERENCES,
  type PlanPart,
  type PlayerSessionPreferencesConfig,
  type PracticePlan,
  playerSessionPreferences,
} from '@/db/schema/player-session-preferences'
import { canonicalize, isPracticePlanBody, planFromWeights, planKey } from './practice-plan'

function samePlan(a: PracticePlan, b: PracticePlan): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/** A stored row's config, with the old `euclidLanguageStyle` name read as `kidLanguageStyle`. */
export function parsePreferences(config: string): PlayerSessionPreferencesConfig {
  const parsed = JSON.parse(config) as PlayerSessionPreferencesConfig & {
    euclidLanguageStyle?: PlayerSessionPreferencesConfig['kidLanguageStyle']
  }
  if (!parsed.kidLanguageStyle && parsed.euclidLanguageStyle) {
    parsed.kidLanguageStyle = parsed.euclidLanguageStyle
  }
  return parsed
}

/** The kid's stored preferences, or null when no row exists. */
export async function loadPreferences(
  playerId: string
): Promise<PlayerSessionPreferencesConfig | null> {
  const row = await db
    .select({ config: playerSessionPreferences.config })
    .from(playerSessionPreferences)
    .where(eq(playerSessionPreferences.playerId, playerId))
    .get()
  return row ? parsePreferences(row.config) : null
}

/**
 * The plan the preferences hold: the stored `plan`, else one derived from the
 * stored `partWeights`, else from the defaults' (A28.1). Nothing is written.
 * A stored plan without a plan's shape (written before the PUT checked it)
 * is treated as absent and logged, never thrown, so the kid's preferences,
 * offers and Start keep working.
 */
export function planOfPreferences(prefs: PlayerSessionPreferencesConfig | null): {
  plan: PracticePlan
  source: 'stored' | 'derived'
} {
  if (prefs?.plan !== undefined && prefs.plan !== null) {
    if (isPracticePlanBody(prefs.plan)) return { plan: prefs.plan, source: 'stored' }
    console.warn('[preferences] stored plan is malformed; reading it as absent', prefs.plan)
  }
  const weights = prefs?.partWeights ?? DEFAULT_SESSION_PREFERENCES.partWeights
  return { plan: planFromWeights(weights), source: 'derived' }
}

/**
 * A save merged onto what is stored (A28.1): one level deep, a key the body
 * carries wins and a key it omits is kept, except `offersPutAway`, merged by
 * key, so two tabs that put away different offers both keep theirs. An older
 * tab's save (no `plan`) therefore never touches a stored plan, and the song
 * fields survive the start dialog's save.
 *
 * A `plan` the body carries that is only the derived one echoed back (the
 * GET fills it in, and the Settings tab saves what it read) is not a change:
 * while no plan is stored, a body plan equal to the one its weights derive
 * is not written, so the plan keeps following `partWeights` until a
 * grown-up changes it.
 *
 * A part's level nudge is timed by the server (`stampLevelTimes`, `now`).
 */
export function mergePreferences(
  stored: PlayerSessionPreferencesConfig | null,
  body: Partial<PlayerSessionPreferencesConfig>,
  now: Date = new Date()
): PlayerSessionPreferencesConfig {
  const merged = { ...(stored ?? {}), ...body } as PlayerSessionPreferencesConfig
  if (!(stored?.plan && isPracticePlanBody(stored.plan)) && body.plan) {
    const derived = canonicalize(planOfPreferences({ ...merged, plan: undefined }).plan).plan
    if (samePlan(canonicalize(body.plan).plan, derived)) delete merged.plan
  }
  if (merged.plan && body.plan && isPracticePlanBody(merged.plan)) {
    merged.plan = stampLevelTimes(merged.plan, stored?.plan, now)
  }
  if (stored?.offersPutAway || body.offersPutAway) {
    merged.offersPutAway = { ...(stored?.offersPutAway ?? {}), ...(body.offersPutAway ?? {}) }
  }
  return merged
}

/** A part's `settings.level` (a kind's level nudge, K6b), when it has one */
function levelSettingOf(part: PlanPart | undefined): { level: number; at?: unknown } | null {
  const level = (part?.settings as { level?: unknown } | undefined)?.level
  if (typeof level !== 'object' || level === null) return null
  const n = (level as { level?: unknown }).level
  return typeof n === 'number' ? (level as { level: number; at?: unknown }) : null
}

/**
 * The nudge times the server keeps (K7 review E2), for every kind: a part
 * whose `settings.level` is new or names another level than the stored one
 * is stamped with the server's `now`; an unchanged level keeps its stored
 * `at`. The browser's clock never decides which sessions a nudge outlives.
 */
export function stampLevelTimes(
  plan: PracticePlan,
  stored: PracticePlan | undefined,
  now: Date
): PracticePlan {
  const before = new Map<string, PlanPart>()
  if (stored && isPracticePlanBody(stored)) for (const p of stored.parts) before.set(planKey(p), p)
  let changed = false
  const parts = plan.parts.map((part) => {
    const level = levelSettingOf(part)
    if (!level) return part
    const was = levelSettingOf(before.get(planKey(part)))
    const at = was && was.level === level.level && was.at !== undefined ? was.at : now.toISOString()
    if (level.at === at) return part
    changed = true
    const settings = part.settings as Record<string, unknown>
    return { ...part, settings: { ...settings, level: { ...level, at } } }
  })
  return changed ? { ...plan, parts } : plan
}

/** Thrown when a save could not be merged because the row kept changing under it. */
export class PreferencesConflictError extends Error {
  constructor() {
    super('The session preferences changed while saving')
    this.name = 'PreferencesConflictError'
  }
}

const MERGE_ATTEMPTS = 5

/**
 * Save `body` merged onto the stored row. The write is a compare-and-swap on
 * the stored text, so a save that lands between this read and write is not
 * overwritten: the merge is redone on what it wrote (a bounded number of
 * times, no waiting).
 */
export async function savePreferences(
  playerId: string,
  body: Partial<PlayerSessionPreferencesConfig>
): Promise<PlayerSessionPreferencesConfig> {
  for (let attempt = 0; attempt < MERGE_ATTEMPTS; attempt++) {
    const row = await db
      .select({ config: playerSessionPreferences.config })
      .from(playerSessionPreferences)
      .where(eq(playerSessionPreferences.playerId, playerId))
      .get()
    const merged = mergePreferences(row ? parsePreferences(row.config) : null, body)
    const config = JSON.stringify(merged)
    const now = Date.now()
    if (!row) {
      const inserted = await db
        .insert(playerSessionPreferences)
        .values({ playerId, config, updatedAt: now })
        .onConflictDoNothing()
        .returning({ playerId: playerSessionPreferences.playerId })
      if (inserted.length > 0) return merged
      continue
    }
    const updated = await db
      .update(playerSessionPreferences)
      .set({ config, updatedAt: now })
      .where(
        and(
          eq(playerSessionPreferences.playerId, playerId),
          eq(playerSessionPreferences.config, row.config)
        )
      )
      .returning({ playerId: playerSessionPreferences.playerId })
    if (updated.length > 0) return merged
  }
  throw new PreferencesConflictError()
}
