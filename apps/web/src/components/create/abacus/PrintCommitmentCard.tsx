import type { ReactNode } from 'react'
import { HeldSlot } from '@/components/studio/HeldSlot'
import { CARD, STUDIO } from '@/components/studio/theme'
import {
  COMMITMENT_LABELS,
  COMMITMENT_ORDER,
  type CommitmentFace,
  type CommitmentLine,
  type CommitmentSummary,
} from './abacus-commitment'

/** One face of a row: its value, with its note under it. */
function Face({ face }: { face: CommitmentFace }) {
  return (
    <>
      {face.value}
      {face.note && (
        <div data-element="print-commitment-note" style={STUDIO.type.note}>
          {face.note}
        </div>
      )}
    </>
  )
}

/**
 * What a row says. A row the printer can change by itself (`heldAs`) sits in a
 * `HeldSlot` with every face it can come to show: the slot is as tall as the
 * tallest of them, so a swap moves nothing under it. A row that follows only
 * the user's choices is drawn as it comes.
 */
function CommitmentValue({ line }: { line: CommitmentLine }) {
  const held = line.heldAs ?? []
  if (held.length === 0) return <Face face={line} />
  const states: Record<string, ReactNode> = { shown: <Face face={line} /> }
  held.forEach((face, i) => {
    states[`held-${i}`] = <Face face={face} />
  })
  return <HeldSlot active="shown" states={states} dataElement="print-commitment-held" />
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
              <CommitmentValue line={summary[key]} />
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
