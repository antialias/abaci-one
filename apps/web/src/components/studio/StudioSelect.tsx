'use client'

// StudioSelect — a tiny labeled <select> for the dark studio rails (the app's
// debug panel has no select primitive). Extracted verbatim from the viewer's
// local Select so the design rail (scheme/palette/rails) and the fabrication rail
// (printer profile) share one control instead of forking it. Options are plain
// strings (value === label) or {value,label} pairs for id→label menus.
//
// Styled from theme.ts: label ABOVE the control in muted label-type, the select
// itself the shared `CONTROL` box at full width, so selects, text fields, colour
// wells and sliders all line up on the same left edge down a rail.
//
// An option may be `disabled` — kept visible on purpose. When a choice is real
// hardware the user might own but the current geometry can't seat (a 1/2"
// bumper on a stock-width brim), hiding it would read as "we don't support
// that"; greying it with the reason in its own label says "not at these
// settings", which is the true statement and names the fix. The option colours
// are the light-popup pair from the theme — every platform paints the native
// menu on white, whatever the rail behind it looks like.

import { type ReactNode, useId } from 'react'
import { CONTROL, STUDIO } from './theme'

export interface StudioSelectProps {
  label: string
  value: string
  options: Array<string | { value: string; label: string; disabled?: boolean }>
  onChange: (v: string) => void
  /** Something to say ABOUT this choice, at the right end of the label's own
   *  line — a verdict, a trigger for a layer. The line is always there and one
   *  line tall, so what sits on it can come and go without moving the control. */
  aside?: ReactNode
  dataElement?: string
  dataAction?: string
}

export function StudioSelect({
  label,
  value,
  options,
  onChange,
  aside,
  dataElement = 'studio-select',
  dataAction,
}: StudioSelectProps) {
  const opts = options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o))
  const id = useId()
  return (
    // A div with an explicit `htmlFor`, not a wrapping <label>: the aside can
    // hold a button, and a button inside a label is a control inside a control.
    <div
      data-element={dataElement}
      style={{ display: 'flex', flexDirection: 'column', gap: STUDIO.space.field }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          // one line, with or without an aside on it: the label gives way
          // rather than the line wrapping under whatever arrives beside it
          minHeight: 20,
          flexWrap: 'nowrap',
        }}
      >
        <label
          htmlFor={id}
          style={{
            ...STUDIO.type.label,
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {label}
        </label>
        {aside}
      </div>
      <select
        id={id}
        value={value}
        data-action={dataAction}
        onChange={(e) => onChange(e.target.value)}
        style={{ ...CONTROL, width: '100%', boxSizing: 'border-box', cursor: 'pointer' }}
      >
        {opts.map((o) => (
          <option
            key={o.value}
            value={o.value}
            disabled={o.disabled}
            style={{
              color: o.disabled ? STUDIO.color.optionTextDisabled : STUDIO.color.optionText,
            }}
          >
            {o.label}
          </option>
        ))}
      </select>
    </div>
  )
}
