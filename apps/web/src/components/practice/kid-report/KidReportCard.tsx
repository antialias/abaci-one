'use client'

/**
 * The kid's report on the dashboard (practice-kinds A58; the owner's sketches
 * `report-dive/page/report-page.html` and `focus/focus-sketch.html`). Three
 * depths in one card at the top of the Overview tab:
 *
 * - first glance: the headline, the Next session card, the five marks;
 * - one tap (the marks): the five lines, the "Read from…" sentence small
 *   at the top;
 * - two taps (a line's "Where this comes from"): only what the reading
 *   counts.
 *
 * "Make it the focus" shows only when a move is the focus and only to a
 * viewer with the start-session right; after the press, "The next session
 * will lean on this" and Undo. After a session that carried a request, what
 * it held (`readLean`), and "Make it the focus again" while the move is
 * still the focus. A request stored for another move (or while a line
 * leads) is shown with its own Undo, and the button then reads "Make this the
 * focus instead". Undo names the request it takes off. Every word comes from
 * `words.ts` and `cards.ts`.
 */

import { useState } from 'react'
import {
  FocusChangedError,
  useClearNextSessionFocus,
  useKidReport,
  useSetNextSessionFocus,
} from '@/hooks/useKidReport'
import type { LineId } from '@/lib/curriculum/kid-report/reading'
import {
  FOCUS_WORDS,
  type LeanWords,
  type LineWords,
  leanWords,
  type NextSessionWords,
  reportPageWords,
  storedRequestWords,
} from '@/lib/curriculum/kid-report/words'
import { css } from '../../../../styled-system/css'
import { MarkIcon, MARK_COLORS } from './MarkIcon'
import { CardAbacus, MoveCardView, rodsFor } from './MoveCardView'

type Depth = { at: 'glance' } | { at: 'lines' } | { at: 'from'; line: LineId }

const INK = '#1d2330'
const MUTED = '#667085'
const LINE = '#e6e2d9'
const DARK = '#22283a'
const ACCENT = '#4a56c9'
const BUTTON = '#ffd479'

const cardBox = css({
  background: '#fff',
  color: INK,
  borderRadius: '24px',
  border: `1px solid ${LINE}`,
  padding: { base: '18px 16px', sm: '22px 22px' },
  marginBottom: '1.25rem',
  textAlign: 'left',
  fontSize: '16px',
  lineHeight: 1.45,
})

const linkButton = css({
  background: 'none',
  border: 'none',
  padding: 0,
  color: ACCENT,
  fontWeight: 600,
  fontSize: '15px',
  cursor: 'pointer',
  textAlign: 'left',
})

export interface KidReportCardProps {
  studentId: string
  studentName: string
  emoji?: string
  color?: string
}

export function KidReportCard({ studentId, studentName, emoji, color }: KidReportCardProps) {
  const query = useKidReport(studentId)
  const [depth, setDepth] = useState<Depth>({ at: 'glance' })

  // Keeps the card's place while it loads, so what is below does not jump
  if (query.isPending) {
    return (
      <section
        data-component="kid-report"
        data-state="loading"
        aria-busy="true"
        className={cardBox}
        style={{ minHeight: 420 }}
      >
        <p className={css({ margin: 0, color: MUTED })}>Reading the report…</p>
      </section>
    )
  }
  if (query.isError || !query.data) {
    return (
      <section data-component="kid-report" data-state="error" className={cardBox}>
        <p className={css({ margin: 0, color: MUTED })}>The report could not be read just now.</p>
      </section>
    )
  }

  const data = query.data
  const words = reportPageWords(data.report, studentName, { timeZone: data.timeZone })

  if (depth.at === 'lines') {
    return (
      <section data-component="kid-report" data-depth="lines" className={cardBox}>
        <button
          type="button"
          data-action="back-to-glance"
          className={linkButton}
          onClick={() => setDepth({ at: 'glance' })}
        >
          ‹ {studentName}
        </button>
        <p
          data-element="read-from"
          className={css({ margin: '2px 0 6px', fontSize: '13.5px', color: MUTED })}
        >
          {words.about}
        </p>
        <ul className={css({ listStyle: 'none', margin: 0, padding: 0 })}>
          {words.lines.map((l, i) => (
            <li
              key={l.id}
              data-line={l.id}
              className={css({
                display: 'grid',
                gridTemplateColumns: '28px 1fr',
                gap: '0 8px',
                padding: '12px 0',
              })}
              style={{ borderTop: i === 0 ? 'none' : `1px solid ${LINE}` }}
            >
              <span className={css({ paddingTop: '2px' })}>
                <MarkIcon state={l.state} />
              </span>
              <div>
                <div>
                  <b>{l.name}</b>
                  <span className={css({ color: MUTED })}> · {l.stateWord}</span>
                </div>
                <p className={css({ margin: '2px 0 6px' })}>{l.say}</p>
                <button
                  type="button"
                  data-action="where-from"
                  className={linkButton}
                  onClick={() => setDepth({ at: 'from', line: l.id })}
                >
                  Where this comes from ›
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>
    )
  }

  if (depth.at === 'from') {
    const line = words.lines.find((l) => l.id === depth.line) as LineWords
    return (
      <section
        data-component="kid-report"
        data-depth="from"
        data-line={line.id}
        className={cardBox}
      >
        <button
          type="button"
          data-action="back-to-lines"
          className={linkButton}
          onClick={() => setDepth({ at: 'lines' })}
        >
          ‹ The five lines
        </button>
        <WhereFrom line={line} />
      </section>
    )
  }

  return (
    <section data-component="kid-report" data-depth="glance" className={cardBox}>
      <header
        className={css({
          display: 'grid',
          gridTemplateColumns: '48px 1fr',
          gap: '12px',
          alignItems: 'center',
          marginBottom: '14px',
        })}
      >
        <span
          aria-hidden
          className={css({
            width: '48px',
            height: '48px',
            borderRadius: '50%',
            display: 'grid',
            placeItems: 'center',
            fontSize: '24px',
          })}
          style={{ background: color ?? '#fde9c4' }}
        >
          {emoji ?? studentName.slice(0, 1)}
        </span>
        <h2
          data-element="headline"
          className={css({ margin: 0, fontSize: '22px', lineHeight: 1.2, fontWeight: 700 })}
        >
          {words.headline}
        </h2>
      </header>
      <NextSession data={data} words={words.next} why={words.why} studentId={studentId} />
      <button
        type="button"
        data-action="open-lines"
        aria-label="The five lines"
        onClick={() => setDepth({ at: 'lines' })}
        className={css({
          display: 'grid',
          gridTemplateColumns: 'repeat(5, 1fr) 16px',
          alignItems: 'center',
          width: '100%',
          marginTop: '14px',
          paddingTop: '14px',
          background: 'none',
          border: 'none',
          borderTop: `1px solid ${LINE}`,
          cursor: 'pointer',
          color: INK,
        })}
      >
        {words.lines.map((l) => (
          <span
            key={l.id}
            data-mark-of={l.id}
            className={css({
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '6px',
              fontSize: '13.5px',
              color: MUTED,
            })}
          >
            <MarkIcon state={l.state} size={22} />
            {l.short}
          </span>
        ))}
        <span className={css({ color: MUTED, fontSize: '18px' })}>›</span>
      </button>
    </section>
  )
}

// ============================================================================
// The Next session card, with "Make it the focus"
// ============================================================================

const darkCard = css({
  background: DARK,
  color: '#fff',
  borderRadius: '18px',
  padding: '16px',
  display: 'flex',
  flexDirection: 'column',
  gap: '10px',
})

const eyebrow = css({
  fontSize: '12px',
  fontWeight: 700,
  letterSpacing: '0.08em',
  textTransform: 'uppercase',
  color: '#b8bfd3',
})

const yellowButton = css({
  background: BUTTON,
  color: INK,
  border: 'none',
  borderRadius: '999px',
  padding: '8px 16px',
  fontWeight: 700,
  fontSize: '15px',
  cursor: 'pointer',
  _disabled: { opacity: 0.6, cursor: 'default' },
})

const yellowLink = css({
  background: 'none',
  border: 'none',
  padding: 0,
  color: BUTTON,
  fontWeight: 700,
  fontSize: '15px',
  cursor: 'pointer',
})

function NextSession({
  data,
  words,
  why,
  studentId,
}: {
  data: NonNullable<ReturnType<typeof useKidReport>['data']>
  words: NextSessionWords
  why: string | null
  studentId: string
}) {
  const [showCard, setShowCard] = useState(false)
  const setFocus = useSetNextSessionFocus(studentId)
  const clearFocus = useClearNextSessionFocus(studentId)
  const busy = setFocus.isPending || clearFocus.isPending

  const focus = data.report.focus
  const move = focus.kind === 'move' ? focus.move.skillId : null
  const request = data.focusRequest
  const pending = move !== null && request?.skillId === move
  // A request stored for another move, or while a line leads: shown, never
  // silently replaced
  const other = request && !pending ? request : null
  const last = data.lastLean?.isLastSession ? data.lastLean : null
  const lean = last && !pending ? leanWords(last.lean) : null
  const leanIsThisMove = lean !== null && last?.lean.skillId === move
  const card = words.card

  const press = () => move && setFocus.mutate(move)
  const undo = () => request && clearFocus.mutate(request.id)
  const failed = setFocus.isError || clearFocus.isError
  const changed = clearFocus.error instanceof FocusChangedError
  const label = other ? FOCUS_WORDS.instead : leanIsThisMove ? FOCUS_WORDS.again : FOCUS_WORDS.make

  const actions = move !== null && (
    <div className={css({ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' })}>
      {pending ? (
        <div
          data-element="focus-pending"
          className={css({ display: 'flex', flexDirection: 'column', gap: '4px' })}
        >
          <span className={css({ color: '#8fe3b5', fontWeight: 700 })}>
            ✓ {FOCUS_WORDS.pending}
          </span>
          {data.canStart && (
            <button
              type="button"
              data-action="undo-focus"
              disabled={busy}
              className={yellowLink}
              style={{ alignSelf: 'flex-start' }}
              onClick={undo}
            >
              {FOCUS_WORDS.undo}
            </button>
          )}
        </div>
      ) : (
        data.canStart && (
          <button
            type="button"
            data-action="make-it-the-focus"
            disabled={busy}
            className={yellowButton}
            onClick={press}
          >
            {label}
          </button>
        )
      )}
      {card && (
        <button
          type="button"
          data-action="show-me-how"
          aria-expanded={showCard}
          className={yellowLink}
          onClick={() => setShowCard((s) => !s)}
        >
          Show me how ›
        </button>
      )}
    </div>
  )

  return (
    <div className={css({ display: 'flex', flexDirection: 'column', gap: '12px' })}>
      {lean && leanIsThisMove ? (
        <div
          data-element="next-session"
          data-lean={lean.leaned ? 'leaned' : 'could-not'}
          className={darkCard}
        >
          <LeanBody lean={lean} />
          {actions}
        </div>
      ) : (
        <div data-element="next-session" className={darkCard}>
          <div className={eyebrow}>Next session</div>
          {words.title && (
            <h3 className={css({ margin: 0, fontSize: '19px', lineHeight: 1.25, fontWeight: 700 })}>
              {words.title}
            </h3>
          )}
          {card && (
            <div
              data-element="next-picture"
              className={css({
                background: '#fff',
                color: INK,
                borderRadius: '12px',
                padding: '10px 12px',
                display: 'grid',
                gridTemplateColumns: 'auto auto auto 1fr',
                alignItems: 'center',
                gap: '8px',
              })}
            >
              <CardAbacus value={card.values[0]} columns={rodsFor(card.values)} scale={0.55} />
              <span className={css({ color: '#98a2b3' })}>→</span>
              <CardAbacus
                value={card.values[card.values.length - 1]}
                columns={rodsFor(card.values)}
                scale={0.55}
              />
              <span className={css({ fontSize: '15px' })}>
                <b>{card.sum}:</b> “{card.say}”
              </span>
            </div>
          )}
          <p
            className={css({
              margin: 0,
              fontSize: words.title ? '15px' : '17px',
              color: words.title ? '#d5d9e4' : '#fff',
            })}
          >
            {words.body}
          </p>
          {why && (
            <p className={css({ margin: 0, fontSize: '14.5px', color: '#b8bfd3' })}>Why: {why}</p>
          )}
          {actions}
        </div>
      )}
      {other && (
        <div
          data-element="focus-stored"
          className={darkCard}
          style={{ flexDirection: 'row', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}
        >
          <span className={css({ fontWeight: 700 })}>{storedRequestWords(other)}</span>
          {data.canStart && (
            <button
              type="button"
              data-action="undo-focus"
              disabled={busy}
              className={yellowLink}
              onClick={undo}
            >
              {FOCUS_WORDS.undo}
            </button>
          )}
        </div>
      )}
      {lean && !leanIsThisMove && (
        <div
          data-element="last-lean"
          data-lean={lean.leaned ? 'leaned' : 'could-not'}
          className={darkCard}
        >
          <LeanBody lean={lean} />
        </div>
      )}
      {failed && (
        <p role="alert" className={css({ margin: 0, color: MARK_COLORS.no, fontSize: '14px' })}>
          {changed ? FOCUS_WORDS.changed : FOCUS_WORDS.failed}
        </p>
      )}
      {showCard && card && <MoveCardView card={card} />}
    </div>
  )
}

function LeanBody({ lean }: { lean: LeanWords }) {
  return (
    <>
      <div className={eyebrow}>{lean.heading}</div>
      <h3 className={css({ margin: 0, fontSize: '19px', lineHeight: 1.25, fontWeight: 700 })}>
        {lean.moveName}
      </h3>
      {lean.lines.map((l, i) => (
        <p
          key={l}
          className={css({ margin: 0, fontSize: '15px', color: i === 0 ? '#fff' : '#d5d9e4' })}
        >
          {l}
        </p>
      ))}
    </>
  )
}

// ============================================================================
// Two taps: where a line comes from
// ============================================================================

function Bar({ right, of }: { right: number; of: number }) {
  const share = of > 0 ? right / of : 0
  return (
    <span
      aria-hidden
      className={css({
        display: 'block',
        height: '6px',
        borderRadius: '3px',
        background: '#e9e6df',
        marginTop: '4px',
        overflow: 'hidden',
      })}
    >
      <span
        className={css({ display: 'block', height: '100%', background: '#6b7590' })}
        style={{ width: `${Math.round(share * 100)}%` }}
      />
    </span>
  )
}

function WhereFrom({ line }: { line: LineWords }) {
  return (
    <div
      className={css({ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '4px' })}
    >
      <h3
        className={css({
          margin: 0,
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          fontSize: '18px',
          fontWeight: 700,
        })}
      >
        <MarkIcon state={line.state} />
        {line.name}
      </h3>
      {line.offDays.length > 0 && (
        <>
          <p className={css({ margin: 0 })}>{line.say}</p>
          {line.offDays.map((d) => (
            <div
              key={d}
              data-element="off-day"
              className={css({
                display: 'flex',
                gap: '10px',
                alignItems: 'center',
                background: '#fdf0eb',
                borderRadius: '12px',
                padding: '10px 14px',
              })}
            >
              <MarkIcon state="not-yet" />
              <span>
                <b>The off day:</b> {d}.
              </span>
            </div>
          ))}
        </>
      )}
      <p className={css({ margin: 0 })}>{line.from}</p>
      {line.gaps.length > 0 && (
        <table
          data-element="gaps"
          className={css({ width: '100%', borderCollapse: 'collapse', fontSize: '15px' })}
        >
          <thead>
            <tr className={css({ color: MUTED, fontSize: '13.5px', textAlign: 'left' })}>
              <th className={css({ fontWeight: 600, padding: '6px 4px' })}>The biggest gaps</th>
              <th className={css({ fontWeight: 600, padding: '6px 4px', width: '28%' })}>
                Right with it
              </th>
              <th className={css({ fontWeight: 600, padding: '6px 4px', width: '28%' })}>
                Right without
              </th>
            </tr>
          </thead>
          <tbody>
            {line.gaps.map((g) => (
              <tr
                key={g.skillId}
                data-stands-out={g.standsOut ? 'true' : undefined}
                style={
                  g.standsOut
                    ? { background: '#fdf0eb', boxShadow: `inset 3px 0 0 ${MARK_COLORS.no}` }
                    : undefined
                }
                className={css({ borderTop: `1px solid ${LINE}`, verticalAlign: 'top' })}
              >
                <td className={css({ padding: '10px 8px' })}>{g.name}</td>
                <td className={css({ padding: '10px 4px' })}>
                  <b>
                    {g.with.right} of {g.with.of}
                  </b>
                  <Bar {...g.with} />
                </td>
                <td className={css({ padding: '10px 4px' })}>
                  <b>
                    {g.without.right} of {g.without.of}
                  </b>
                  <Bar {...g.without} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {(line.halves.length > 0 || line.halvesNote) && (
        <dl
          data-element="halves"
          className={css({
            display: 'grid',
            gridTemplateColumns: 'auto 1fr',
            gap: '8px 14px',
            margin: 0,
            paddingTop: '12px',
            borderTop: `1px solid ${LINE}`,
            fontSize: '15px',
          })}
        >
          {line.halves.map((h) => (
            <div key={h.label} className={css({ display: 'contents' })}>
              <dt className={css({ fontWeight: 700 })}>{h.label}</dt>
              <dd className={css({ margin: 0 })}>{h.value}</dd>
            </div>
          ))}
          {line.halvesNote && (
            <dd className={css({ margin: 0, gridColumn: '1 / -1', color: MUTED })}>
              {line.halvesNote}
            </dd>
          )}
        </dl>
      )}
    </div>
  )
}
