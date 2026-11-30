'use client'

/**
 * A kind's place on its ladder, in its part's panel (practice-kinds A28.8,
 * A28.11 `LevelPanel`, C50): `LEVEL n OF m`, Easier and Harder, the level's
 * label, and how it moves on. Drawn by `PartPanel` for a part whose offer has
 * a level (K7 brings the first); Easier and Harder are a grown-up's taps.
 */

import { useTheme } from '@/contexts/ThemeContext'
import type { AbacusRods } from '@/lib/curriculum/parts/kind'
import { css } from '../../../../styled-system/css'
import { PanelLabel } from './PanelCard'
import { RodsLine, type RodsLineKid } from './RodsLine'

/** The kid whose start screen this is */
export type LevelPanelKid = RodsLineKid

export interface LevelPanelProps {
  level: number
  of: number
  label: string
  /**
   * A line under the label from the kind (`LevelInfo.note`): why the ladder
   * stops where it does (multiply-divide §3.4); absent draws none
   */
  note?: string
  /** The highest level Harder may set, when below `of` (`LevelInfo.max`); absent = `of` */
  max?: number
  /**
   * The rods the ladder was worked out on (`LevelInfo.rods`): a line naming
   * them, with a grown-up's control to set them; absent (or no `kid`) draws none
   */
  rods?: AbacusRods
  /** The kid, for the rods line's name and its save */
  kid?: LevelPanelKid
  /** Easier (−1) or Harder (+1); the button is disabled at the ends of the ladder */
  onNudge: (direction: 1 | -1) => void
}

export function LevelPanel({ level, of, label, note, max, rods, kid, onNudge }: LevelPanelProps) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const button = css({
    minWidth: '6rem',
    padding: '0.5rem 1rem',
    borderRadius: '8px',
    border: '1px solid',
    fontSize: '0.875rem',
    cursor: 'pointer',
    _disabled: { opacity: 0.4, cursor: 'not-allowed' },
  })
  const buttonStyle = {
    backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#ffffff',
    borderColor: isDark ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.15)',
    color: isDark ? '#e5e7eb' : '#374151',
  }
  return (
    <div
      data-element="level-panel"
      className={css({ display: 'flex', flexDirection: 'column', gap: '0.5rem' })}
    >
      <PanelLabel>{`Level ${level} of ${of}`}</PanelLabel>
      <div className={css({ display: 'flex', gap: '0.5rem' })}>
        <button
          type="button"
          data-action="level-easier"
          disabled={level <= 1}
          onClick={() => onNudge(-1)}
          className={button}
          style={buttonStyle}
        >
          Easier
        </button>
        <button
          type="button"
          data-action="level-harder"
          disabled={level >= (max ?? of)}
          onClick={() => onNudge(1)}
          className={button}
          style={buttonStyle}
        >
          Harder
        </button>
      </div>
      <div
        data-element="level-label"
        className={css({ fontSize: '0.9375rem', fontWeight: '500' })}
        style={{ color: isDark ? '#e5e7eb' : '#1f2937' }}
      >
        {label}
      </div>
      {/* A kind's note is its whole account of how the level moves, in place
          of the fixed line; a kind with none keeps the fixed line */}
      {note ? (
        <div
          data-element="level-cap-note"
          className={css({ fontSize: '0.8125rem' })}
          style={{ color: isDark ? '#9ca3af' : '#6b7280' }}
        >
          {note}
        </div>
      ) : (
        <div
          data-element="level-note"
          className={css({ fontSize: '0.8125rem' })}
          style={{ color: isDark ? '#9ca3af' : '#6b7280' }}
        >
          Moves up by itself after 9 right out of 10.
        </div>
      )}
      {rods && kid && <RodsLine rods={rods} kid={kid} />}
    </div>
  )
}
