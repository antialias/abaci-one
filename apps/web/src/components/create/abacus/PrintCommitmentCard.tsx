import type { ReactNode } from 'react'
import { HeldSlot } from '@/components/studio/HeldSlot'
import { CARD, STUDIO } from '@/components/studio/theme'
import {
  COMMITMENT_LABELS,
  COMMITMENT_ORDER,
  type CommitmentLine,
  type CommitmentSummary,
} from './abacus-commitment'

/**
 * A row's note. One the printer can turn on or off by itself (`held`) sits in a
 * `HeldSlot` that keeps room for the tallest of those notes whether one shows or
 * not; a note that follows only the user's choices is drawn as it comes.
 */
function CommitmentNote({ line }: { line: CommitmentLine }) {
  const held = line.held ?? []
  if (held.length === 0) {
    return line.note ? (
      <div data-element="print-commitment-note" style={STUDIO.type.note}>
        {line.note}
      </div>
    ) : null
  }
  const states: Record<string, ReactNode> = {
    shown: line.note ? <div data-element="print-commitment-note">{line.note}</div> : null,
  }
  held.forEach((text, i) => {
    states[`held-${i}`] = text
  })
  return (
    <HeldSlot
      active="shown"
      states={states}
      dataElement="print-commitment-note-slot"
      style={STUDIO.type.note}
    />
  )
}

export function PrintCommitmentCard({
  summary,
  plate,
  heading = 'What you’ll print',
}: {
  summary: CommitmentSummary
  plate?: ReactNode
  heading?: string
}) {
  return (
    <section data-element="print-commitment-card" aria-label={heading} style={CARD}>
      <div style={{ ...STUDIO.type.eyebrow, marginBottom: 10 }}>{heading}</div>
      <dl
        style={{
          display: 'grid',
          gridTemplateColumns: '64px 1fr',
          rowGap: STUDIO.space.card,
          columnGap: 10,
          margin: 0,
        }}
      >
        {COMMITMENT_ORDER.map((key) => (
          <div
            key={key}
            data-element="print-commitment-line"
            data-line={key}
            style={{ display: 'contents' }}
          >
            <dt style={STUDIO.type.note}>{COMMITMENT_LABELS[key]}</dt>
            <dd style={{ ...STUDIO.type.value, margin: 0, lineHeight: 1.4 }}>
              {summary[key].value}
              <CommitmentNote line={summary[key]} />
            </dd>
            {key === 'pieces' && plate && (
              <div data-element="print-commitment-plate" style={{ gridColumn: '1 / -1' }}>
                {plate}
              </div>
            )}
          </div>
        ))}
      </dl>
    </section>
  )
}
