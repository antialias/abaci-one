/**
 * The one home for "rods this kid may use" (number size N5). Server leaf:
 * arithmetic publishes the number as `KidFacts.abacusRods`; kinds inside
 * arithmetic's folder import it here.
 *
 * Where the number comes from, in order:
 * 1. the kid's own `player_abacus_identity.columns`, when the kid has a row:
 *    the "my abacus" Abacus Studio saves by an explicit act
 *    (`PUT /api/players/[id]/abacus-identity`). No production row existed
 *    on 2026-11-29;
 * 2. else the account's `abacus_settings.physical_abacus_columns`, when the
 *    account has a settings row. That setting was added for the camera
 *    reader ("for vision detection") and held its default 4 in every one of
 *    1,571 rows on 2026-11-29: it is per account, not per kid, and not a
 *    measured fact about any kid's abacus;
 * 3. else `DEFAULT_ABACUS_RODS`.
 * A value outside 1-21 (the identity record's own range) falls through to
 * the next source. A cap built on it says so on screen and never moves
 * anything silently.
 */

import { eq } from 'drizzle-orm'
import { db, schema } from '@/db'
import type { AbacusRods } from './parts/kind'

/** The rods with no record (both columns' own default) */
export const DEFAULT_ABACUS_RODS = 4

/** A usable column count: an integer in the identity record's 1-21 */
function usableRods(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 21
    ? value
    : undefined
}

/**
 * The rods of this kid's abacus: the kid's "my abacus" columns (`saved`),
 * else the account's `physical_abacus_columns`, else `DEFAULT_ABACUS_RODS`
 * (also for a player that does not exist); the last two are not saved for
 * this kid. One query. A guest's player belongs to the
 * guest's own user row, so a guest reads the same way; its account row
 * exists once its abacus settings were first fetched (GET
 * /api/abacus-settings creates it with 4).
 */
export async function abacusRodsOf(playerId: string): Promise<AbacusRods> {
  const rows = await db
    .select({
      kid: schema.playerAbacusIdentity.columns,
      account: schema.abacusSettings.physicalAbacusColumns,
    })
    .from(schema.players)
    .leftJoin(
      schema.playerAbacusIdentity,
      eq(schema.playerAbacusIdentity.playerId, schema.players.id)
    )
    .leftJoin(schema.abacusSettings, eq(schema.abacusSettings.userId, schema.players.userId))
    .where(eq(schema.players.id, playerId))
    .limit(1)
  const row = rows[0]
  const kid = usableRods(row?.kid)
  if (kid !== undefined) return { count: kid, saved: true }
  return { count: usableRods(row?.account) ?? DEFAULT_ABACUS_RODS, saved: false }
}

/** The widest term that still leaves a rod for the answer: `rods − 1`, at least 1 */
export function widestTermDigitsOf(rods: number): number {
  return Math.max(1, Math.floor(rods) - 1)
}
