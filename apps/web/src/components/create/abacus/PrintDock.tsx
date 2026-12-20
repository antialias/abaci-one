'use client'

// PrintDock — what sits in the print rail's dock: one line that says whether you
// can print, and the button that does it.
//
// The button used to live at the end of the print section, under a stack of
// "before you can print" boxes that came and went on their own — so the thing
// you were about to press moved. Here it never does: the dock is pinned to the
// bottom of the rail (`RailDock`), the readiness line above the button is one
// fixed line (`StatusLine`), and everything longer than that line opens on a
// layer above the dock (`NoticeLayer`), covering the rail instead of pushing it.
//
// The dock holds the PRINT button in every state, held (disabled) with its
// reason on the line when there is nothing to print with. It never turns into
// some other action: a button that swapped between "print" and "download" under
// the pointer could start a real print by accident.

import { type ReactNode, useEffect, useRef, useState } from 'react'
import { NoticeLayer } from '@/components/studio/NoticeLayer'
import { StatusLine, statusInk } from '@/components/studio/StatusLine'
import { button, STUDIO } from '@/components/studio/theme'
import type { PrintReadiness } from './printer-status'

export interface PrintDockProps {
  readiness: PrintReadiness
  /** what is behind the readiness line, or null when the line says it all */
  layer: { heading?: string; body: ReactNode } | null
  submit: {
    label: string
    disabled: boolean
    pending: boolean
    onClick: () => void
    title?: string
  }
}

function PrinterIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      width={16}
      height={16}
      aria-hidden="true"
      style={{ flex: '0 0 auto', display: 'block' }}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinejoin="round"
    >
      <path d="M4.5 5.5v-3h7v3" />
      <rect x="2" y="5.5" width="12" height="6" rx="1.2" />
      <rect x="4.5" y="9.5" width="7" height="4" />
    </svg>
  )
}

export function PrintDock({ readiness, layer, submit }: PrintDockProps) {
  const [open, setOpen] = useState(false)
  const openRef = useRef(open)
  openRef.current = open
  const rootRef = useRef<HTMLDivElement>(null)
  const hasLayer = layer !== null
  // A layer never opens on its own: once there is nothing behind the line the
  // layer is closed for good, not armed to spring open when a reason returns.
  useEffect(() => {
    if (hasLayer) return
    const wasOpen = openRef.current
    setOpen(false)
    // Its last reason was settled from a button inside it ("Enable supports"):
    // the layer went with the focus in it, and "Show" went too. Keep the keyboard
    // in the dock rather than dropping it to the top of the page.
    if (wasOpen && (!document.activeElement || document.activeElement === document.body)) {
      rootRef.current?.focus()
    }
  }, [hasLayer])

  const loud = readiness.tone === 'warn' || readiness.tone === 'danger'
  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      data-component="print-dock"
      style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}
    >
      <StatusLine
        tone={readiness.tone}
        icon={readiness.tone === 'ok' ? 'check' : undefined}
        strong={loud}
        title={readiness.title}
        dataElement="print-readiness"
        action={
          layer !== null ? (
            <NoticeLayer
              open={open}
              onOpenChange={setOpen}
              side="top"
              align="start"
              span
              heading={layer.heading}
              dataElement="print-notes"
              trigger={
                <button
                  type="button"
                  data-action="toggle-print-notes"
                  aria-expanded={open}
                  style={{
                    // at the line's end and one width for both labels: the
                    // words beside it change on their own (a count, a wait), and
                    // the thing to press must not move when they do
                    minWidth: 50,
                    justifyContent: 'flex-end',
                    padding: 0,
                    border: 'none',
                    background: 'none',
                    cursor: 'pointer',
                    font: 'inherit',
                    fontWeight: 500,
                    // open, it wears the line's own ink: the two read as one thing
                    color: open ? statusInk(readiness.tone) : STUDIO.color.text,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    whiteSpace: 'nowrap',
                  }}
                >
                  <span style={{ textDecoration: 'underline', textUnderlineOffset: 3 }}>
                    {open ? 'Hide' : 'Show'}
                  </span>
                  {/* the layer opens upward: the mark points where it will go */}
                  <svg
                    viewBox="0 0 10 6"
                    aria-hidden="true"
                    style={{
                      width: 9,
                      height: 6,
                      display: 'block',
                      transform: open ? 'rotate(180deg)' : undefined,
                    }}
                  >
                    <path d="M5 0 10 6H0z" fill="currentColor" />
                  </svg>
                </button>
              }
            >
              {layer.body}
            </NoticeLayer>
          ) : undefined
        }
      >
        {readiness.text}
      </StatusLine>
      <button
        type="button"
        data-action="submit-print-job"
        disabled={submit.disabled}
        onClick={submit.onClick}
        title={submit.title}
        // the studio's ONE primary style — the disabled look follows the real
        // `disabled` (it used to key off submitBlocked alone, so a two-stage seam
        // miss left a dead button looking live)
        style={{
          ...button('primary', { disabled: submit.disabled }),
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          width: '100%',
          boxSizing: 'border-box',
          padding: '12px 16px',
          textAlign: 'left',
        }}
      >
        <PrinterIcon />
        <span
          style={{
            flex: '1 1 auto',
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {submit.label}
        </span>
      </button>
    </div>
  )
}
