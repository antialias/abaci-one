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

/**
 * The settings a grown-up's tap stamps with a time (K6b, A47): a kind's level
 * nudge (`level`), a level of dials set by hand (`dials`), the find-the-level
 * switch (`finding`). Each is an object whose `at` is the time; the rest of
 * its fields are its value. `dials` and `finding` also keep `tap`, the `at`
 * the browser sent with the tap, which names the act (review F1).
 */
const STAMPED_SETTINGS = ['level', 'dials', 'finding'] as const

/**
 * A part's stamped setting `key`, when it has one: its value (every field but
 * `at` and `tap`), its `at` and its `tap`
 */
function stampedSettingOf(
  part: PlanPart | undefined,
  key: (typeof STAMPED_SETTINGS)[number]
): { value: string; at?: unknown; tap?: unknown; setting: Record<string, unknown> } | null {
  const setting = (part?.settings as Record<string, unknown> | undefined)?.[key]
  if (typeof setting !== 'object' || setting === null || Array.isArray(setting)) return null
  const { at, ...all } = setting as Record<string, unknown>
  if (key === 'level' && typeof all.level !== 'number') return null
  const { tap, ...rest } = key === 'level' ? { ...all, tap: undefined } : all
  const value = JSON.stringify(
    Object.keys(rest)
      .sort()
      .map((k) => [k, rest[k]])
  )
  return { value, at, tap, setting: setting as Record<string, unknown> }
}

/**
 * The tap times the server keeps (K7 review E2, A47), for every kind: a
 * part's `settings.level`, `settings.dials` or `settings.finding` that is new
 * or holds another value than the stored one is stamped with the server's
 * `now`; an unchanged one keeps its stored `at`. A `dials` or `finding` is
 * a new tap whenever its `at` is neither the stored `at` nor the stored `tap`,
 * whatever its value: a grown-up turning the switch on again, or stepping
 * back to dials stored long ago, acts now (review F1). It is stored with the
 * browser's `at` as its `tap`, so the start screen's next saves in the same
 * visit, which send that tap again, keep its time, and a plain re-save of
 * the stored setting keeps it too. The browser's clock never decides which
 * sessions a tap outlives: its `at` only names the tap.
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
    let settings = part.settings as Record<string, unknown> | undefined
    for (const key of STAMPED_SETTINGS) {
      const set = stampedSettingOf(part, key)
      if (!set) continue
      const was = stampedSettingOf(before.get(planKey(part)), key)
      if (key === 'level') {
        const at =
          was && was.value === set.value && was.at !== undefined ? was.at : now.toISOString()
        if (set.at === at) continue
        settings = { ...settings, [key]: { ...set.setting, at } }
        continue
      }
      const sameTap = was && (set.at === was.at || (was.tap !== undefined && set.at === was.tap))
      const stamped =
        was && was.value === set.value && was.at !== undefined && sameTap
          ? { at: was.at, ...(was.tap === undefined ? {} : { tap: was.tap }) }
          : { at: now.toISOString(), ...(typeof set.at === 'string' ? { tap: set.at } : {}) }
      if (set.at === stamped.at && set.tap === stamped.tap) continue
      settings = { ...settings, [key]: { ...set.setting, ...stamped } }
    }
    if (settings === part.settings) return part
    changed = true
    return { ...part, settings }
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
