/**
 * Arithmetic's presentations (practice-kinds plan §1.3, K1b): one kind,
 * arithmetic, shown three ways. Each counts toward its own mastery mode (the
 * id), which is how every BKT reader keyed the part's `type` before K1b.
 *
 * Registered here so K3 adds them to `arithmeticKind.presentations` without
 * reopening the file (R15). The part transition screen shows the label and
 * emoji (`arithmeticTransitionView` reads them). `needsPhysicalAbacus` is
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
 * Client-safe: data only.
 */

import type { SessionPart } from '@/db/schema/session-plans'
import type { Presentation } from '../kind'

const abacus: Presentation<SessionPart> = {
  id: 'abacus',
  label: 'Abacus',
  emoji: '🧮',
  masteryMode: 'abacus',
  axes: { layer: 'abacus', modality: 'visual', abacusAvailable: true, input: 'keypad' },
  needsPhysicalAbacus: () => true,
  autoPause: true,
  styles: {
    compact: { label: 'Abacus', emoji: '🧮' },
    pause: { label: 'Use Abacus', emoji: '🧮' },
  },
}

const visualization: Presentation<SessionPart> = {
  id: 'visualization',
  label: 'Visualization',
  emoji: '🧠',
  masteryMode: 'visualization',
  axes: { layer: 'visualization', modality: 'visual', abacusAvailable: false, input: 'keypad' },
  needsPhysicalAbacus: () => false,
  autoPause: true,
  styles: {
    compact: { label: 'Visual', emoji: '🧠' },
    pause: { label: 'Mental Math (Visualization)', emoji: '🧠' },
  },
}

const linear: Presentation<SessionPart> = {
  id: 'linear',
  label: 'Equations',
  emoji: '✏️',
  masteryMode: 'linear',
  axes: { layer: 'linear', modality: 'visual', abacusAvailable: false, input: 'keypad' },
  needsPhysicalAbacus: (part) => part.useAbacus === true,
  autoPause: true,
  styles: {
    compact: { label: 'Mental', emoji: '📝' },
    pause: { label: 'Linear Math', emoji: '📝' },
  },
}

/** Arithmetic's presentations, in offer order (abacus, visualization, linear; `part-gating.ts`) */
export const arithmeticPresentations: ReadonlyMap<string, Presentation<SessionPart>> = new Map(
  [abacus, visualization, linear].map((p) => [p.id, p])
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
