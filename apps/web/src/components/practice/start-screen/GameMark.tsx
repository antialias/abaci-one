'use client'

/**
 * The mark between two parts of the settings strip (practice-kinds A28.11
 * `GameMark`): `🎮` at full strength when a game follows the part, faint (30 %)
 * when none does; a tap turns the game after that part on or off. Hidden
 * when game breaks are off.
 */

import { css } from '../../../../styled-system/css'

export const GAME_MARK_PX = 24

export interface GameMarkProps {
  /** The part the game follows */
  name: string
  on: boolean
  onToggle: () => void
}

export function GameMark({ name, on, onToggle }: GameMarkProps) {
  return (
    <button
      type="button"
      data-element="game-mark"
      data-on={on}
      aria-label={`Game after ${name}: ${on ? 'on' : 'off'}`}
      aria-pressed={on}
      onClick={onToggle}
      className={css({
        flex: `0 0 ${GAME_MARK_PX}px`,
        width: `${GAME_MARK_PX}px`,
        height: '2.5rem',
        alignSelf: 'center',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 0,
        border: 'none',
        background: 'none',
        cursor: 'pointer',
        fontSize: '1.125rem',
        lineHeight: 1,
        borderRadius: '6px',
        transition: 'opacity 0.15s ease',
        _focusVisible: { outline: '2px solid', outlineColor: 'blue.400' },
      })}
      style={{ opacity: on ? 1 : 0.3 }}
    >
      🎮
    </button>
  )
}
