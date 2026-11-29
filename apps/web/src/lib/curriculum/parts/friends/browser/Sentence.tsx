'use client'

/**
 * A friends sentence, `3 + ▢ = 5`, with the gap as the answer cell the other
 * kinds use (their border and fill for right and wrong). The item, the
 * watcher and the cards draw it, at their sizes.
 */

import type { TryResult } from '@/components/practice/session/useTryLifecycle'
import { css } from '../../../../../../styled-system/css'
import type { FriendsFact } from '../content'

export type SentenceSize = 'item' | 'watch' | 'card' | 'compact'

// Each size a class of its own, written out so Panda extracts it (a value
// looked up at run time gets no class)
const FONT: Record<SentenceSize, string> = {
  item: css({ fontSize: { base: '2.75rem', md: '3.5rem' } }),
  watch: css({ fontSize: { base: '2rem', md: '2.5rem' } }),
  card: css({ fontSize: '1.5rem' }),
  compact: css({ fontSize: '0.875rem' }),
}

export function FriendsSentence({
  fact,
  gap,
  verdict,
  focused = false,
  isDark,
  size,
}: {
  fact: FriendsFact
  /** What the gap holds: a digit, or nothing */
  gap: string
  verdict: TryResult | undefined
  focused?: boolean
  isDark: boolean
  size: SentenceSize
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
  return (
    <div
      data-element="friends-sentence"
      data-target={fact.target}
      data-shown={fact.shown}
      className={`${FONT[size]} ${css({
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: small ? '0.2em' : '0.35em',
        fontFamily: 'monospace',
        fontWeight: 'bold',
        lineHeight: 1.1,
        color: isDark ? 'gray.100' : 'gray.900',
        whiteSpace: 'nowrap',
      })}`}
    >
      <span>{fact.shown}</span>
      <span>+</span>
      <span
        data-element="friends-answer"
        data-verdict={verdict ?? 'none'}
        className={css({
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          minWidth: '1.4em',
          minHeight: '1.3em',
          padding: small ? '0 0.15em' : '0 0.2em',
          borderRadius: small ? '4px' : '12px',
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
                  : 'gray.50',
        })}
      >
        {gap || ' '}
      </span>
      <span>=</span>
      <span>{fact.target}</span>
    </div>
  )
}
