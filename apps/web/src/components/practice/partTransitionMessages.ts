/**
 * Message pools for part transition screens
 *
 * Messages are organized by transition type, keyed by the (from, to)
 * presentation ids (practice-kinds K5b), and randomly selected to keep daily
 * practice sessions feeling fresh. A transition into a presentation no pool
 * names gets the generic headline.
 */

// ============================================================================
// Types
// ============================================================================

export interface TransitionMessage {
  /** Main headline text */
  headline: string
  /** Optional subtitle with additional instruction */
  subtitle?: string
}

export type TransitionType =
  | 'start-to-abacus'
  | 'abacus-to-visualization'
  | 'visualization-to-linear'
  | 'start-to-visualization'
  | 'start-to-linear'
  | 'abacus-to-linear'
  | 'linear-to-linear'

// ============================================================================
// Message Pools
// ============================================================================

const START_TO_ABACUS_MESSAGES: TransitionMessage[] = [
  { headline: 'Get Ready!', subtitle: 'Grab your abacus' },
  { headline: "Let's Begin!", subtitle: 'Have your abacus ready' },
  { headline: 'Abacus Time', subtitle: 'Get your beads ready' },
]

// No pool between two parts tells the kid what to do with the abacus: that is
// the abacus notice's, which comes right before the part it is about (after a
// game break when one runs) and follows the part's presentation (a ramp
// equations part keeps the abacus; plan §8 A19).
const ABACUS_TO_VISUALIZATION_MESSAGES: TransitionMessage[] = [
  { headline: 'Mental Math Time!', subtitle: 'Solve it in your head' },
  {
    headline: 'Visualization Mode',
    subtitle: 'Picture the beads in your mind',
  },
  { headline: 'Imagine It!', subtitle: 'The beads live in your mind' },
  { headline: 'Mind Over Beads', subtitle: 'Time to imagine' },
  { headline: 'Close Your Eyes...', subtitle: 'See the beads in your head' },
]

const VISUALIZATION_TO_LINEAR_MESSAGES: TransitionMessage[] = [
  { headline: 'Equation Mode!', subtitle: 'Same math, different look' },
  { headline: 'Reading Problems', subtitle: 'Like a math sentence' },
  { headline: 'Linear Style', subtitle: 'Left to right' },
  { headline: 'Number Sentences', subtitle: 'Same math, in a line' },
]

const START_TO_VISUALIZATION_MESSAGES: TransitionMessage[] = [
  { headline: 'Mental Math!', subtitle: 'No abacus needed today' },
  { headline: 'Visualization Time', subtitle: 'Picture the beads' },
]

const START_TO_LINEAR_MESSAGES: TransitionMessage[] = [
  { headline: 'Quick Math!', subtitle: 'Solve these equations' },
  { headline: "Let's Go!", subtitle: 'Number sentences ahead' },
]

const ABACUS_TO_LINEAR_MESSAGES: TransitionMessage[] = [
  { headline: 'Equation Time!', subtitle: 'Math sentences ahead' },
  { headline: 'Linear Mode', subtitle: 'Read it left to right' },
]

// ============================================================================
// Message Selection
// ============================================================================

/** Linear's half-and-half (practice-kinds A28.7): the same sentences, the abacus put away */
const LINEAR_TO_LINEAR_MESSAGES: TransitionMessage[] = [
  { headline: 'Now in your head', subtitle: 'Same number sentences, no abacus' },
]

/** The pools, by `${from ?? 'start'}-to-${to}` presentation ids */
const MESSAGE_POOLS: Record<TransitionType, TransitionMessage[]> = {
  'start-to-abacus': START_TO_ABACUS_MESSAGES,
  'abacus-to-visualization': ABACUS_TO_VISUALIZATION_MESSAGES,
  'visualization-to-linear': VISUALIZATION_TO_LINEAR_MESSAGES,
  'start-to-visualization': START_TO_VISUALIZATION_MESSAGES,
  'start-to-linear': START_TO_LINEAR_MESSAGES,
  'abacus-to-linear': ABACUS_TO_LINEAR_MESSAGES,
  'linear-to-linear': LINEAR_TO_LINEAR_MESSAGES,
}

/** A pair with no pool between presentations the pools know (shouldn't happen in normal flow) */
const KNOWN_PAIR_FALLBACK: TransitionType = 'visualization-to-linear'

// Every key has `-to-`, so no prototype property can match
function isTransitionType(key: string): key is TransitionType {
  return key in MESSAGE_POOLS
}

/** Whether any pool is a transition into this presentation */
function poolsKnow(presentation: string): boolean {
  return Object.keys(MESSAGE_POOLS).some((key) => key.endsWith(`-to-${presentation}`))
}

/**
 * The transition type for a (from, to) pair of presentation ids: its pool's
 * key; a pair between presentations the pools know that has no pool of its
 * own falls back to visualization-to-linear (as before K5b); null when no
 * pool is a transition into `nextPartType` (the generic headline).
 */
export function getTransitionType(
  previousPartType: string | null,
  nextPartType: string
): TransitionType | null {
  const key = `${previousPartType ?? 'start'}-to-${nextPartType}`
  if (isTransitionType(key)) return key
  return poolsKnow(nextPartType) ? KNOWN_PAIR_FALLBACK : null
}

/**
 * Select a random message for a transition
 *
 * Uses a simple random selection. For a deterministic selection
 * (e.g., based on session ID), pass a seed. A presentation no pool knows
 * gets the generic headline, naming the part by `nextLabel`.
 */
export function selectTransitionMessage(
  previousPartType: string | null,
  nextPartType: string,
  seed?: number,
  nextLabel?: string
): TransitionMessage {
  const transitionType = getTransitionType(previousPartType, nextPartType)
  if (!transitionType) return { headline: 'Next Up!', subtitle: nextLabel ?? nextPartType }
  const pool = MESSAGE_POOLS[transitionType]

  // Use seed if provided, otherwise random
  const index =
    seed !== undefined ? Math.abs(seed) % pool.length : Math.floor(Math.random() * pool.length)

  return pool[index]
}
