'use client'

// StatusLine — a notice's first home: ONE line that is always there.
//
// It holds its place whether it has good news, bad news or none. The text is
// cut with an ellipsis rather than wrapped, the icon and the action sit in
// fixed-width slots, and the line is the same height in every tone — so nothing
// above or below it can move when what it says changes. The full text rides in
// `title` for anyone who wants the part the ellipsis took.
//
// Anything longer than a line belongs on a `NoticeLayer`, opened from the
// line's action.

import type { CSSProperties, ReactNode } from 'react'
import styles from './StatusLine.module.css'
import { STUDIO } from './theme'

/** what the line is saying, which picks its ink and its icon */
export type StatusTone = 'quiet' | 'busy' | 'wait' | 'ok' | 'warn' | 'danger'

const INK: Record<StatusTone, string> = {
  quiet: STUDIO.color.muted,
  busy: STUDIO.color.muted,
  wait: STUDIO.color.muted,
  ok: STUDIO.color.tone.ok.text,
  warn: STUDIO.color.warnInline,
  danger: STUDIO.color.dangerInline,
}

/** one line of the rail's body type — the height the slot always keeps */
export const STATUS_LINE_HEIGHT = 22

const ICON: CSSProperties = { width: 14, height: 14, flex: '0 0 auto', display: 'block' }

/** the marks a line or a layer item can wear, by what they depict */
export type StatusIconKind =
  | 'spinner'
  | 'hourglass'
  | 'triangle'
  | 'alert'
  | 'check'
  | 'dot'
  | 'ring'
  | 'target'

const TONE_ICON: Record<StatusTone, StatusIconKind> = {
  quiet: 'ring',
  busy: 'spinner',
  wait: 'hourglass',
  ok: 'dot',
  warn: 'triangle',
  danger: 'alert',
}

/** the ink a tone writes in — shared with `NoticeItem`, so a line and the layer
 *  it opens speak in the same colours */
export function statusInk(tone: StatusTone): string {
  return INK[tone]
}

/** A 14 px outline mark in the current text colour. */
export function StatusIcon({ kind, style }: { kind: StatusIconKind; style?: CSSProperties }) {
  const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6 } as const
  const box = { ...ICON, ...style }
  switch (kind) {
    case 'spinner':
      return (
        <svg viewBox="0 0 16 16" style={box} className={styles.spin} aria-hidden="true">
          <path d="M8 2.2a5.8 5.8 0 1 0 5.8 5.8" {...stroke} strokeLinecap="round" />
        </svg>
      )
    case 'hourglass':
      return (
        <svg viewBox="0 0 16 16" style={box} aria-hidden="true">
          <path
            d="M4 2h8M4 14h8M4.8 2c0 3.4 2.2 4.4 3.2 6-1 1.6-3.2 2.6-3.2 6M11.2 2c0 3.4-2.2 4.4-3.2 6 1 1.6 3.2 2.6 3.2 6"
            {...stroke}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )
    case 'triangle':
      return (
        <svg viewBox="0 0 16 16" style={box} aria-hidden="true">
          <path d="M8 2.2 14.4 13.4H1.6Z" {...stroke} strokeLinejoin="round" />
          <path d="M8 6.4v3.4M8 11.4v.3" {...stroke} strokeLinecap="round" />
        </svg>
      )
    case 'alert':
      return (
        <svg viewBox="0 0 16 16" style={box} aria-hidden="true">
          <circle cx="8" cy="8" r="5.8" {...stroke} />
          <path d="M8 4.8v3.8M8 10.8v.3" {...stroke} strokeLinecap="round" />
        </svg>
      )
    case 'target':
      return (
        <svg viewBox="0 0 16 16" style={box} aria-hidden="true">
          <circle cx="8" cy="8" r="5.8" {...stroke} />
          <circle cx="8" cy="8" r="2.6" {...stroke} />
          <circle cx="8" cy="8" r="0.6" fill="currentColor" />
        </svg>
      )
    case 'check':
      return (
        <svg viewBox="0 0 16 16" style={box} aria-hidden="true">
          <path
            d="M3 8.6 6.4 12 13 4.6"
            {...stroke}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )
    case 'dot':
      return (
        <svg viewBox="0 0 16 16" style={box} aria-hidden="true">
          <circle cx="8" cy="8" r="5" fill="currentColor" />
        </svg>
      )
    default:
      return (
        <svg viewBox="0 0 16 16" style={box} aria-hidden="true">
          <circle cx="8" cy="8" r="3" {...stroke} />
        </svg>
      )
  }
}

/** A chip button small enough to sit inside the line's own height — spread it
 *  over `button('chip')` for the line's `action` (Details, Why?, Try again). */
export const STATUS_LINE_CHIP = {
  padding: '1px 10px',
  lineHeight: '16px',
  fontWeight: 500,
  borderRadius: STUDIO.radius.notice,
  background: 'transparent',
  whiteSpace: 'nowrap',
} as const

export interface StatusLineProps {
  tone: StatusTone
  /** the one line; cut with an ellipsis when the rail is narrower than it */
  children: ReactNode
  /** the full sentence, for the hover title — defaults to nothing */
  title?: string
  /** a control at the line's right end (Try again, Show) — the END, never right
   *  after the words: the words change on their own, and a control that followed
   *  them would slide sideways under the pointer. Give it a fixed width if its
   *  own label changes. */
  action?: ReactNode
  /** the mark, when the tone's own is not the right picture — a check for a
   *  verdict where a dot would read as a state */
  icon?: StatusIconKind
  /** the text's own ink when it should differ from the icon's — a calm sentence
   *  beside a green dot */
  ink?: string
  /** bold, for the dock's "N things before you can print" */
  strong?: boolean
  /** announce a change of words to a screen reader (politely). Off for a line
   *  whose words follow a control the user is moving — a number that changes on
   *  every step of a drag would talk over the slider's own value. */
  live?: boolean
  dataElement?: string
  dataAttrs?: Record<`data-${string}`, string | undefined>
}

export function StatusLine({
  tone,
  children,
  title,
  action,
  icon,
  ink,
  strong = false,
  live = true,
  dataElement = 'studio-status-line',
  dataAttrs,
}: StatusLineProps) {
  return (
    <div
      {...dataAttrs}
      data-component="studio-status-line"
      data-element={dataElement}
      data-tone={tone}
      // polite: the line changes on its own (a 30 s recheck, a plan landing) and
      // must never interrupt
      role={live ? 'status' : undefined}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 7,
        height: STATUS_LINE_HEIGHT,
        minWidth: 0,
        fontSize: 12,
        lineHeight: `${STATUS_LINE_HEIGHT}px`,
        color: INK[tone],
      }}
    >
      <StatusIcon kind={icon ?? TONE_ICON[tone]} />
      <span
        data-element="status-line-text"
        // cut short by a narrow rail, the words are still one hover away
        title={title ?? (typeof children === 'string' ? children : undefined)}
        style={{
          flex: '1 1 auto',
          minWidth: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          color: ink ?? 'inherit',
          fontWeight: strong ? 600 : 400,
        }}
      >
        {children}
      </span>
      {action != null && <span style={{ flex: '0 0 auto', display: 'flex' }}>{action}</span>}
    </div>
  )
}
