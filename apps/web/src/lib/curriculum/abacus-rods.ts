/**
 * The one home for "rods this kid may use" (number size N5). Server leaf:
 * arithmetic publishes the number as `KidFacts.abacusRods`; kinds inside
 * arithmetic's folder import it here.
 *
 * What the number is, honestly: `abacus_settings.physical_abacus_columns`
 * of the account the player belongs to. That setting was added for the
 * camera reader ("for vision detection"), and in production it holds its
 * default 4 for every account (1,571 of 1,571 on 2026-11-29): nobody has
 * set it. So it is the only number we have, not a measured fact about a
 * kid's abacus; and it is per account, not per kid (every kid of a family
 * reads the same rods). A cap built on it says so on screen and never
 * moves anything silently.
 */

import { eq } from 'drizzle-orm'
import { db, schema } from '@/db'

/** The rods with no setting (the column's own default) */
export const DEFAULT_ABACUS_RODS = 4

/**
 * The rods of the physical abacus of the account the player belongs to
 * (`players.user_id` → `abacus_settings.physical_abacus_columns`);
 * `DEFAULT_ABACUS_RODS` when the player or the settings row is missing.
 * A guest's player belongs to the guest's own user row, so a guest reads
 * its settings the same way, and 4 until its settings were first fetched.
 */
export async function abacusRodsOf(playerId: string): Promise<number> {
  const rows = await db
    .select({ rods: schema.abacusSettings.physicalAbacusColumns })
    .from(schema.players)
    .innerJoin(schema.abacusSettings, eq(schema.abacusSettings.userId, schema.players.userId))
    .where(eq(schema.players.id, playerId))
    .limit(1)
  const rods = rows[0]?.rods
  return typeof rods === 'number' && Number.isInteger(rods) && rods > 0 ? rods : DEFAULT_ABACUS_RODS
}

/** The widest term that still leaves a rod for the answer: `rods − 1`, at least 1 */
export function widestTermDigitsOf(rods: number): number {
  return Math.max(1, Math.floor(rods) - 1)
}
