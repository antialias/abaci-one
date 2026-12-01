/**
 * Where the game is drawn decides what its floating UI keeps clear above it.
 *
 * On the arcade page the map fills the viewport and the arcade's nav floats
 * over its top, so the prompt, the setup panels and the map's safe zone sit
 * below that nav. In a practice break (`GameLayoutProvider mode="container"`)
 * the game has a box of its own with nothing over it, so none of that room
 * is kept: the floating UI starts at the box's top and the map takes the rest.
 */

import { type GameLayoutMode, useGameLayoutMode } from '@/contexts/GameLayoutContext'
import { PROMPT_RESERVE, SAFE_ZONE_MARGINS } from './constants'
import type { SafeZoneMargins } from './types'

/** Gap between the top of the game's own box and its floating UI */
export const BOX_UI_TOP = 8

const BOX_SAFE_ZONE_MARGINS: SafeZoneMargins = {
  ...SAFE_ZONE_MARGINS,
  top: BOX_UI_TOP + PROMPT_RESERVE,
}

/**
 * The map's safe zone for where the game is drawn: below the arcade's nav and
 * the prompt on the arcade page, below the prompt alone in a box of its own
 */
export function getSafeZoneMargins(mode: GameLayoutMode): SafeZoneMargins {
  return mode === 'container' ? BOX_SAFE_ZONE_MARGINS : SAFE_ZONE_MARGINS
}

/** Whether the game is in a box of its own (no arcade nav over it) */
export function useInOwnBox(): boolean {
  return useGameLayoutMode() === 'container'
}
