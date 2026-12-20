'use client'

// PrintServiceLine — the print section's one line for "can't set up a print yet".
//
// In place of the setup the section used to draw one of three blocks: a
// sentence with a quoted refusal and buttons under it, a loading line, or an
// amber box with a headline, a paragraph, a hint and Try again at the bottom.
// Each was a different height, and each was swapped for the next by the
// printer, not by the user — so the section and everything under it jumped.
//
// Now it is ONE `StatusLine`, the same height in every state, in the same
// place. The long words moved to a `NoticeLayer` behind a Details button at the
// line's end, where it is in every state; Try again sits on its inner side, at
// a fixed width so "Checking…" cannot slide it. The link to Settings rides
// inside the layer, as its action.
//
// `not-configured` is not drawn here: pairing a printer is a form
// (PairPrinterPrompt), not a notice, and the user fills it in.

import { useState } from 'react'
import { NoticeItem, NoticeLayer } from '@/components/studio/NoticeLayer'
import { STATUS_LINE_CHIP, StatusLine } from '@/components/studio/StatusLine'
import { button, STUDIO } from '@/components/studio/theme'
import type { PrintUnavailableReason } from '@/lib/abacus/print/filament-wire'
import type { AbacusPrintPanelState } from './abacus-print-panel-state'
import { UNAVAILABLE_COPY, unavailableStatus } from './printer-status'

/** The roster-read outcomes that leave nothing to print with. */
export type RosterEmptyKind = Extract<
  AbacusPrintPanelState['kind'],
  'external-unprintable' | 'roster-unavailable' | 'ams-empty' | 'no-ams-empty'
>

export type PrintServiceLineState =
  | { kind: 'loading' }
  | {
      kind: 'unavailable'
      reason: Exclude<PrintUnavailableReason, 'not-configured'>
      /** the service's own words, for a refusal */
      detail?: string | null
    }
  | { kind: 'roster-empty'; degrade: RosterEmptyKind }

const LINE_CHIP = STATUS_LINE_CHIP

function rosterHeadline(degrade: RosterEmptyKind): string {
  return degrade === 'external-unprintable'
    ? 'Loaded filament not recognized'
    : 'No loaded filament to print with'
}

function rosterParagraph(degrade: RosterEmptyKind): string {
  switch (degrade) {
    case 'external-unprintable':
      return 'A spool is loaded on the external holder, but the printer couldn’t identify its material, so one-click print can’t choose settings for it.'
    case 'roster-unavailable':
      return 'The live filament roster isn’t available right now, so the studio is previewing your designed colors instead of the real spools.'
    case 'ams-empty':
      return 'The printer is connected, but its AMS reports no loaded spools. One-click print maps your designed colors onto the filaments that are actually loaded, so it needs at least one.'
    default:
      return 'The printer is connected, but nothing is loaded — no AMS, and the external spool holder is empty. Load a spool and press Try again.'
  }
}

export function PrintServiceLine({
  state,
  fetching = false,
  kit = false,
  onRetry,
}: {
  state: PrintServiceLineState
  /** a read is in flight: Try again reads "Checking…" and waits */
  fetching?: boolean
  /** the design is a module kit — the Files section offers the kit, not the 3MF */
  kit?: boolean
  onRetry: () => void
}) {
  const [open, setOpen] = useState(false)

  if (state.kind === 'loading') {
    // Deliberately its own neutral state, never the amber "nothing loaded":
    // still asking and asked-with-nothing-loaded are different, and only the
    // latter is actionable. Nothing to retry while a read is running.
    return (
      <StatusLine tone="busy" dataElement="print-service-loading">
        Reading your printer’s loaded filaments…
      </StatusLine>
    )
  }

  const unavailable = state.kind === 'unavailable' ? state.reason : null
  const words = unavailable !== null ? unavailableStatus(unavailable) : null
  const tone = words?.tone ?? 'warn'
  // Transient reads (unreachable) and unexpected faults (error) are worth
  // retrying in place; a refusal is an answer (the same design gets it again),
  // and credentials or a missing printer are fixed elsewhere. An empty roster
  // is retried after loading a spool.
  const retry =
    state.kind === 'roster-empty' || unavailable === 'unreachable' || unavailable === 'error'
  // A dead or ambiguous connection is fixed in Settings › Printing, never by
  // re-pairing here (that would make a second connection).
  const manage = unavailable === 'unauthorized' || unavailable === 'error'
  const file = kit ? '⬇ Module print kit (.zip)' : '⬇ 3MF'
  // only the empty roster's retry waits on the read (as it always did)
  const checking = state.kind === 'roster-empty' && fetching

  const details = (
    <NoticeLayer
      open={open}
      onOpenChange={setOpen}
      side="bottom"
      align="end"
      dataElement="print-service-details"
      trigger={
        <button
          type="button"
          data-action="print-service-details"
          aria-expanded={open}
          style={{ ...button('chip'), ...LINE_CHIP }}
        >
          Details
        </button>
      }
    >
      {state.kind === 'unavailable' ? (
        <NoticeItem
          tone={tone}
          dataElement="print-service-unavailable-detail"
          actions={
            manage ? (
              <a
                data-action="manage-print-connections"
                href="/settings?tab=printing"
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: STUDIO.color.accentText,
                  textDecoration: 'underline',
                }}
              >
                Manage printers in Settings →
              </a>
            ) : undefined
          }
        >
          {UNAVAILABLE_COPY[state.reason]}
          {state.reason === 'refused' && state.detail && (
            // The service's own words, marked as a quotation so it reads as the
            // printer talking rather than as our copy.
            <div
              data-element="print-plan-refusal-detail"
              style={{ marginTop: 6, fontStyle: 'italic', color: STUDIO.color.text2 }}
            >
              “{state.detail}”
            </div>
          )}
        </NoticeItem>
      ) : (
        <NoticeItem
          tone="warn"
          dataElement="print-roster-empty-detail"
          title={rosterHeadline(state.degrade)}
        >
          <div>{rosterParagraph(state.degrade)}</div>
          <div style={{ ...STUDIO.type.note, color: 'inherit', opacity: 0.85, marginTop: 6 }}>
            {state.degrade === 'external-unprintable' ? (
              <>
                Reload a recognized filament, or use <strong>{file}</strong> above and pick the
                material yourself.
              </>
            ) : (
              <>
                Use <strong>{file}</strong> above to slice it yourself, or load filament and press
                Try again.
              </>
            )}
          </div>
        </NoticeItem>
      )}
    </NoticeLayer>
  )

  // Details is in every state, so it takes the line's end and never moves. Try
  // again comes and goes with the reason, on its inner side, where its coming
  // and going shifts no other control.
  const action = (
    <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
      {retry && (
        <button
          type="button"
          data-action="retry-print-service"
          onClick={onRetry}
          disabled={checking}
          style={{
            ...button('chip', { disabled: checking }),
            ...LINE_CHIP,
            // the label swaps to "Checking…": hold one width for both
            minWidth: 78,
            cursor: checking ? 'progress' : 'pointer',
          }}
        >
          {checking ? 'Checking…' : 'Try again'}
        </button>
      )}
      {details}
    </span>
  )

  if (state.kind === 'unavailable') {
    return (
      <StatusLine
        tone={tone}
        title={words?.title}
        dataElement="print-service-unavailable"
        dataAttrs={{ 'data-unavailable': state.reason }}
        action={action}
      >
        {words?.text}
      </StatusLine>
    )
  }

  return (
    <StatusLine
      tone="warn"
      dataElement="print-roster-empty"
      dataAttrs={{ 'data-degrade': state.degrade }}
      action={action}
    >
      {rosterHeadline(state.degrade)}
    </StatusLine>
  )
}
