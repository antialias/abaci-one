'use client'

/**
 * The kid's rods on the start screen (`LevelInfo.rods`, and a `not-yet`
 * standing's `rods`): `<Name>'s abacus: 4 rods`, with `(not set yet)` when
 * the rods are assumed (the account's setting or the default), not saved for
 * this kid. For a grown-up who may start the kid's session, Change (or Set)
 * opens a picker of 1–21 rods with Save and Cancel on one row. Saving changes
 * only the kid's `columns` and refetches `/offers`, so every level, cap, note
 * and standing the rods decide comes back worked out again; a failed save
 * says so and changes nothing. Kind-blind: drawn by `LevelPanel` and by the
 * add list's locked rows.
 */

import { useEffect, useRef, useState } from 'react'
import { useTheme } from '@/contexts/ThemeContext'
import {
  AbacusIdentityRequestError,
  useSetPlayerAbacusColumns,
} from '@/hooks/usePlayerAbacusIdentity'
import { canStartSessionFor, usePlayerAccess } from '@/hooks/usePlayerAccess'
import type { AbacusRods } from '@/lib/curriculum/parts/kind'
import { css } from '../../../../styled-system/css'

/** The identity record's own range of rods */
const MIN_RODS = 1
const MAX_RODS = 21
const COUNTS = Array.from({ length: MAX_RODS - MIN_RODS + 1 }, (_, i) => MIN_RODS + i)

/** The kid whose start screen this is */
export interface RodsLineKid {
  id: string
  name: string
}

export const rodsWord = (count: number) => (count === 1 ? '1 rod' : `${count} rods`)

export function RodsLine({ rods, kid }: { rods: AbacusRods; kid: RodsLineKid }) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const access = usePlayerAccess(kid.id)
  const setColumns = useSetPlayerAbacusColumns(kid.id)
  const [picked, setPicked] = useState<number | null>(null)
  // Why the last save failed: not allowed (a 403), or anything else
  const [failed, setFailed] = useState<'forbidden' | 'other' | null>(null)
  // Focus goes back to Change/Set when the picker closes (Save or Cancel);
  // it would otherwise drop to the page with the button that held it
  const changeRef = useRef<HTMLButtonElement>(null)
  const wasOpen = useRef(false)
  useEffect(() => {
    if (picked === null && wasOpen.current) changeRef.current?.focus()
    wasOpen.current = picked !== null
  }, [picked])
  const canSet = canStartSessionFor(access.data)
  const bordered = {
    backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#ffffff',
    borderColor: isDark ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.15)',
    color: isDark ? '#e5e7eb' : '#374151',
  }
  const small = css({
    padding: '0.25rem 0.75rem',
    borderRadius: '8px',
    border: '1px solid',
    fontSize: '0.8125rem',
    cursor: 'pointer',
    _disabled: { opacity: 0.4, cursor: 'not-allowed' },
  })
  const muted = isDark ? '#9ca3af' : '#6b7280'
  // Unchanged saved rods need no save; assumed ones are confirmed by saving them as they are
  const canSave = picked !== null && (!rods.saved || picked !== rods.count) && !setColumns.isPending

  const close = () => {
    setPicked(null)
    setFailed(null)
  }
  const save = async () => {
    if (picked === null) return
    setFailed(null)
    try {
      await setColumns.mutateAsync(picked)
      setPicked(null)
    } catch (e) {
      setFailed(e instanceof AbacusIdentityRequestError && e.status === 403 ? 'forbidden' : 'other')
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
        {canSet && picked === null && (
          <button
            type="button"
            ref={changeRef}
            data-action="rods-change"
            aria-label={`${rods.saved ? 'Change' : 'Set'} ${kid.name}'s abacus rods`}
            onClick={() => {
              setFailed(null)
              setPicked(rods.count)
            }}
            className={small}
            style={bordered}
          >
            {rods.saved ? 'Change' : 'Set'}
          </button>
        )}
      </div>
      {picked !== null && (
        <div
          data-element="rods-editor"
          className={css({ display: 'flex', alignItems: 'center', gap: '0.5rem' })}
        >
          <select
            data-element="rods-picker"
            aria-label={`${kid.name}'s abacus rods`}
            value={picked}
            disabled={setColumns.isPending}
            onChange={(e) => setPicked(Number(e.target.value))}
            className={css({
              padding: '0.25rem 0.5rem',
              borderRadius: '8px',
              border: '1px solid',
              fontSize: '0.875rem',
              cursor: 'pointer',
            })}
            style={bordered}
          >
            {COUNTS.map((n) => (
              <option key={n} value={n}>
                {rodsWord(n)}
              </option>
            ))}
          </select>
          <button
            type="button"
            data-action="rods-save"
            disabled={!canSave}
            onClick={save}
            className={small}
            style={bordered}
          >
            {setColumns.isPending ? 'Saving…' : 'Save'}
          </button>
          <button
            type="button"
            data-action="rods-cancel"
            disabled={setColumns.isPending}
            onClick={close}
            className={css({
              padding: '0.25rem 0.25rem',
              border: 'none',
              background: 'none',
              fontSize: '0.8125rem',
              cursor: 'pointer',
              _disabled: { opacity: 0.4, cursor: 'not-allowed' },
            })}
            style={{ color: muted }}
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
          // The start screen's own error red (PartTile's)
          style={{ color: isDark ? '#f87171' : '#dc2626' }}
        >
          {failed === 'forbidden'
            ? `You can't change ${kid.name}'s abacus right now.`
            : `Couldn't save ${kid.name}'s abacus. Nothing was changed; try again.`}
        </div>
      )}
    </div>
  )
}
