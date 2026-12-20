'use client'

// PrintSetupChoices — the print section's recommendation cards: slow first
// layer, two-stage feet, and the feet-only checkbox under two-stage.
//
// THEY ARE ALWAYS WHERE THEY ARE. Each card used to appear only once the
// printer had answered (its capabilities for the slow first layer, its roster's
// feet tray for two-stage), so each popped in on its own a moment after the
// section drew and pushed everything under it down. Now a card is drawn from
// the start — the slow first layer always, two-stage whenever the user chose
// printed feet — and only its note changes: a `HeldSlot` holding every sentence
// the note can say, so the card is the same height whichever one is showing.
// The button stays in its place and is disabled until the printer says yes.
//
// Presentational: PrintPanel works out the state, this draws it — so every
// state can be mounted in a test without a paired printer.

import { type ReactNode, useId } from 'react'
import { HeldLabel, HeldSlot } from '@/components/studio/HeldSlot'
import { button, STUDIO, toggleRow } from '@/components/studio/theme'
import { SLOW_FIRST_LAYER_PROCESS } from './abacus-print-panel-state'
import {
  FEET_ONLY_UNAVAILABLE_COPY,
  type FeetOnlyAvailability,
  type FeetOnlyUnavailableReason,
  TWO_STAGE_FEED_FAMILY,
  TWO_STAGE_VARIANT_COPY,
  type TwoStageAvailability,
} from './two-stage-print'

const NOTE_COLUMN = { display: 'flex', flexDirection: 'column', gap: 2, lineHeight: 1.35 } as const

/** What the slow-first-layer card can say: offered, still asking, or not offered. */
export type SlowFirstLayerState = 'ready' | 'asking' | 'unsupported'

/** The card's state from the capabilities read: asking until it lands, and "not
 *  offered" both when the printer said no and when the read failed. */
export function slowFirstLayerState(caps: {
  supported: boolean
  read: boolean
  failed: boolean
}): SlowFirstLayerState {
  if (caps.read) return caps.supported ? 'ready' : 'unsupported'
  return caps.failed ? 'unsupported' : 'asking'
}

export function SlowFirstLayerCard({
  state,
  active,
  styleReady,
  onToggle,
}: {
  state: SlowFirstLayerState
  /** the slow first layer is on in the ticket style */
  active: boolean
  /** the ticket style exists to write into */
  styleReady: boolean
  onToggle: () => void
}) {
  const disabled = state !== 'ready' || !styleReady
  const noteId = useId()
  return (
    <div
      data-element="slow-first-layer-choice"
      data-active={active || undefined}
      data-state={state}
      style={toggleRow(active)}
    >
      <span style={NOTE_COLUMN}>
        <strong style={STUDIO.type.strong}>Slow first layer</strong>
        <HeldSlot
          id={noteId}
          active={state}
          dataElement="slow-first-layer-note"
          style={STUDIO.type.note}
          states={{
            ready: (
              <>
                {SLOW_FIRST_LAYER_PROCESS.initial_layer_speed} mm/s ·{' '}
                {SLOW_FIRST_LAYER_PROCESS.initial_layer_acceleration} mm/s². Try this before adding
                a brim.
              </>
            ),
            asking: 'Asking your printer…',
            unsupported: 'Not offered by this printer',
          }}
        />
      </span>
      <button
        type="button"
        data-action="toggle-slow-first-layer"
        // the note says why the button waits, or what pressing it does
        aria-describedby={noteId}
        aria-pressed={active}
        disabled={disabled}
        onClick={onToggle}
        style={{ ...button('pill', { on: active, disabled }), flex: '0 0 auto' }}
      >
        {active ? 'Use preset speed' : 'Slow it down'}
      </button>
    </div>
  )
}

/** What the two-stage card can say. */
export type TwoStageCardState = 'ready' | 'waiting' | 'feet-slot-external' | 'feet-not-tpu'

/** The card's state from the availability check. Called only while the user has
 *  chosen printed feet. "Waiting" is said only while an answer really is on its
 *  way (`asking`): once the printer has answered, feet it could not place — or a
 *  printer with no AMS — are the same condition as feet that are not TPU, and
 *  the card says what the offer needs instead of waiting for ever. */
export function twoStageCardState(
  availability: TwoStageAvailability,
  asking = false
): TwoStageCardState {
  if (availability.ok) return 'ready'
  if (availability.reason === 'feet-slot-external') return 'feet-slot-external'
  if (availability.reason === 'feet-not-tpu') return 'feet-not-tpu'
  return asking ? 'waiting' : 'feet-not-tpu'
}

export function TwoStageCard({
  state,
  atZMm,
  on,
  onToggle,
}: {
  state: TwoStageCardState
  /** the seam height — the feet's stand-off, the same number before and after the plan */
  atZMm: number
  on: boolean
  onToggle: () => void
}) {
  const disabled = state !== 'ready'
  const noteId = useId()
  return (
    <div
      data-element="two-stage-choice"
      data-active={on || undefined}
      data-state={state}
      style={toggleRow(on)}
    >
      <span style={NOTE_COLUMN}>
        <strong style={STUDIO.type.strong}>Two-stage feet</strong>
        <HeldSlot
          id={noteId}
          active={state}
          dataElement="two-stage-note"
          style={STUDIO.type.note}
          states={{
            ready: (
              <>
                Below {atZMm} mm from the external spool (soft {TWO_STAGE_FEED_FAMILY}), the rest
                chained from the AMS — one slice, two jobs, a spool swap between.
              </>
            ),
            waiting: 'Waiting for your printer',
            'feet-slot-external': 'The feet already print from the external spool',
            'feet-not-tpu': 'Offered when the feet print in TPU from the AMS',
          }}
        />
      </span>
      <button
        type="button"
        data-action="toggle-two-stage"
        aria-describedby={noteId}
        aria-pressed={on}
        disabled={disabled}
        onClick={onToggle}
        style={{ ...button('pill', { on, disabled }), flex: '0 0 auto' }}
      >
        {/* `on` also takes the printer's feet tray, so the words can swap with
            nobody clicking: the button keeps the width of the longer one */}
        <HeldLabel
          active={on ? 'on' : 'off'}
          labels={{ off: 'Split at the feet', on: 'Print in one job' }}
        />
      </button>
    </div>
  )
}

type FeetOnlyNote = 'ok' | FeetOnlyUnavailableReason

/** The sentences the feet-only note can say. The kit reason is held only on a
 *  kit — the user's own choice — so a one-piece design does not reserve room for
 *  a sentence it can never show. */
function feetOnlyNotes(kit: boolean): Record<FeetOnlyNote, ReactNode> {
  const stages = TWO_STAGE_VARIANT_COPY['feet-only']
  const notes: Partial<Record<FeetOnlyNote, ReactNode>> = {
    ok: `Stage A ${stages.stageA}; Stage B ${stages.stageB}. Nothing but the feet is TPU on the plate.`,
    'frame-shares-feet-slot': FEET_ONLY_UNAVAILABLE_COPY['frame-shares-feet-slot'],
  }
  if (kit) notes.kit = FEET_ONLY_UNAVAILABLE_COPY.kit
  // off a kit the 'kit' reason never arises (feetOnlyAvailability), so the
  // missing key is never the active one
  return notes as Record<FeetOnlyNote, ReactNode>
}

export function FeetOnlyRow({
  on,
  twoStageReady = true,
  availability,
  kit,
  onChange,
}: {
  on: boolean
  /** two-stage itself can be offered right now. When the printer's feet tray
   *  stops allowing it, the row STAYS and its checkbox waits, disabled — the
   *  card above says why — rather than leaving and moving what is under it. */
  twoStageReady?: boolean
  availability: FeetOnlyAvailability
  /** the design is a module kit (the user's own choice): only then can the
   *  note say why kits are not offered */
  kit: boolean
  onChange: (checked: boolean) => void
}) {
  const ok = availability.ok && twoStageReady
  return (
    <label
      data-element="two-stage-feet-only"
      data-active={on || undefined}
      data-unavailable={
        availability.ok ? (twoStageReady ? undefined : 'two-stage') : availability.reason
      }
      style={{
        ...toggleRow(on),
        alignItems: 'flex-start',
        justifyContent: 'flex-start',
        gap: 8,
        padding: '8px 10px',
        // experimental → amber rather than the accent while it is on
        ...(on && {
          background: STUDIO.color.tone.warn.bg,
          border: `1px solid ${STUDIO.color.tone.warn.bar}`,
        }),
        color: ok ? STUDIO.color.text : STUDIO.color.muted,
        cursor: ok ? 'pointer' : 'default',
        fontSize: 11,
        lineHeight: 1.35,
      }}
    >
      <input
        type="checkbox"
        data-action="toggle-feet-only"
        checked={on}
        disabled={!ok}
        onChange={(e) => onChange(e.target.checked)}
        style={{ marginTop: 2 }}
      />
      <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span>
          <strong>Experimental</strong> — feet-only Stage A: Stage B prints PLA supports around the
          feet
        </span>
        <HeldSlot
          active={availability.ok ? 'ok' : availability.reason}
          dataElement="two-stage-feet-only-note"
          style={STUDIO.type.note}
          states={feetOnlyNotes(kit)}
        />
      </span>
    </label>
  )
}
