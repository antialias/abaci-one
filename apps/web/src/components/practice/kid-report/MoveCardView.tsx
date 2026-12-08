'use client'

/**
 * A move's card behind "Show me how" (A56, A58; the owner's sketch
 * `moves/move-cards.html`): the family, the move's plain name, a sum to try,
 * the abacus at the start and after each step with its caption, what is
 * happening, and what to say. The words are the card's own (`cards.ts`).
 */

import { AbacusStatic, useAbacusDisplay } from '@soroban/abacus-react'
import { Fragment } from 'react'
import type { MoveCard } from '@/lib/curriculum/kid-report/cards'
import { css } from '../../../../styled-system/css'

/** Rods to draw: enough for the card's biggest value, at least two */
export function rodsFor(values: readonly number[]): number {
  return Math.max(2, ...values.map((v) => String(Math.abs(v)).length))
}

/** The static abacus at one value, as the app draws a still abacus */
export function CardAbacus({
  value,
  columns,
  scale = 0.6,
}: {
  value: number
  columns: number
  scale?: number
}) {
  const { config } = useAbacusDisplay()
  return (
    <AbacusStatic
      value={value}
      columns={columns}
      beadShape={config.beadShape === 'custom' ? 'diamond' : config.beadShape}
      colorScheme={config.colorScheme}
      hideInactiveBeads={false}
      showNumbers={false}
      scaleFactor={scale}
    />
  )
}

const arrow = css({
  color: '#98a2b3',
  fontSize: '18px',
  alignSelf: 'center',
  paddingBottom: '22px',
})

export function MoveCardView({ card }: { card: MoveCard }) {
  const columns = rodsFor(card.values)
  return (
    <div
      data-component="move-card"
      className={css({
        background: '#fff',
        color: '#1d2330',
        borderRadius: '16px',
        border: '1px solid #e6e2d9',
        padding: '16px',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
      })}
    >
      <span
        data-element="move-family"
        className={css({
          alignSelf: 'flex-start',
          background: '#fde9c4',
          color: '#8a5a00',
          borderRadius: '999px',
          padding: '3px 10px',
          fontSize: '12.5px',
          fontWeight: 700,
        })}
      >
        {card.family.split(':')[0]}
      </span>
      <h4 className={css({ fontSize: '18px', fontWeight: 700, margin: 0 })}>{card.name}</h4>
      <p className={css({ margin: 0, color: '#667085', fontSize: '15px' })}>
        A sum to try: <b className={css({ color: '#1d2330' })}>{card.sum}</b>
      </p>
      <div
        data-element="move-steps"
        className={css({ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'flex-start' })}
      >
        {card.values.map((v, i) => (
          <Fragment key={`${i}:${v}`}>
            {i > 0 && <span className={arrow}>→</span>}
            <figure
              className={css({
                margin: 0,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '4px',
              })}
            >
              <CardAbacus value={v} columns={columns} />
              <figcaption className={css({ fontSize: '12.5px', color: '#667085' })}>
                {card.captions[i]}
              </figcaption>
            </figure>
          </Fragment>
        ))}
      </div>
      <p className={css({ margin: 0, fontSize: '15px', lineHeight: 1.45 })}>{card.what}</p>
      <div
        className={css({
          background: '#eef5ec',
          borderLeft: '3px solid #2e7d4f',
          borderRadius: '8px',
          padding: '8px 12px',
        })}
      >
        <div className={css({ fontSize: '12px', fontWeight: 700, color: '#2e7d4f' })}>Say</div>
        <div className={css({ fontSize: '16px' })}>{card.say}</div>
      </div>
    </div>
  )
}
