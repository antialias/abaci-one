/**
 * The flags as the standing readout reads them: every flag ON, at the config
 * the database stores for it (null when it has no row). The readout answers
 * "where would this kid stand if this were on", so a planner's own flag
 * reads (arithmetic's Flash, Listening, linear readiness and number size)
 * see them on too. `standing-readout.ts` puts this module in place of
 * `src/lib/feature-flags`, which also keeps that module's Redis subscriber
 * out of the readout. Reads only, through `src/db` (the read-only one).
 */

import { eq } from 'drizzle-orm'
import { db, schema } from '../../src/db'
import { parseFlagConfig } from '../../src/lib/feature-flag-config'

async function storedConfig(key: string): Promise<unknown> {
  const [row] = await db
    .select({ config: schema.featureFlags.config })
    .from(schema.featureFlags)
    .where(eq(schema.featureFlags.key, key))
    .limit(1)
  return parseFlagConfig(row?.config ?? null)
}

/** As `feature-flags`' `getFlag`: on, at the stored config */
export async function getFlag(key: string): Promise<{ enabled: boolean; config: unknown }> {
  return { enabled: true, config: await storedConfig(key) }
}

/** As `feature-flags`' `getFlagConfig` */
export async function getFlagConfig<T>(key: string, defaultValue: T): Promise<T> {
  const config = await storedConfig(key)
  return config === null ? defaultValue : (config as T)
}

/** As `feature-flags`' `isEnabled`: on */
export async function isEnabled(_key: string, _opts?: unknown): Promise<boolean> {
  return true
}
