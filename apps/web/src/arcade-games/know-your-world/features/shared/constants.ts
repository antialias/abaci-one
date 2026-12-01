/**
 * Shared constants for Know Your World feature modules
 *
 * Centralizes magic numbers and configuration values that
 * are used across multiple features.
 */

import type { SafeZoneMargins } from './types'

// ============================================================================
// Precision Mode Constants
// ============================================================================

/**
 * Screen pixel ratio threshold that triggers precision mode recommendation.
 * When the magnifier shows ≥20 screen pixels per map pixel, precision mode
 * becomes necessary for accurate selection.
 */
export const PRECISION_MODE_THRESHOLD = 20

// ============================================================================
// Zoom Constants
// ============================================================================

/**
 * Maximum zoom level for the magnifier.
 * Allows zooming in on tiny regions like Gibraltar (0.08px).
 */
export const MAX_ZOOM = 1000

/**
 * Zoom level above which the magnifier shows gold styling.
 * Indicates high magnification where precision may be needed.
 */
export const HIGH_ZOOM_THRESHOLD = 100

/**
 * Minimum zoom level (1:1 with map)
 */
export const MIN_ZOOM = 1

// ============================================================================
// Safe Zone Constants
// ============================================================================

/**
 * Room kept at the top for the arcade's nav, which floats over the game's
 * full-viewport map. Where the game sits in a box of its own (a practice
 * break) there is no nav above it: see `getSafeZoneMargins` in `./layout`.
 */
export const NAV_HEIGHT_OFFSET = 150

/** Room kept below the nav for the floating prompt (name input + controls row) */
export const PROMPT_RESERVE = 140

/**
 * Safe zone margins on the arcade page - areas reserved for floating UI
 * elements. These define where findable regions should remain visible.
 * The game reads them through `getSafeZoneMargins(mode)`.
 */
export const SAFE_ZONE_MARGINS: SafeZoneMargins = {
  /** Space for nav (~150px) + floating prompt (~140px with name input + controls row) */
  top: NAV_HEIGHT_OFFSET + PROMPT_RESERVE,
  /** Controls now in floating prompt, no right margin needed */
  right: 0,
  /** Error banner can overlap map */
  bottom: 0,
  /** Progress at top-left is small, doesn't need full-height margin */
  left: 0,
}

// ============================================================================
// Animation Constants
// ============================================================================

/**
 * Duration in ms for laser effect after all letters confirmed
 */
export const LASER_EFFECT_DURATION = 750

/**
 * Duration in ms for name attention animation
 */
export const NAME_ATTENTION_DURATION = 3000

/**
 * Auto-exit expanded magnifier when zoom drops below this threshold
 */
export const AUTO_EXIT_ZOOM_THRESHOLD = 1.5

// ============================================================================
// Detection Constants
// ============================================================================

/**
 * Detection box size in pixels for region hit testing
 */
export const DETECTION_BOX_SIZE = 50

/**
 * Threshold distance for dismissing magnifier after drag
 */
export const DRAG_DISMISS_THRESHOLD = 20

// ============================================================================
// Debug Flags
// ============================================================================

/**
 * Show technical info in magnifier (gated by isVisualDebugEnabled at runtime)
 */
export const SHOW_MAGNIFIER_DEBUG_INFO = true

/**
 * Show bounding boxes with importance scores (gated by isVisualDebugEnabled)
 */
export const SHOW_DEBUG_BOUNDING_BOXES = true

/**
 * Show safe zone rectangles (gated by isVisualDebugEnabled)
 */
export const SHOW_SAFE_ZONE_DEBUG = true
