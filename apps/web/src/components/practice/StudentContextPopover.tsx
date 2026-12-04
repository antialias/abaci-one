'use client'

/**
 * The kid's context popover: their dashboard, skills, notes, settings and
 * stuff, with the viewer's relationship card. Opened from the kid's name in
 * the practice sub-nav and from the kid's picture in the session's slim bar
 * (plan of record A41); the trigger is the caller's (`Popover.Trigger`)
 */

import * as Popover from '@radix-ui/react-popover'
import Link from 'next/link'
import { Z_INDEX } from '@/constants/zIndex'
import { css } from '../../../styled-system/css'
import { RelationshipCard } from './RelationshipCard'

export interface StudentContextPopoverContentProps {
  student: { id: string; name: string; emoji: string; color: string }
  isDark: boolean
  /** The viewer has a relationship with the kid: show its card */
  showRelationship: boolean
  /** Opens the kid's My Stuff (the modal is the caller's, so it outlives the popover) */
  onOpenStuff: () => void
}

export function StudentContextPopoverContent({
  student,
  isDark,
  showRelationship,
  onOpenStuff,
}: StudentContextPopoverContentProps) {
  return (
    <Popover.Portal>
      <Popover.Content
        data-component="student-context-popover"
        side="bottom"
        align="start"
        sideOffset={8}
        className={css({
          width: '260px',
          maxWidth: 'calc(100vw - 24px)',
          padding: '12px',
          borderRadius: '12px',
          backgroundColor: isDark ? 'gray.800' : 'white',
          border: '1px solid',
          borderColor: isDark ? 'gray.700' : 'gray.200',
          boxShadow: 'lg',
          zIndex: Z_INDEX.POPOVER,
          animation: 'fadeIn 0.15s ease',
          // A phone held sideways (Gitea #54): taller than the
          // screen under the bar, so it scrolls in the room it has
          '@media (orientation: landscape) and (max-height: 500px)': {
            maxHeight: 'var(--radix-popover-content-available-height)',
            overflowY: 'auto',
          },
        })}
      >
        <div
          className={css({
            display: 'flex',
            alignItems: 'center',
            gap: '0.75rem',
            marginBottom: '0.75rem',
          })}
        >
          <div
            className={css({
              width: '34px',
              height: '34px',
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '1.1rem',
              flexShrink: 0,
            })}
            style={{ backgroundColor: student.color }}
          >
            {student.emoji}
          </div>
          <div className={css({ minWidth: 0 })}>
            <div
              className={css({
                fontSize: '0.95rem',
                fontWeight: '600',
                color: isDark ? 'gray.100' : 'gray.800',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              })}
            >
              {student.name}
            </div>
            <div
              className={css({
                fontSize: '0.75rem',
                color: isDark ? 'gray.400' : 'gray.500',
              })}
            >
              Player context
            </div>
          </div>
        </div>

        <div className={css({ display: 'flex', flexDirection: 'column', gap: '0.35rem' })}>
          <Link
            href={`/practice/${student.id}/dashboard`}
            className={css({
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              padding: '0.45rem 0.6rem',
              borderRadius: '8px',
              textDecoration: 'none',
              fontSize: '0.85rem',
              color: isDark ? 'gray.200' : 'gray.700',
              _hover: {
                backgroundColor: isDark ? 'gray.700' : 'gray.100',
              },
            })}
          >
            <span>📊</span>
            <span>Practice dashboard</span>
          </Link>
          <Link
            href={`/practice/${student.id}/dashboard?tab=skills`}
            className={css({
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              padding: '0.45rem 0.6rem',
              borderRadius: '8px',
              textDecoration: 'none',
              fontSize: '0.85rem',
              color: isDark ? 'gray.200' : 'gray.700',
              _hover: {
                backgroundColor: isDark ? 'gray.700' : 'gray.100',
              },
            })}
          >
            <span>🧭</span>
            <span>Skills overview</span>
          </Link>
          <Link
            href={`/practice/${student.id}/dashboard?tab=notes`}
            className={css({
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              padding: '0.45rem 0.6rem',
              borderRadius: '8px',
              textDecoration: 'none',
              fontSize: '0.85rem',
              color: isDark ? 'gray.200' : 'gray.700',
              _hover: {
                backgroundColor: isDark ? 'gray.700' : 'gray.100',
              },
            })}
          >
            <span>📝</span>
            <span>Notes</span>
          </Link>
          <Link
            href={`/players/${student.id}/settings`}
            className={css({
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              padding: '0.45rem 0.6rem',
              borderRadius: '8px',
              textDecoration: 'none',
              fontSize: '0.85rem',
              color: isDark ? 'gray.200' : 'gray.700',
              _hover: {
                backgroundColor: isDark ? 'gray.700' : 'gray.100',
              },
            })}
          >
            <span>⚙️</span>
            <span>Player settings</span>
          </Link>
          <Popover.Close asChild>
            <button
              type="button"
              data-action="open-player-stuff"
              onClick={onOpenStuff}
              className={css({
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                width: '100%',
                padding: '0.45rem 0.6rem',
                borderRadius: '8px',
                border: 'none',
                background: 'none',
                textAlign: 'left',
                cursor: 'pointer',
                fontSize: '0.85rem',
                fontFamily: 'inherit',
                color: isDark ? 'gray.200' : 'gray.700',
                _hover: {
                  backgroundColor: isDark ? 'gray.700' : 'gray.100',
                },
              })}
            >
              <span>⭐</span>
              <span>My Stuff</span>
            </button>
          </Popover.Close>
        </div>

        {showRelationship && (
          <div className={css({ marginTop: '0.75rem' })}>
            <RelationshipCard playerId={student.id} compact />
          </div>
        )}

        <Popover.Arrow
          className={css({
            fill: isDark ? 'gray.800' : 'white',
          })}
        />
      </Popover.Content>
    </Popover.Portal>
  )
}
