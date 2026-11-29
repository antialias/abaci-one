'use client'

/**
 * The one offer on the collapsed dialog (practice-kinds A28.6, A28.11
 * `OfferCard`, pictures 1 and 6): a kind that is ready (C10–C12: Add to plan
 * · Not yet) or a part that looks mastered (C14–C16: Remove from plan ·
 * Keep). The app only offers; each button is a grown-up's tap.
 */

import { useTheme } from '@/contexts/ThemeContext'
import type { KindOffer, Offer } from '@/lib/curriculum/plan/offers'
import { css } from '../../../../styled-system/css'
import { firstSentence, lowerFirst } from './plan-view'

export interface OfferCardProps {
  offer: Offer
  kind: KindOffer
  /** Add to plan (ready) or Remove from plan (mastered) */
  onAccept: () => void
  /** Not yet (ready) or Keep (mastered) */
  onPutAway: () => void
}

export function OfferCard({ offer, kind, onAccept, onPutAway }: OfferCardProps) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const ready = offer.type === 'ready'
  const title = ready ? `${kind.name} is ready` : `${kind.name} looks mastered`
  const body = ready
    ? `A new kind of practice: ${lowerFirst(firstSentence(kind.sentence))}`
    : 'At the top level for three sessions in a row.'

  return (
    <section
      data-element="offer-card"
      data-offer={offer.type}
      data-part={offer.key}
      className={css({
        padding: '1rem',
        borderRadius: '12px',
        border: '1px solid',
        bg: isDark ? 'green.900' : 'green.50',
        borderColor: isDark ? 'green.700' : 'green.300',
      })}
    >
      <div
        data-element="offer-title"
        className={css({
          display: 'flex',
          alignItems: 'center',
          gap: '0.625rem',
          fontSize: '1.125rem',
          fontWeight: '600',
          color: isDark ? 'green.200' : 'green.800',
        })}
      >
        <span aria-hidden="true">{kind.emoji}</span>
        <span>{title}</span>
      </div>
      <p
        data-element="offer-body"
        className={css({
          marginTop: '0.625rem',
          fontSize: '0.8125rem',
          lineHeight: 1.45,
          color: isDark ? 'gray.300' : 'gray.600',
        })}
      >
        {body}
      </p>
      <div
        className={css({
          display: 'flex',
          alignItems: 'center',
          gap: '1.5rem',
          marginTop: '0.875rem',
        })}
      >
        <button
          type="button"
          data-action="offer-accept"
          onClick={onAccept}
          className={css({
            padding: '0.5rem 1rem',
            borderRadius: '8px',
            border: 'none',
            bg: 'green.600',
            color: 'white',
            fontSize: '0.9375rem',
            fontWeight: '600',
            cursor: 'pointer',
            _hover: { bg: 'green.700' },
          })}
        >
          {ready ? 'Add to plan' : 'Remove from plan'}
        </button>
        <button
          type="button"
          data-action="offer-put-away"
          onClick={onPutAway}
          className={css({
            padding: '0.5rem 0.5rem',
            border: 'none',
            background: 'none',
            fontSize: '0.9375rem',
            fontWeight: '500',
            color: isDark ? 'gray.400' : 'gray.500',
            cursor: 'pointer',
          })}
        >
          {ready ? 'Not yet' : 'Keep'}
        </button>
      </div>
    </section>
  )
}
