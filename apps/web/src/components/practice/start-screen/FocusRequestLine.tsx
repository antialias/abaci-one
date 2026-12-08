'use client'

/**
 * The start screen's line about a stored "Make it the focus" request
 * (practice-kinds A58; the owner's sketch `focus/focus-sketch.html` §2):
 * "This session leans on <move>. Asked for on the report, <day>." with
 * Take it off. Taking it off drops the request from the preferences the
 * screen reads, so a draft made with it is not reused and Start builds a
 * fresh one (`ignoresFocus`, A57 §6). Take it off names the request shown;
 * shown only to a viewer with the start-session right.
 */

import { useTheme } from '@/contexts/ThemeContext'
import { FocusChangedError, useClearNextSessionFocus } from '@/hooks/useKidReport'
import { canStartSessionFor, usePlayerAccess } from '@/hooks/usePlayerAccess'
import { FOCUS_WORDS, focusRequestWords } from '@/lib/curriculum/kid-report/words'
import { css } from '../../../../styled-system/css'

function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

export function FocusRequestLine({
  studentId,
  request,
}: {
  studentId: string
  request: { id: string; skillId: string; requestedAt: string }
}) {
  const clear = useClearNextSessionFocus(studentId)
  const access = usePlayerAccess(studentId)
  const canStart = canStartSessionFor(access.data)
  const isDark = useTheme().resolvedTheme === 'dark'
  const words = focusRequestWords(request, Math.floor(Date.now() / 1000), {
    timeZone: browserTimeZone(),
  })
  return (
    <div
      data-component="focus-request-line"
      className={css({
        borderRadius: '12px',
        padding: '12px 14px',
        textAlign: 'left',
        border: '1px solid',
      })}
      style={{
        backgroundColor: isDark ? 'rgba(234,179,8,0.10)' : '#fdf8ec',
        borderColor: isDark ? 'rgba(234,179,8,0.30)' : '#f1e4c2',
        color: isDark ? '#f3f4f6' : '#1d2330',
      }}
    >
      <div
        className={css({
          fontSize: '11.5px',
          fontWeight: 700,
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
        })}
        style={{ color: isDark ? '#facc15' : '#8a6d2a' }}
      >
        {words.leansOn}
      </div>
      <div className={css({ fontWeight: 700, fontSize: '15px', margin: '4px 0 2px' })}>
        {words.moveName}
      </div>
      <div className={css({ fontSize: '14px' })} style={{ color: isDark ? '#9ca3af' : '#667085' }}>
        {words.asked}
        {canStart && (
          <>
            {' '}
            <button
              type="button"
              data-action="take-it-off"
              disabled={clear.isPending}
              onClick={() => clear.mutate(request.id)}
              className={css({
                background: 'none',
                border: 'none',
                padding: 0,
                fontWeight: 700,
                fontSize: '14px',
                cursor: 'pointer',
              })}
              style={{ color: isDark ? '#a5b4fc' : '#4a56c9' }}
            >
              {FOCUS_WORDS.takeOff}
            </button>
          </>
        )}
      </div>
      {clear.isError && (
        <div role="alert" className={css({ color: '#d9573e', fontSize: '13px', marginTop: '4px' })}>
          {clear.error instanceof FocusChangedError ? FOCUS_WORDS.changed : FOCUS_WORDS.failed}
        </div>
      )}
    </div>
  )
}
