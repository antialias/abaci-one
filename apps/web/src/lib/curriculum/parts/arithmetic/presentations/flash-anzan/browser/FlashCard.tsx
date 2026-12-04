'use client'

/**
 * What Flash draws on arithmetic's card (K8): one term, large and centred
 * (a subtracted term with its minus sign), or the blank card between terms;
 * and the answer box, as Read the abacus's (the paced presentations' one). The kid's screen and the
 * grown-up's live view draw the same.
 */

import { css } from '../../../../../../../../styled-system/css'
import { PacedAnswerBox, type PacedAnswerBoxProps } from '../../paced/browser/AnswerBox'

/** A term as the card shows it: `−` before a subtracted one, as the vertical problem writes it */
export function formatFlashTerm(term: number): string {
  return term < 0 ? `−${Math.abs(term)}` : String(term)
}

export function FlashTerm({
  term,
  index,
  isDark,
}: {
  /** null = the blank card (the lead-in, or between terms) */
  term: number | null
  index: number | null
  isDark: boolean
}) {
  return (
    <div
      data-element={term === null ? 'flash-blank' : 'flash-term'}
      data-index={index ?? undefined}
      className={css({
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        minWidth: '5ch',
        // As large as the card allows (input step 3: cqw/cqh are the card's
        // room; the grown-up's view, with no size container, takes the cap)
        minHeight: '1.3em',
        fontFamily: 'monospace',
        fontSize: 'clamp(2.5rem, min(34cqh, calc(100cqw / 3.2)), 7rem)',
        fontWeight: 'bold',
        lineHeight: 1,
        color: term !== null && term < 0 ? (isDark ? 'red.400' : 'red.600') : undefined,
      })}
    >
      {term === null ? ' ' : formatFlashTerm(term)}
    </div>
  )
}

/** The digits typed, as Read the abacus's answer box shows them (the paced presentations' one box) */
export function FlashAnswerBox(props: Omit<PacedAnswerBoxProps, 'element'>) {
  return <PacedAnswerBox {...props} element="flash-answer" />
}
