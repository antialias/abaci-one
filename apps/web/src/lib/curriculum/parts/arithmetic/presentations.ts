/**
 * Arithmetic's presentations (practice-kinds plan §1.3, K1b): one kind,
 * arithmetic, shown three ways. Each counts toward its own mastery mode (the
 * id), which is how every BKT reader keyed the part's `type` before K1b.
 *
 * Registered here so K3 adds them to `arithmeticKind.presentations` without
 * reopening the file (R15). The part transition screen shows the label and
 * emoji. `needsPhysicalAbacus` is
 * §1.1's: linear follows the part's `useAbacus` (the ramp), and the abacus
 * notice reads it (`abacus-notice.ts`; A10 resolved by the owner, §8 A19).
 *
 * `axes` are each presentation's ledger axes as `arithmeticKind.presentationOf`
 * answers for a part of that type, except `abacusAvailable`, which a part
 * decides (a linear part on the ramp keeps the working abacus, `useAbacus`):
 * the adapter reads it from the part until K3 makes `presentationOf` return
 * the `Presentation`.
 *
 * `styles` are the other names screens already showed each presentation by
 * (K5b moved their switches here unchanged, §8 A27): the dots, the plan
 * overview and the HUD say `compact`, the pause screen says `pause`.
 *
 * `family`, `sentence`, `startingMinutes` and linear's `settings` are the
 * practice plan's (practice-kinds A28.0, A28.3, A28.7): the labels are the
 * owner's names, Abacus, Visualize, Linear.
 *
 * Client-safe: data only.
 */

import type { SessionPart } from '@/db/schema/session-plans'
import type { Presentation } from '../kind'
import { flashAnzan } from './presentations/flash-anzan/presentation'
import { listening } from './presentations/listening/presentation'
import { parseSizeSettings, type SizeSettings } from './size/settings'

/** Linear's Abacus choice (A28.7): `automatic` is the ramp; `half` is two parts, with then without. */
export type LinearAbacusChoice = 'automatic' | 'with' | 'without' | 'half'
export interface LinearSettings {
  abacus: LinearAbacusChoice
  /** A grown-up's nudge of the size level (number size N6), beside the abacus choice */
  level?: SizeSettings['level']
}
const LINEAR_ABACUS_CHOICES: readonly LinearAbacusChoice[] = [
  'automatic',
  'with',
  'without',
  'half',
]

/**
 * A stored value as linear's settings, or null when it is not one (the server
 * then keeps the defaults). The abacus choice is required, as before; a
 * well-formed size nudge is kept beside it, a malformed one dropped.
 */
export function parseLinearSettings(value: unknown): LinearSettings | null {
  if (typeof value !== 'object' || value === null) return null
  const abacus = (value as { abacus?: unknown }).abacus
  if (typeof abacus !== 'string') return null
  if (!(LINEAR_ABACUS_CHOICES as readonly string[]).includes(abacus)) return null
  const level = parseSizeSettings(value)?.level
  return { abacus: abacus as LinearAbacusChoice, ...(level ? { level } : {}) }
}

/** Abacus's and Visualize's settings: a grown-up's nudge of the size level, none by default (N6) */
const SIZE_SETTINGS = { defaults: {}, parse: parseSizeSettings }

const abacus: Presentation<SessionPart, Partial<SizeSettings>> = {
  id: 'abacus',
  label: 'Abacus',
  emoji: '🧮',
  family: 'abacus',
  sentence: 'Problems on the abacus, column by column.',
  startingMinutes: 5,
  settings: SIZE_SETTINGS,
  masteryMode: 'abacus',
  axes: { layer: 'abacus', modality: 'visual', abacusAvailable: true, input: 'keypad' },
  needsPhysicalAbacus: () => true,
  autoPause: true,
  styles: {
    compact: { label: 'Abacus', emoji: '🧮' },
    pause: { label: 'Use Abacus', emoji: '🧮' },
  },
}

const visualization: Presentation<SessionPart, Partial<SizeSettings>> = {
  id: 'visualization',
  label: 'Visualize',
  emoji: '🧠',
  family: 'head',
  sentence: 'The same problems, picturing the beads in your head.',
  startingMinutes: 5,
  settings: SIZE_SETTINGS,
  masteryMode: 'visualization',
  axes: { layer: 'visualization', modality: 'visual', abacusAvailable: false, input: 'keypad' },
  needsPhysicalAbacus: () => false,
  autoPause: true,
  styles: {
    compact: { label: 'Visual', emoji: '🧠' },
    pause: { label: 'Mental Math (Visualization)', emoji: '🧠' },
  },
}

const linear: Presentation<SessionPart, LinearSettings> = {
  id: 'linear',
  label: 'Linear',
  emoji: '📝',
  family: 'sentences',
  sentence: 'Number sentences, like 45 + 27 = ?',
  startingMinutes: 5,
  settings: { defaults: { abacus: 'automatic' }, parse: parseLinearSettings },
  masteryMode: 'linear',
  axes: { layer: 'linear', modality: 'visual', abacusAvailable: false, input: 'keypad' },
  needsPhysicalAbacus: (part) => part.useAbacus === true,
  autoPause: true,
  styles: {
    compact: { label: 'Mental', emoji: '📝' },
    pause: { label: 'Linear Math', emoji: '📝' },
    // The summary has always called number sentences this
    summary: { label: 'Mental Math', emoji: '📝' },
  },
}

/**
 * Arithmetic's presentations, in canonical order (abacus, visualization,
 * linear; `standing.ts`), then Flash (K8) and Listening (K10), each in its
 * own folder
 */
export const arithmeticPresentations: ReadonlyMap<string, Presentation<SessionPart>> = new Map(
  [
    abacus as Presentation<SessionPart>,
    visualization as Presentation<SessionPart>,
    linear as Presentation<SessionPart>,
    flashAnzan as Presentation<SessionPart>,
    listening as Presentation<SessionPart>,
  ].map((p) => [p.id, p])
)

/**
 * The presentation an arithmetic part's tries were practiced in: its
 * `presentation` (none is written before K6), else its `type`. A part stored
 * without either (old or hand-made rows), or no part at all, is 'linear', as
 * every evidence reader read it before K1b (`partType ?? 'linear'`);
 * `evidenceOfRow` derives an unstamped row's evidence from it.
 */
export function arithmeticPresentationOf(
  part: { presentation?: unknown; type?: unknown } | undefined
): string {
  if (typeof part?.presentation === 'string') return part.presentation
  return typeof part?.type === 'string' ? part.type : 'linear'
}
