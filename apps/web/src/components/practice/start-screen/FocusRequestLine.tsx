'use client'

/**
 * The start screen's line about a stored "Make it the focus" request
 * (practice-kinds A58; the owner's sketch `focus/focus-sketch.html` §2):
 * "This session leans on <move>. Asked for on the report, <day>." with
 * Take it off. Taking it off drops the request from the preferences the
 * screen reads, so a draft made with it is not reused and Start builds a
 * fresh one (`ignoresFocus`, A57 §6).
 */

import { useClearNextSessionFocus } from '@/hooks/useKidReport'
import { focusRequestWords } from '@/lib/curriculum/kid-report/words'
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
  request: { skillId: string; requestedAt: string }
}) {
  const clear = useClearNextSessionFocus(studentId)
  const words = focusRequestWords(request, Math.floor(Date.now() / 1000), {
    timeZone: browserTimeZone(),
  })
  return (
    <div
      data-component="focus-request-line"
      className={css({
        background: '#fdf8ec',
        border: '1px solid #f1e4c2',
        borderRadius: '12px',
        padding: '12px 14px',
        color: '#1d2330',
        textAlign: 'left',
      })}
    >
      <div
        className={css({
          fontSize: '11.5px',
          fontWeight: 700,
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
          color: '#8a6d2a',
        })}
      >
        {words.leansOn}
      </div>
      <div className={css({ fontWeight: 700, fontSize: '15px', margin: '4px 0 2px' })}>
        {words.moveName}
      </div>
      <div className={css({ fontSize: '14px', color: '#667085' })}>
        {words.asked}{' '}
        <button
          type="button"
          data-action="take-it-off"
          disabled={clear.isPending}
          onClick={() => clear.mutate()}
          className={css({
            background: 'none',
            border: 'none',
            padding: 0,
            color: '#4a56c9',
            fontWeight: 700,
            fontSize: '14px',
            cursor: 'pointer',
          })}
        >
          Take it off
        </button>
      </div>
      {clear.isError && (
        <div role="alert" className={css({ color: '#d9573e', fontSize: '13px', marginTop: '4px' })}>
          That did not go through. Try again.
        </div>
      )}
    </div>
  )
}
