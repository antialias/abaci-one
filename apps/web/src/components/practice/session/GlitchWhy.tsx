'use client'

/**
 * The Why panel (image 3, A23.5): what happened, in two sentences for the
 * grown-up, the glitch's reference with a Copy button, and whether the row
 * reached the session's report (three states, A23.8(1)). Kind-blind; the copy
 * is `glitchCopy.ts`.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { css } from '../../../../styled-system/css'
import {
  COPIED_BUTTON,
  COPIED_MS,
  COPY_BUTTON,
  type GlitchSaveState,
  type NoteCopyId,
  REF_PREFIX,
  WHY_BODY,
  WHY_FOOTER,
  WHY_TITLE,
} from './glitchCopy'

export interface GlitchWhyProps {
  copy: NoteCopyId
  glitchRef: string
  saveState: GlitchSaveState
  /** The panel's id, for the Why link's `aria-controls` */
  id?: string
  isDark?: boolean
  /** Where the note is: the caret points up at it (the panel below) or down (above) */
  caret?: 'up' | 'down'
  /** The caret's distance from the panel's left edge (centred when absent) */
  caretX?: number
}

/** Put the reference on the clipboard; without the clipboard API, select its text. */
async function copyRef(ref: string, refNode: HTMLElement | null): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(ref)
      return true
    }
  } catch {
    // Fall through to selecting the text
  }
  if (refNode && typeof window !== 'undefined') {
    const range = document.createRange()
    range.selectNodeContents(refNode)
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
  }
  return false
}

const CARET_BORDER = (isDark: boolean) => (isDark ? '#334155' : '#E2E8F0')

export function GlitchWhy({
  copy,
  glitchRef,
  saveState,
  id,
  isDark = false,
  caret = 'up',
  caretX,
}: GlitchWhyProps) {
  const refNode = useRef<HTMLSpanElement | null>(null)
  const [copied, setCopied] = useState(false)
  // W6: the button reads `Copied` for 2 s after a tap (the copy lock's own
  // display time; cleared on unmount)
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (copiedTimer.current) clearTimeout(copiedTimer.current)
    },
    []
  )

  const handleCopy = useCallback(async () => {
    const done = await copyRef(glitchRef, refNode.current)
    if (!done) return
    setCopied(true)
    if (copiedTimer.current) clearTimeout(copiedTimer.current)
    copiedTimer.current = setTimeout(() => {
      copiedTimer.current = null
      setCopied(false)
    }, COPIED_MS)
  }, [glitchRef])

  return (
    <div
      id={id}
      role="dialog"
      aria-label={WHY_TITLE}
      data-component="glitch-why"
      data-ref={glitchRef}
      className={css({
        position: 'relative',
        // Image 3 (A25 (18)): 318 px at the images' 1180 px framing
        width: 'min(318px, calc(100vw - 1rem))',
        padding: '14px 16px 12px',
        borderRadius: '12px',
        border: '1px solid',
        borderColor: isDark ? '#334155' : '#E2E8F0',
        backgroundColor: isDark ? '#0F172A' : 'white',
        boxShadow: '0 10px 30px rgba(15, 23, 42, 0.12)',
        textAlign: 'left',
        whiteSpace: 'normal',
      })}
      data-caret={caret}
    >
      <span
        aria-hidden
        className={css({
          position: 'absolute',
          left: '50%',
          width: '12px',
          height: '12px',
          transform: 'translateX(-50%) rotate(45deg)',
          border: '1px solid',
          borderColor: 'transparent',
        })}
        style={{
          backgroundColor: isDark ? '#0F172A' : 'white',
          ...(caretX === undefined ? {} : { left: caretX }),
          ...(caret === 'up'
            ? {
                top: '-7px',
                borderTopColor: CARET_BORDER(isDark),
                borderLeftColor: CARET_BORDER(isDark),
              }
            : {
                bottom: '-7px',
                borderBottomColor: CARET_BORDER(isDark),
                borderRightColor: CARET_BORDER(isDark),
              }),
        }}
      />
      <div
        data-element="glitch-why-title"
        className={css({
          fontSize: '14px',
          fontWeight: '600',
          color: isDark ? '#F1F5F9' : '#0F172A',
          marginBottom: '6px',
        })}
      >
        {WHY_TITLE}
      </div>
      <p
        data-element="glitch-why-body"
        className={css({
          fontSize: '12px',
          lineHeight: '1.55',
          color: isDark ? '#CBD5E1' : '#475569',
          margin: 0,
        })}
      >
        {WHY_BODY[copy]}
      </p>
      <div
        className={css({
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          marginTop: '10px',
        })}
      >
        <span
          data-element="glitch-why-ref"
          className={css({
            fontFamily: 'mono',
            fontSize: '12px',
            color: isDark ? '#94A3B8' : '#64748B',
            userSelect: 'all',
          })}
        >
          {REF_PREFIX}
          <span ref={refNode}>{glitchRef}</span>
        </span>
        <button
          type="button"
          data-action="copy-glitch-ref"
          data-copied={copied || undefined}
          onClick={handleCopy}
          className={css({
            padding: '3px 10px',
            fontSize: '12px',
            fontWeight: '500',
            color: isDark ? '#A5B4FC' : '#4F46E5',
            backgroundColor: isDark ? 'transparent' : 'white',
            border: '1px solid',
            borderColor: isDark ? '#4338CA' : '#A5B4FC',
            borderRadius: '6px',
            cursor: 'pointer',
            _hover: { backgroundColor: isDark ? '#1E1B4B' : '#EEF2FF' },
            _focusVisible: { outline: '2px solid #6366F1', outlineOffset: '2px' },
          })}
        >
          {copied ? COPIED_BUTTON : COPY_BUTTON}
        </button>
      </div>
      <div
        data-element="glitch-why-footer"
        data-state={saveState}
        aria-live="polite"
        className={css({
          marginTop: '10px',
          fontSize: '11.5px',
          color: isDark ? '#94A3B8' : '#64748B',
        })}
      >
        {WHY_FOOTER[saveState]}
      </div>
    </div>
  )
}
