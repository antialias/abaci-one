'use client'

/**
 * The card a part's panel and the add list open in (practice-kinds A28.11,
 * pictures 3–5): white, under the strip, with a caret pointing up at the tile
 * that opened it.
 */

import type { ReactNode } from 'react'
import { useTheme } from '@/contexts/ThemeContext'
import { css } from '../../../../styled-system/css'

export function PanelCard({
  caretX,
  children,
  element,
}: {
  /** The caret's centre, in px from the card's left edge; null hides it */
  caretX: number | null
  children: ReactNode
  element: string
}) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const bg = isDark ? '#1f2937' : '#ffffff'
  const border = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.1)'
  return (
    <div
      data-element={element}
      className={css({
        position: 'relative',
        marginTop: '12px',
        borderRadius: '12px',
        border: '1px solid',
        padding: '0.875rem 0.75rem',
        boxShadow: '0 2px 8px rgba(0,0,0,0.06)',
        '@media (max-width: 480px), (max-height: 700px)': {
          padding: '0.75rem',
        },
      })}
      style={{ backgroundColor: bg, borderColor: border }}
    >
      {caretX !== null && (
        <span
          aria-hidden="true"
          data-element="panel-caret"
          className={css({
            position: 'absolute',
            top: '-7px',
            width: '12px',
            height: '12px',
            transform: 'rotate(45deg)',
            borderTop: '1px solid',
            borderLeft: '1px solid',
          })}
          style={{ left: caretX - 6, backgroundColor: bg, borderColor: border }}
        />
      )}
      {children}
    </div>
  )
}

/** A section label inside a panel: `TIME`, `ABACUS`, `LEVEL 3 OF 9` */
export function PanelLabel({ children }: { children: ReactNode }) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  return (
    <div
      data-element="panel-label"
      className={css({
        fontSize: '0.6875rem',
        fontWeight: '600',
        textTransform: 'uppercase',
        letterSpacing: '0.05em',
        color: isDark ? 'gray.500' : 'gray.400',
      })}
    >
      {children}
    </div>
  )
}
