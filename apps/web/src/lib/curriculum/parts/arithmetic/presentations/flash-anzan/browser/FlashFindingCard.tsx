'use client'

/**
 * The session summary's card for a Flash part that looked for the kid's
 * level (A47, picture 3, approved by the owner): what it found and why it
 * looked. The heading, the problems and the time in plain words, one mark per
 * problem (right a green disc with a white ✓, missed a grey disc with a grey
 * ×: never red, the owner's rule), the three dials as the start screen's
 * panel names them with a grey note beside each, the reason and the last
 * line. Drawn from `flashFindingSummaryOf` (`../summary`); `<Name>` filled
 * as the panel fills it ("your child" without a name).
 */

import { fillName } from '@/components/practice/start-screen/DialsPanel'
import { useTheme } from '@/contexts/ThemeContext'
import { css } from '../../../../../../../../styled-system/css'
import { aboutTimeOf, type FlashFindingSummary, flashNoteLine, flashReasonLine } from '../summary'

export interface FlashFindingCardProps {
  summary: FlashFindingSummary
  /** The kid's name; none = "your child" */
  name?: string
}

const problemsWord = (n: number) => (n === 1 ? '1 problem' : `${n} problems`)

export function FlashFindingCard({ summary, name }: FlashFindingCardProps) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const fill = (text: string) => fillName(text, name)
  const { finished, marks } = summary
  const heading = finished ? "Flash found <Name>'s level" : "Flash is still finding <Name>'s level"
  const grey = isDark ? 'gray.400' : 'gray.500'

  return (
    <section
      data-component="flash-finding-card"
      data-finished={finished ? 'true' : 'false'}
      className={css({
        padding: { base: '1.25rem', md: '1.75rem' },
        borderRadius: '16px',
        border: '1px solid',
        borderColor: isDark ? 'gray.700' : 'gray.200',
        backgroundColor: isDark ? 'gray.800' : 'white',
      })}
    >
      <h3
        data-element="flash-finding-heading"
        className={css({
          display: 'flex',
          alignItems: 'center',
          gap: '0.6rem',
          fontSize: { base: '1.3rem', md: '1.6rem' },
          fontWeight: 'bold',
          lineHeight: 1.2,
          color: isDark ? 'gray.100' : 'gray.900',
        })}
      >
        <span aria-hidden="true">⚡</span>
        <span>{fill(heading)}</span>
      </h3>
      <p
        data-element="flash-finding-count"
        className={css({ marginTop: '0.5rem', fontSize: '1.05rem', color: grey })}
      >
        {problemsWord(marks.length)}, {aboutTimeOf(summary.spanMs)}.
      </p>

      {marks.length > 0 && (
        <ol
          data-element="flash-finding-marks"
          className={css({
            display: 'flex',
            flexWrap: 'wrap',
            // Eight fit one row on a phone, as in the picture on a wide screen
            gap: { base: '0.6rem 0.4rem', md: '0.9rem 1.1rem' },
            marginTop: '1.25rem',
            listStyle: 'none',
            padding: 0,
          })}
        >
          {marks.map((mark, i) => (
            <li
              key={i}
              data-element="flash-finding-mark"
              data-right={mark.right ? 'true' : 'false'}
              aria-label={`Problem ${i + 1}: ${mark.right ? 'right' : 'missed'}`}
              className={css({
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '0.4rem',
              })}
            >
              <span
                data-element="flash-finding-disc"
                className={css({
                  width: { base: '1.85rem', md: '2.5rem' },
                  height: { base: '1.85rem', md: '2.5rem' },
                  borderRadius: '50%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: { base: '0.95rem', md: '1.2rem' },
                  fontWeight: 'bold',
                  lineHeight: 1,
                })}
                style={
                  mark.right
                    ? { backgroundColor: '#22c55e', color: '#ffffff' }
                    : {
                        backgroundColor: isDark ? '#374151' : '#e5e7eb',
                        color: isDark ? '#9ca3af' : '#4b5563',
                      }
                }
              >
                {mark.right ? '✓' : '×'}
              </span>
              <span
                aria-hidden="true"
                className={css({
                  fontSize: { base: '0.8rem', md: '0.95rem' },
                  color: isDark ? 'gray.400' : 'gray.600',
                })}
              >
                {i + 1}
              </span>
            </li>
          ))}
        </ol>
      )}

      <div
        data-element="flash-finding-dials"
        className={css({
          display: 'grid',
          gridTemplateColumns: 'auto auto 1fr',
          columnGap: { base: '0.75rem', md: '2.5rem' },
          rowGap: '1rem',
          alignItems: 'baseline',
          marginTop: '1.25rem',
          paddingY: '1.25rem',
          borderTopWidth: '1px',
          borderBottomWidth: '1px',
          borderTopStyle: 'solid',
          borderBottomStyle: 'solid',
          borderTopColor: isDark ? 'gray.700' : 'gray.200',
          borderBottomColor: isDark ? 'gray.700' : 'gray.200',
        })}
      >
        {summary.dials.map((dial) => {
          const note = flashNoteLine(dial.note)
          return (
            <div
              key={dial.id}
              data-element="flash-finding-dial"
              data-dial={dial.id}
              className={css({ display: 'contents' })}
            >
              <span
                className={css({
                  fontSize: { base: '0.7rem', md: '0.8rem' },
                  fontWeight: '600',
                  letterSpacing: { base: '0.08em', md: '0.12em' },
                  textTransform: 'uppercase',
                  color: isDark ? 'gray.400' : 'gray.600',
                })}
              >
                {dial.label}
              </span>
              <span
                data-element="flash-finding-value"
                className={css({
                  fontSize: { base: '1.25rem', md: '1.75rem' },
                  fontWeight: 'bold',
                  whiteSpace: 'nowrap',
                  color: isDark ? 'gray.100' : 'gray.900',
                })}
              >
                {dial.valueLabel}
              </span>
              <span
                data-element="flash-finding-note"
                className={css({ fontSize: { base: '0.875rem', md: '1rem' }, color: grey })}
              >
                {dial.note?.kind === 'missed-at' ? (
                  // A narrow card breaks after "missed at", never inside "23 + 50"
                  <>
                    missed at{' '}
                    <span className={css({ whiteSpace: 'nowrap' })}>{dial.note.label}</span>
                  </>
                ) : note ? (
                  fill(note)
                ) : (
                  ''
                )}
              </span>
            </div>
          )
        })}
      </div>

      <p
        data-element="flash-finding-reason"
        className={css({ marginTop: '1.1rem', fontSize: '1rem', color: grey })}
      >
        {fill(flashReasonLine(summary.reason, summary.gapWeeks))}
      </p>
      <p
        data-element="flash-finding-next"
        className={css({ marginTop: '0.5rem', fontSize: '1rem', color: grey })}
      >
        {finished
          ? 'From here the level moves a step at a time by itself.'
          : 'It carries on next time.'}
      </p>
    </section>
  )
}
