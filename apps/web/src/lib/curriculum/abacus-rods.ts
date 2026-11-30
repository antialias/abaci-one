/**
 * The one home for "rods this kid may use" (number size N5). Server leaf:
 * arithmetic publishes the number as `KidFacts.abacusRods`; kinds inside
 * arithmetic's folder import it here.
 *
 * Where the number comes from, in order:
 * 1. the kid's own `players.abacus_rods`, when a grown-up has set it (two
 *    kids of one account can have different abaci);
 * 2. else the account's `abacus_settings.physical_abacus_columns`, when the
 *    account has a settings row. That setting was added for the camera
 *    reader ("for vision detection") and has only ever held its default 4
 *    (1,571 of 1,571 accounts in production on 2026-11-29): nobody has set
 *    it, and it is per account, not per kid. It is a fallback, not a
 *    measured fact about any kid's abacus;
 * 3. else `DEFAULT_ABACUS_RODS`.
 * A cap built on it says so on screen and never moves anything silently.
 */

import { eq } from 'drizzle-orm'
import { db, schema } from '@/db'

/** The rods with no setting (the account column's own default) */
export const DEFAULT_ABACUS_RODS = 4

/** The rods a kid's own setting may hold (the player API checks it) */
export const MIN_ABACUS_RODS = 1
export const MAX_ABACUS_RODS = 30

/** Whether a stored or sent value is a usable number of rods */
export function isAbacusRods(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= MIN_ABACUS_RODS &&
    value <= MAX_ABACUS_RODS
  )
}

/**
 * The rods of this kid's abacus: the player's own `abacus_rods`, else the
 * account's `physical_abacus_columns`, else `DEFAULT_ABACUS_RODS` (also for
 * a player that does not exist). A guest's player belongs to the guest's
 * own user row, so a guest reads the same way: its account row exists
 * once its abacus settings were first fetched (GET /api/abacus-settings
 * creates it with 4), and until then 4.
 */
export async function abacusRodsOf(playerId: string): Promise<number> {
  const rows = await db
    .select({
      kid: schema.players.abacusRods,
      account: schema.abacusSettings.physicalAbacusColumns,
    })
    .from(schema.players)
    .leftJoin(schema.abacusSettings, eq(schema.abacusSettings.userId, schema.players.userId))
    .where(eq(schema.players.id, playerId))
    .limit(1)
  const row = rows[0]
  if (isAbacusRods(row?.kid)) return row.kid
  if (isAbacusRods(row?.account)) return row.account
  return DEFAULT_ABACUS_RODS
}

/** The widest term that still leaves a rod for the answer: `rods − 1`, at least 1 */
export function widestTermDigitsOf(rods: number): number {
  return Math.max(1, Math.floor(rods) - 1)
}
