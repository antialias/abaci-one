'use client'

/**
 * The last tile of the settings strip (practice-kinds A28.11 `AddTile`, C7):
 * `+` over `Add`, dashed; blue while its list is open.
 */

import { useTheme } from '@/contexts/ThemeContext'
import { css } from '../../../../styled-system/css'

export const ADD_TILE_PX = 32

export function AddTile({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const muted = isDark ? '#9ca3af' : '#9ca3af'
  const blue = isDark ? '#60a5fa' : '#3b82f6'
  return (
    <button
      type="button"
      data-action="add-part"
      data-element="add-tile"
      aria-expanded={open}
      onClick={onToggle}
      className={css({
        flex: `0 0 ${ADD_TILE_PX}px`,
        width: `${ADD_TILE_PX}px`,
        minHeight: '5.25rem',
        alignSelf: 'stretch',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '0.125rem',
        padding: 0,
        borderRadius: '10px',
        border: '2px dashed',
        background: 'none',
        cursor: 'pointer',
        transition: 'border-color 0.15s ease, color 0.15s ease',
      })}
      style={{
        borderColor: open ? blue : isDark ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.12)',
        color: open ? blue : muted,
      }}
    >
      <span className={css({ fontSize: '1.375rem', lineHeight: 1, fontWeight: '300' })}>+</span>
      <span className={css({ fontSize: '0.6875rem', lineHeight: 1.2 })}>Add</span>
    </button>
  )
}
