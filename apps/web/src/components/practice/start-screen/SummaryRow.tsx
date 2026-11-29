'use client'

/**
 * The collapsed dialog's summary (practice-kinds A28.11 `SummaryRow`, pictures
 * 1 and 6; was `SessionConfigSummary`): `20 min • ~84 problems • 🎮 5m ▼`
 * (C1), then the plan as a small strip, `{emoji} {n}m` per part with `🎮`
 * where a game follows (C2). Tapping it opens the settings.
 */

import { useTheme } from '@/contexts/ThemeContext'
import { css } from '../../../../styled-system/css'
import { useStartPracticeModal } from '../StartPracticeModalContext'
import { tileMinutes } from './plan-view'

export function SummaryRow() {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const {
    durationMinutes,
    estimatedProblems,
    planView,
    isExpanded,
    setIsExpanded,
    gameBreakEnabled,
    gameBreakMinutes,
    showGameBreakSettings,
  } = useStartPracticeModal()

  return (
    <div
      data-section="config-summary"
      className={css({
        overflow: 'hidden',
        transition: 'all 0.3s ease',
      })}
      style={{
        maxHeight: isExpanded ? '0px' : '240px',
        opacity: isExpanded ? 0 : 1,
      }}
    >
      <button
        type="button"
        data-action="expand-config"
        onClick={() => setIsExpanded(true)}
        className={css({
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'stretch',
          gap: '0.75rem',
          background: 'none',
          border: 'none',
          padding: '1rem',
          cursor: 'pointer',
          transition: 'background-color 0.15s ease',
          _hover: {
            backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.02)',
          },
          '@media (max-width: 480px), (max-height: 700px)': {
            padding: '0.75rem',
            gap: '0.5rem',
          },
        })}
      >
        <div
          data-element="summary-row"
          className={css({
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.75rem',
            '@media (max-width: 480px), (max-height: 700px)': {
              gap: '0.5rem',
            },
          })}
        >
          {/* Duration */}
          <div data-element="duration-summary" className={css({ textAlign: 'center' })}>
            <div
              data-value="duration-minutes"
              className={css({
                fontSize: '1.5rem',
                fontWeight: 'bold',
                color: isDark ? 'blue.300' : 'blue.600',
                lineHeight: 1,
                '@media (max-width: 480px), (max-height: 700px)': {
                  fontSize: '1.25rem',
                },
              })}
            >
              {durationMinutes}
            </div>
            <div
              data-label="duration"
              className={css({
                fontSize: '0.6875rem',
                color: isDark ? 'gray.500' : 'gray.500',
                marginTop: '0.125rem',
              })}
            >
              min
            </div>
          </div>

          <div
            className={css({
              fontSize: '0.875rem',
              color: isDark ? 'gray.600' : 'gray.300',
            })}
          >
            •
          </div>

          {/* Problems */}
          <div data-element="problems-summary" className={css({ textAlign: 'center' })}>
            <div
              data-value="problems-count"
              className={css({
                fontSize: '1.5rem',
                fontWeight: 'bold',
                color: isDark ? 'green.300' : 'green.600',
                lineHeight: 1,
                '@media (max-width: 480px), (max-height: 700px)': {
                  fontSize: '1.25rem',
                },
              })}
            >
              ~{estimatedProblems}
            </div>
            <div
              data-label="problems"
              className={css({
                fontSize: '0.6875rem',
                color: isDark ? 'gray.500' : 'gray.500',
                marginTop: '0.125rem',
                '@media (max-width: 480px), (max-height: 700px)': {
                  fontSize: '0.625rem',
                },
              })}
            >
              problems
            </div>
          </div>

          {/* Game break indicator (only when breaks are possible) */}
          {showGameBreakSettings && (
            <>
              <div
                className={css({
                  fontSize: '0.875rem',
                  color: isDark ? 'gray.600' : 'gray.300',
                  '@media (max-width: 480px), (max-height: 700px)': {
                    fontSize: '0.75rem',
                  },
                })}
              >
                •
              </div>
              <div
                data-element="game-break-summary"
                data-enabled={gameBreakEnabled}
                className={css({
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '0',
                })}
              >
                <span
                  data-element="game-break-icon"
                  className={css({
                    fontSize: '1.25rem',
                    lineHeight: 1,
                    '@media (max-width: 480px), (max-height: 700px)': {
                      fontSize: '1rem',
                    },
                  })}
                  style={{
                    opacity: gameBreakEnabled ? 1 : 0.35,
                    filter: gameBreakEnabled ? 'none' : 'grayscale(100%)',
                  }}
                >
                  🎮
                </span>
                <span
                  data-element="game-break-status"
                  className={css({
                    fontSize: '0.6875rem',
                    fontWeight: '600',
                    lineHeight: 1,
                    marginTop: '0.125rem',
                    '@media (max-width: 480px), (max-height: 700px)': {
                      fontSize: '0.625rem',
                    },
                  })}
                  style={{
                    color: gameBreakEnabled
                      ? isDark
                        ? '#fbbf24'
                        : '#d97706'
                      : isDark
                        ? '#6b7280'
                        : '#9ca3af',
                  }}
                >
                  {gameBreakEnabled ? `${gameBreakMinutes}m` : 'off'}
                </span>
              </div>
            </>
          )}

          {/* Expand indicator */}
          <div
            data-element="expand-indicator"
            className={css({
              marginLeft: '0.25rem',
              fontSize: '0.625rem',
              color: isDark ? 'gray.500' : 'gray.400',
              '@media (max-width: 480px), (max-height: 700px)': {
                fontSize: '0.5rem',
                marginLeft: '0.125rem',
              },
            })}
          >
            ▼
          </div>
        </div>
        <SummaryStrip />
      </button>
    </div>
  )
}

/** The plan in its small form (C2): `{emoji} {n}m` per part, `🎮` where a game follows. */
function SummaryStrip() {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const { planView, gameBreakEnabled, showGameBreakSettings } = useStartPracticeModal()
  const parts = planView.parts
  return (
    <div
      data-element="summary-strip"
      className={css({ display: 'flex', alignItems: 'center', gap: '4px', minWidth: 0 })}
    >
      {parts.map((view, i) => {
        const sitting = view.sitsOut !== null
        const game =
          showGameBreakSettings && gameBreakEnabled && view.part.gameAfter && i < parts.length - 1
        return (
          <div key={view.key} className={css({ display: 'contents' })}>
            <div
              data-element="summary-tile"
              data-part={view.key}
              data-sitting-out={sitting || undefined}
              role="img"
              aria-label={
                sitting ? `${view.name}, sits out` : `${view.name}, ${tileMinutes(view)} min`
              }
              className={css({
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.25rem',
                // A tile is never narrower than its emoji and minutes (picture 6)
                minWidth: 'max-content',
                height: '2.5rem',
                padding: '0 0.25rem',
                borderRadius: '8px',
                border: '1px solid',
                fontSize: '0.8125rem',
                fontWeight: '600',
                whiteSpace: 'nowrap',
              })}
              style={{
                flex: `${sitting ? 0.5 : view.minutes} 1 0`,
                backgroundColor: isDark ? 'rgba(34, 197, 94, 0.12)' : 'rgba(22, 163, 74, 0.08)',
                borderColor: isDark ? 'rgba(34, 197, 94, 0.25)' : 'rgba(22, 163, 74, 0.15)',
                color: isDark ? '#22c55e' : '#16a34a',
                opacity: sitting ? 0.4 : 1,
              }}
            >
              <span className={css({ fontSize: '0.875rem', lineHeight: 1 })}>{view.emoji}</span>
              {!sitting && <span>{tileMinutes(view)}m</span>}
            </div>
            {game && (
              <span
                data-element="summary-game"
                aria-hidden="true"
                className={css({ fontSize: '0.75rem', lineHeight: 1, flexShrink: 0 })}
              >
                🎮
              </span>
            )}
          </div>
        )
      })}
    </div>
  )
}
