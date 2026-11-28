'use client'

/**
 * A glitch note (images 1, 2, 5; A23.1, A23.5): one 40 px line sized to its
 * text, a line icon, the locked copy and an underlined `Why?` that opens the
 * Why panel (image 3). No red, no modal, no warning icon, smaller than the
 * problem. Under the problem (`under`) or at the top of the session area
 * (`top`, image 5). The hold line (G4) is the same line with no Why.
 * Kind-blind; the copy is `glitchCopy.ts`.
 */

import { type ReactNode, useEffect, useId, useState } from 'react'
import { css, cx } from '../../../../styled-system/css'
import { CloudIcon, RefreshIcon, SparkleIcon } from './GlitchIcons'
import { GlitchWhy } from './GlitchWhy'
import { type GlitchSaveState, HOLD_LINE, NOTE_COPY, type NoteCopyId, WHY_LINK } from './glitchCopy'
import type { NotePlacement } from './glitches'

const INDIGO = '#4F46E5'
const GREEN = '#16A34A'

/** The pill every note line is drawn in */
function lineClass(isDark: boolean) {
  return css({
    display: 'inline-flex',
    alignItems: 'center',
    gap: '10px',
    height: '40px',
    maxWidth: '100%',
    paddingX: '18px',
    borderRadius: '9999px',
    border: '1px solid',
    borderColor: isDark ? '#3730A3' : '#C7D2FE',
    backgroundColor: isDark ? '#1E1B4B' : '#EEF2FF',
    color: isDark ? '#E2E8F0' : '#334155',
    fontSize: '15px',
    lineHeight: '1.2',
    whiteSpace: 'nowrap',
    animation: 'fadeIn 0.2s ease-out',
    _motionReduce: { animation: 'none' },
  })
}

function NoteLine({
  icon,
  iconColor,
  isDark,
  children,
  className,
  ...data
}: {
  icon: ReactNode
  iconColor: string
  isDark: boolean
  children: ReactNode
  className?: string
} & Record<`data-${string}`, string | undefined>) {
  return (
    <div className={cx(lineClass(isDark), className)} role="status" {...data}>
      <span
        className={css({ display: 'inline-flex', flexShrink: 0 })}
        style={{ color: isDark && iconColor === INDIGO ? '#A5B4FC' : iconColor }}
      >
        {icon}
      </span>
      {children}
    </div>
  )
}

export interface GlitchNoteProps {
  copy: NoteCopyId
  glitchRef: string
  saveState: GlitchSaveState
  placement?: NotePlacement
  isDark?: boolean
  /** Open the Why panel at first (stories, screenshots) */
  defaultOpen?: boolean
}

export function GlitchNote({
  copy,
  glitchRef,
  saveState,
  placement = 'under',
  isDark = false,
  defaultOpen = false,
}: GlitchNoteProps) {
  const [open, setOpen] = useState(defaultOpen)
  const panelId = useId()
  // A new glitch closes the panel of the last one
  useEffect(() => setOpen(defaultOpen), [glitchRef, defaultOpen])

  return (
    <div
      data-component="glitch-note"
      data-placement={placement}
      data-copy={copy}
      data-ref={glitchRef}
      className={css({
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        maxWidth: '100%',
      })}
    >
      <NoteLine
        icon={copy === 'N2' ? <SparkleIcon /> : <RefreshIcon />}
        iconColor={copy === 'N2' ? GREEN : INDIGO}
        isDark={isDark}
        data-element="glitch-note-line"
      >
        <span
          data-element="glitch-note-text"
          className={css({ overflow: 'hidden', textOverflow: 'ellipsis' })}
        >
          {NOTE_COPY[copy]}
        </span>
        <button
          type="button"
          data-action="glitch-why"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((was) => !was)}
          className={css({
            flexShrink: 0,
            padding: 0,
            border: 'none',
            background: 'none',
            font: 'inherit',
            color: isDark ? '#A5B4FC' : INDIGO,
            textDecoration: 'underline',
            textUnderlineOffset: '2px',
            cursor: 'pointer',
            _focusVisible: { outline: '2px solid #6366F1', outlineOffset: '2px' },
          })}
        >
          {WHY_LINK}
        </button>
      </NoteLine>
      {open && (
        <div
          className={css({
            position: 'absolute',
            top: 'calc(100% + 10px)',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 30,
          })}
        >
          <GlitchWhy
            id={panelId}
            copy={copy}
            glitchRef={glitchRef}
            saveState={saveState}
            isDark={isDark}
          />
        </div>
      )}
    </div>
  )
}

/** G4: the hold line under the feedback, while a step the server decides waits for its save */
export function GlitchHoldLine({ isDark = false }: { isDark?: boolean }) {
  return (
    <div
      data-component="glitch-hold-line"
      className={css({ display: 'flex', justifyContent: 'center', maxWidth: '100%' })}
    >
      <NoteLine icon={<CloudIcon />} iconColor={INDIGO} isDark={isDark}>
        <span>{HOLD_LINE}</span>
      </NoteLine>
    </div>
  )
}
