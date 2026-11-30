'use client'

/**
 * A kind's place on its ladder, in its part's panel (practice-kinds A28.8,
 * A28.11 `LevelPanel`, C50): `LEVEL n OF m`, Easier and Harder, the level's
 * label, and how it moves on. Drawn by `PartPanel` for a part whose offer has
 * a level (K7 brings the first); Easier and Harder are a grown-up's taps.
 */

import { useState } from 'react'
import { useTheme } from '@/contexts/ThemeContext'
import { useSetPlayerAbacusColumns } from '@/hooks/usePlayerAbacusIdentity'
import { canStartSessionFor, usePlayerAccess } from '@/hooks/usePlayerAccess'
import type { AbacusRods } from '@/lib/curriculum/parts/kind'
import { css } from '../../../../styled-system/css'
import { PanelLabel } from './PanelCard'

/** The identity record's own range of rods */
const MIN_RODS = 1
const MAX_RODS = 21

/** The kid whose start screen this is */
export interface LevelPanelKid {
  id: string
  name: string
}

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

/** The level panel's buttons: Easier and Harder, and the rods line's */
function useButtonLook() {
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
  return { isDark, button, buttonStyle }
}

export function LevelPanel({ level, of, label, note, max, rods, kid, onNudge }: LevelPanelProps) {
  const { isDark, button, buttonStyle } = useButtonLook()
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

const rodsWord = (count: number) => (count === 1 ? '1 rod' : `${count} rods`)

/**
 * `<Name>'s abacus: 4 rods` (with `(not set yet)` when the rods are assumed,
 * not saved for this kid), and for a grown-up who may start the kid's
 * session a Change (or Set) that opens a stepper over 1–21 with Save and
 * Cancel. Saving changes only the kid's `columns`; the start screen's levels
 * come back from the refetch. A failed save says so and changes nothing.
 */
function RodsLine({ rods, kid }: { rods: AbacusRods; kid: LevelPanelKid }) {
  const { isDark, button, buttonStyle } = useButtonLook()
  const access = usePlayerAccess(kid.id)
  const setColumns = useSetPlayerAbacusColumns(kid.id)
  const [editing, setEditing] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)
  const canSet = canStartSessionFor(access.data)
  const small = css({
    padding: '0.25rem 0.75rem',
    borderRadius: '8px',
    border: '1px solid',
    fontSize: '0.8125rem',
    cursor: 'pointer',
    _disabled: { opacity: 0.4, cursor: 'not-allowed' },
  })
  // The start screen's own error red (PartTile's)
  const errorColor = { color: isDark ? '#f87171' : '#dc2626' }

  const open = () => {
    setFailed(false)
    setEditing(rods.count)
  }
  const step = (by: 1 | -1) =>
    setEditing((n) => (n === null ? n : Math.min(MAX_RODS, Math.max(MIN_RODS, n + by))))
  const save = async () => {
    if (editing === null) return
    setFailed(false)
    try {
      await setColumns.mutateAsync(editing)
      setEditing(null)
    } catch {
      setFailed(true)
    }
  }

  return (
    <div
      data-element="rods-line"
      data-saved={rods.saved ? 'true' : 'false'}
      className={css({ display: 'flex', flexDirection: 'column', gap: '0.5rem' })}
    >
      <div
        className={css({ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' })}
      >
        <span
          data-element="rods-line-text"
          className={css({ fontSize: '0.8125rem' })}
          style={{ color: isDark ? '#d1d5db' : '#374151' }}
        >
          {`${kid.name}'s abacus: ${rodsWord(rods.count)}${rods.saved ? '' : ' (not set yet)'}`}
        </span>
        {canSet && editing === null && (
          <button
            type="button"
            data-action="rods-change"
            onClick={open}
            className={small}
            style={buttonStyle}
          >
            {rods.saved ? 'Change' : 'Set'}
          </button>
        )}
      </div>
      {editing !== null && (
        <div
          data-element="rods-editor"
          className={css({
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.5rem',
          })}
        >
          <button
            type="button"
            data-action="rods-fewer"
            aria-label="Fewer rods"
            disabled={editing <= MIN_RODS || setColumns.isPending}
            onClick={() => step(-1)}
            className={small}
            style={buttonStyle}
          >
            −
          </button>
          <span
            data-element="rods-editor-count"
            aria-live="polite"
            className={css({ minWidth: '4rem', textAlign: 'center', fontSize: '0.9375rem' })}
            style={{ color: isDark ? '#e5e7eb' : '#1f2937' }}
          >
            {rodsWord(editing)}
          </span>
          <button
            type="button"
            data-action="rods-more"
            aria-label="More rods"
            disabled={editing >= MAX_RODS || setColumns.isPending}
            onClick={() => step(1)}
            className={small}
            style={buttonStyle}
          >
            +
          </button>
          <button
            type="button"
            data-action="rods-save"
            disabled={setColumns.isPending}
            onClick={save}
            className={button}
            style={buttonStyle}
          >
            {setColumns.isPending ? 'Saving…' : 'Save'}
          </button>
          <button
            type="button"
            data-action="rods-cancel"
            disabled={setColumns.isPending}
            onClick={() => {
              setEditing(null)
              setFailed(false)
            }}
            className={button}
            style={buttonStyle}
          >
            Cancel
          </button>
        </div>
      )}
      {failed && (
        <div
          data-element="rods-error"
          role="alert"
          className={css({ fontSize: '0.8125rem' })}
          style={errorColor}
        >
          {`Couldn't save ${kid.name}'s abacus. Nothing was changed; try again.`}
        </div>
      )}
    </div>
  )
}
