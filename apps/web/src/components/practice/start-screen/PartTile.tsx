'use client'

/**
 * One part of the settings strip (practice-kinds A28.11 `PartTile`, C4, C5,
 * C31, C32): `×`, the emoji, the name and its minutes; dimmed with why when it
 * sits out; a blue ring while its panel is open. Its width follows its
 * minutes: `flex: <minutes> 1 0`, at least 54 px, at most 16 px a minute
 * (A30; the strip sets it). Its content never widens it.
 */

import { useTheme } from '@/contexts/ThemeContext'
import { css } from '../../../../styled-system/css'
import { type PartView, tileMinutes } from './plan-view'

export const TILE_MIN_PX = 54
export const TILE_PX_PER_MINUTE = 16

/** The widest a tile of these minutes may grow */
export function tileMaxPx(minutes: number): number {
  return Math.max(TILE_MIN_PX, minutes * TILE_PX_PER_MINUTE)
}

export interface PartTileProps {
  view: PartView
  selected: boolean
  /** The `×`; absent on a sole part */
  onRemove?: () => void
  onSelect: () => void
}

export function PartTile({ view, selected, onRemove, onSelect }: PartTileProps) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const sitting = view.sitsOut !== null
  const green = isDark ? '#22c55e' : '#16a34a'

  return (
    <div
      data-element="part-tile"
      data-part={view.key}
      data-selected={selected}
      data-sitting-out={sitting || undefined}
      className={css({ position: 'relative', flex: '1 1 0', minWidth: 0 })}
    >
      <button
        type="button"
        data-action="select-part"
        aria-expanded={selected}
        onClick={onSelect}
        className={css({
          width: '100%',
          minHeight: '5.25rem',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '0.125rem',
          padding: '1.25rem 0 0.5rem',
          minWidth: 0,
          overflow: 'hidden',
          borderRadius: '10px',
          border: '2px solid',
          cursor: 'pointer',
          textAlign: 'center',
          transition: 'border-color 0.15s ease, background-color 0.15s ease',
        })}
        style={{
          backgroundColor: selected
            ? isDark
              ? 'rgba(59, 130, 246, 0.15)'
              : 'rgba(59, 130, 246, 0.06)'
            : isDark
              ? 'rgba(34, 197, 94, 0.12)'
              : 'rgba(22, 163, 74, 0.08)',
          borderColor: selected
            ? isDark
              ? '#60a5fa'
              : '#3b82f6'
            : isDark
              ? 'rgba(34, 197, 94, 0.25)'
              : 'rgba(22, 163, 74, 0.15)',
          opacity: sitting ? 0.45 : 1,
        }}
      >
        <span
          data-element="part-emoji"
          className={css({ fontSize: '1.5rem', lineHeight: 1, marginBottom: '0.25rem' })}
        >
          {view.emoji}
        </span>
        <span
          data-element="part-name"
          className={css({
            fontSize: '11px',
            fontWeight: '500',
            lineHeight: 1.2,
            maxWidth: '100%',
            minWidth: 0,
            overflowWrap: 'normal',
            wordBreak: 'keep-all',
            // Three lines: a long name on a short part's narrow tile ("Friends
            // of 5 and 10" at 2 minutes) reads whole instead of cut at two
            lineClamp: '3',
            color: isDark ? 'gray.200' : 'gray.800',
          })}
        >
          {view.name}
        </span>
        <span
          data-element="part-minutes"
          className={css({
            fontSize: '11px',
            fontWeight: '600',
            lineHeight: 1.3,
            maxWidth: '100%',
            minWidth: 0,
            overflow: 'hidden',
            whiteSpace: 'nowrap',
          })}
          style={{ color: sitting ? (isDark ? '#9ca3af' : '#6b7280') : green }}
        >
          {sitting ? view.sitsOut : `${tileMinutes(view)} min`}
        </span>
      </button>
      {onRemove && (
        <button
          type="button"
          data-action="remove-part"
          aria-label={`Remove ${view.name}`}
          onClick={onRemove}
          className={css({
            position: 'absolute',
            top: '5px',
            left: '5px',
            width: '20px',
            height: '20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 0,
            border: 'none',
            borderRadius: '50%',
            fontSize: '0.8125rem',
            fontWeight: 'bold',
            lineHeight: 1,
            cursor: 'pointer',
          })}
          style={{
            backgroundColor: isDark ? 'rgba(248, 113, 113, 0.15)' : 'rgba(220, 38, 38, 0.1)',
            color: isDark ? '#f87171' : '#dc2626',
          }}
        >
          ×
        </button>
      )}
    </div>
  )
}
