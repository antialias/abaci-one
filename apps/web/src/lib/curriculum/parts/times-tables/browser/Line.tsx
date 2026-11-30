'use client'

/**
 * A times-table line, `3 × 4 = ▢`, with the answer box the other keypad
 * kinds use (their border and fill for right and wrong). The item, the
 * watcher and the cards draw it, at their sizes.
 */

import type { TryResult } from '@/components/practice/session/useTryLifecycle'
import { css } from '../../../../../../styled-system/css'
import type { TimesTablesFact } from '../content'

/** Read by a screen reader, not drawn */
const SPOKEN = css({
  position: 'absolute',
  width: '1px',
  height: '1px',
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
})

export type LineSize = 'item' | 'watch' | 'card' | 'compact'

// Each size a class of its own, written out so Panda extracts it (a value
// looked up at run time gets no class)
const FONT: Record<LineSize, string> = {
  item: css({ fontSize: { base: '2.75rem', md: '3.5rem' } }),
  watch: css({ fontSize: { base: '2rem', md: '2.5rem' } }),
  card: css({ fontSize: '1.5rem' }),
  compact: css({ fontSize: '0.875rem' }),
}

export function TimesTablesLine({
  fact,
  answer,
  verdict,
  focused = false,
  isDark,
  size,
}: {
  fact: TimesTablesFact
  /** What the box holds: the digits typed, or nothing */
  answer: string
  verdict: TryResult | undefined
  focused?: boolean
  isDark: boolean
  size: LineSize
}) {
  const border =
    verdict === 'correct'
      ? isDark
        ? 'green.400'
        : 'green.500'
      : verdict === 'incorrect'
        ? isDark
          ? 'red.400'
          : 'red.500'
        : focused
          ? 'blue.400'
          : isDark
            ? 'gray.600'
            : 'gray.300'
  const small = size === 'compact'
  // Read aloud as words: the item names the line and its box apart (the box
  // a read-only field holding the digits); a card reads the whole line
  const live = size === 'item'
  const name = `${fact.a} times ${fact.b}${!live && answer ? ` equals ${answer}` : ''}`
  return (
    <div
      data-element="times-tables-line"
      data-a={fact.a}
      data-b={fact.b}
      className={`${FONT[size]} ${css({
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: small ? '0.2em' : '0.35em',
        fontWeight: 'bold',
        lineHeight: 1.1,
        fontVariantNumeric: 'tabular-nums',
        color: isDark ? 'gray.100' : 'gray.900',
        whiteSpace: 'nowrap',
      })}`}
    >
      {/* What a screen reader reads in place of the glyphs */}
      <span data-element="times-tables-spoken" className={SPOKEN}>
        {name}
      </span>
      <span aria-hidden="true">{fact.a}</span>
      <span aria-hidden="true">×</span>
      <span aria-hidden="true">{fact.b}</span>
      <span aria-hidden="true">=</span>
      <span
        data-element="times-tables-answer"
        {...(live
          ? { role: 'textbox', 'aria-readonly': true, 'aria-label': 'Answer' }
          : { 'aria-hidden': true })}
        data-verdict={verdict ?? 'none'}
        className={css({
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          minWidth: small ? '1.6em' : '1.55em',
          minHeight: small ? '1.3em' : '1.45em',
          padding: small ? '0 0.15em' : '0 0.2em',
          borderRadius: small ? '4px' : '16px',
          border: small ? '1px solid' : '3px solid',
          borderColor: border,
          backgroundColor:
            verdict === 'correct'
              ? isDark
                ? 'green.900'
                : 'green.50'
              : verdict === 'incorrect'
                ? isDark
                  ? 'red.900'
                  : 'red.50'
                : isDark
                  ? 'gray.900'
                  : 'white',
        })}
      >
        {answer || ' '}
      </span>
    </div>
  )
}
