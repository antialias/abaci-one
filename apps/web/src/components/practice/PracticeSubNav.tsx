'use client'

import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import * as Popover from '@radix-ui/react-popover'
import Link from 'next/link'
import { useMemo, useState } from 'react'
import { EnrollChildModal } from '@/components/classroom/EnrollChildModal'
import { FamilyCodeDisplay } from '@/components/family'
import { PlayerStuffModal } from '@/components/my-stuff/PlayerStuffModal'
import { Z_INDEX } from '@/constants/zIndex'
import { useTheme } from '@/contexts/ThemeContext'
import { useActiveSessionPlan } from '@/hooks/useSessionPlan'
import { type StudentActionData, useStudentActions } from '@/hooks/useStudentActions'
import { useStudentStakeholders } from '@/hooks/useStudentStakeholders'
import { css } from '../../../styled-system/css'
import { NavBannerSlot } from './BannerSlots'
import { RelationshipSummary } from './RelationshipBadge'
import { StudentContextPopoverContent } from './StudentContextPopover'
import { ACTION_DEFINITIONS } from './studentActions'

interface PracticeSubNavProps {
  /** Student info for the nav */
  student: {
    id: string
    name: string
    emoji: string
    color: string
    /** Optional: needed for action menu (archive/unarchive) */
    isArchived?: boolean
  }
  /** Current page context (shown as subtle label) */
  pageContext?: 'dashboard' | 'configure' | 'summary' | 'resume'
  /** Optional callback when observe session is clicked */
  onObserveSession?: (sessionId: string) => void
}

/**
 * Practice Sub-Navigation Bar
 *
 * A sticky sub-navigation bar that appears below the main nav on all
 * student-scoped practice pages. Features:
 * - Student avatar link + name popover with context links
 * - Consistent visual identity across all practice pages
 *
 * A live session has its own slim bar instead (`SessionBar`, plan of record A41).
 */
export function PracticeSubNav({ student, pageContext, onObserveSession }: PracticeSubNavProps) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'

  const isOnDashboard = pageContext === 'dashboard'

  // Mini "My Stuff" modal — summoned from the student-context popover. State
  // lives here (outside the popover) so the modal survives the popover closing.
  const [showStuffModal, setShowStuffModal] = useState(false)

  // Stakeholder data for relationship popover
  const { data: stakeholdersData } = useStudentStakeholders(student.id)
  const viewerRelationship = stakeholdersData?.viewerRelationship ?? null
  const stakeholders = stakeholdersData?.stakeholders ?? null
  const hasOtherStakeholders =
    (stakeholders?.parents.filter((p) => !p.isMe).length ?? 0) > 0 ||
    (stakeholders?.enrolledClassrooms.length ?? 0) > 0

  // Check for active session (for "Watch Session" action when not our own session)
  const { data: activeSession } = useActiveSessionPlan(student.id)
  const hasActiveSession = !!activeSession

  // Build StudentActionData for the action menu
  const studentActionData: StudentActionData = useMemo(() => {
    const relationship = viewerRelationship
      ? {
          isMyChild: viewerRelationship.type === 'parent',
          isEnrolled: viewerRelationship.type === 'teacher',
          isPresent: viewerRelationship.type === 'observer',
          enrollmentStatus: null,
        }
      : undefined

    return {
      id: student.id,
      name: student.name,
      isArchived: student.isArchived,
      relationship,
      activity: hasActiveSession
        ? {
            status: 'practicing',
            sessionId: activeSession?.id,
          }
        : undefined,
    }
  }, [
    student.id,
    student.name,
    student.isArchived,
    viewerRelationship,
    hasActiveSession,
    activeSession?.id,
  ])

  // Use student actions hook for menu logic
  const { actions, handlers, modals, classrooms } = useStudentActions(studentActionData, {
    onObserveSession,
  })

  // Check if we have any actions to show
  const hasAnyAction =
    actions.startPractice ||
    actions.watchSession ||
    actions.enterClassroom ||
    actions.leaveClassroom ||
    actions.enrollInClassroom ||
    actions.shareAccess ||
    actions.archive ||
    actions.unarchive

  return (
    <nav
      data-component="practice-sub-nav"
      data-context={pageContext}
      className={css({
        // Stick below the main nav when scrolling
        position: 'sticky',
        top: 'var(--app-nav-height)',
        zIndex: 90,
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: isDark ? 'gray.900' : 'gray.100',
        borderBottom: '1px solid',
        borderColor: isDark ? 'gray.800' : 'gray.200',
        boxShadow: 'sm',
        maxWidth: '100vw',
      })}
    >
      {/* Main row */}
      <div
        data-element="sub-nav-main-row"
        className={css({
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: { base: '0.5rem', md: '1rem' },
          padding: { base: '0.5rem 0.75rem', md: '0.75rem 1.5rem' },
          overflow: 'hidden',
        })}
      >
        {/* Left: Student identity with clear visual zones */}
        <div
          data-element="student-nav-link"
          className={css({
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            borderRadius: '8px',
            padding: '0.375rem',
            marginLeft: '-0.375rem',
            transition: 'all 0.15s ease',
            backgroundColor: isOnDashboard ? (isDark ? 'gray.800' : 'white') : 'transparent',
            _hover: {
              backgroundColor: isDark ? 'gray.800' : 'white',
            },
          })}
        >
          {/* Zone 1: Avatar - links to dashboard */}
          <Link
            href={`/practice/${student.id}/dashboard`}
            className={css({
              display: 'flex',
              textDecoration: 'none',
              flexShrink: 0,
              borderRadius: '50%',
              transition: 'transform 0.15s ease, box-shadow 0.15s ease',
              _hover: {
                transform: 'scale(1.05)',
                boxShadow: '0 2px 8px rgba(0, 0, 0, 0.15)',
              },
            })}
            aria-label={`${student.name}'s dashboard`}
          >
            <div
              data-element="student-avatar"
              className={css({
                width: '36px',
                height: '36px',
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '1.25rem',
              })}
              style={{ backgroundColor: student.color }}
            >
              {student.emoji}
            </div>
          </Link>

          {/* Zone 2: Name + relationship info */}
          <div
            className={css({
              display: 'flex',
              flexDirection: 'column',
              gap: '0',
              minWidth: 0,
              flex: 1,
            })}
          >
            <Popover.Root>
              <Popover.Trigger asChild>
                <button
                  type="button"
                  className={css({
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    gap: '2px',
                    textAlign: 'left',
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    cursor: 'pointer',
                    minWidth: 0,
                    // A phone held sideways (Gitea #54): a long name ends in
                    // an ellipsis at the width of "Back to dashboard", so the
                    // progress marks keep their room
                    '@media (orientation: landscape) and (max-height: 500px)': {
                      maxWidth: '8.5rem',
                    },
                  })}
                  aria-label={`Open ${student.name} menu`}
                >
                  <span
                    className={css({
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      fontSize: '0.9375rem',
                      fontWeight: '600',
                      color: isDark ? 'gray.100' : 'gray.800',
                      lineHeight: '1.2',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      '@media (orientation: landscape) and (max-height: 500px)': {
                        display: 'block',
                        maxWidth: '100%',
                      },
                    })}
                  >
                    {student.name}
                    <span
                      className={css({
                        fontSize: '0.75rem',
                        opacity: 0.6,
                      })}
                      aria-hidden="true"
                    >
                      ▾
                    </span>
                  </span>

                  {viewerRelationship && viewerRelationship.type !== 'none' ? (
                    <RelationshipSummary
                      type={viewerRelationship.type}
                      classroomName={viewerRelationship.classroomName}
                      otherStakeholders={
                        hasOtherStakeholders
                          ? {
                              parents: stakeholders?.parents.filter((p) => !p.isMe).length ?? 0,
                              teachers: stakeholders?.enrolledClassrooms.length ?? 0,
                            }
                          : undefined
                      }
                      className={css({
                        fontSize: '0.6875rem !important',
                        opacity: 0.75,
                      })}
                    />
                  ) : (
                    <span
                      className={css({
                        fontSize: '0.6875rem',
                        color: isDark ? 'gray.500' : 'gray.500',
                        textTransform: 'uppercase',
                        letterSpacing: '0.05em',
                      })}
                    >
                      {isOnDashboard ? 'Dashboard' : 'Back to dashboard'}
                    </span>
                  )}
                </button>
              </Popover.Trigger>

              <StudentContextPopoverContent
                student={student}
                isDark={isDark}
                showRelationship={!!viewerRelationship && viewerRelationship.type !== 'none'}
                onOpenStuff={() => setShowStuffModal(true)}
              />
            </Popover.Root>
          </div>

          {/* Zone 3: Actions menu button - separate, clearly clickable */}
          {hasAnyAction && (
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  data-element="student-actions-trigger"
                  className={css({
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: '28px',
                    height: '28px',
                    borderRadius: '6px',
                    border: '1px solid',
                    borderColor: isDark ? 'gray.700' : 'gray.300',
                    backgroundColor: isDark ? 'gray.800' : 'white',
                    color: isDark ? 'gray.400' : 'gray.500',
                    fontSize: '1rem',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                    flexShrink: 0,
                    _hover: {
                      backgroundColor: isDark ? 'gray.700' : 'gray.100',
                      borderColor: isDark ? 'gray.600' : 'gray.400',
                      color: isDark ? 'gray.200' : 'gray.700',
                    },
                    _focus: {
                      outline: '2px solid',
                      outlineColor: isDark ? 'blue.500' : 'blue.400',
                      outlineOffset: '2px',
                    },
                  })}
                  aria-label="Student actions"
                >
                  ⋮
                </button>
              </DropdownMenu.Trigger>

              {/* Action menu dropdown */}
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  data-component="student-action-menu"
                  className={css({
                    minWidth: '200px',
                    backgroundColor: isDark ? 'gray.800' : 'white',
                    borderRadius: '8px',
                    border: '1px solid',
                    borderColor: isDark ? 'gray.700' : 'gray.200',
                    padding: '4px',
                    boxShadow: 'lg',
                    zIndex: Z_INDEX.DROPDOWN,
                    animation: 'fadeIn 0.15s ease',
                  })}
                  sideOffset={8}
                  align="end"
                >
                  {/* Go to Dashboard - when not on dashboard */}
                  {!isOnDashboard && (
                    <DropdownMenu.Item
                      className={menuItemStyles(isDark)}
                      onSelect={() => {
                        window.location.href = `/practice/${student.id}/dashboard`
                      }}
                    >
                      <span>📊</span>
                      <span>Go to Dashboard</span>
                    </DropdownMenu.Item>
                  )}

                  {/* Practice actions */}
                  {actions.startPractice && (
                    <DropdownMenu.Item
                      className={menuItemStyles(isDark)}
                      onSelect={handlers.startPractice}
                    >
                      <span>{ACTION_DEFINITIONS.startPractice.icon}</span>
                      <span>{ACTION_DEFINITIONS.startPractice.label}</span>
                    </DropdownMenu.Item>
                  )}

                  {actions.watchSession && (
                    <DropdownMenu.Item
                      className={menuItemStyles(isDark)}
                      onSelect={handlers.watchSession}
                    >
                      <span>{ACTION_DEFINITIONS.watchSession.icon}</span>
                      <span>{ACTION_DEFINITIONS.watchSession.label}</span>
                    </DropdownMenu.Item>
                  )}

                  {/* Classroom section */}
                  {(classrooms.enrolled.length > 0 || classrooms.current) && (
                    <>
                      <DropdownMenu.Separator className={separatorStyles(isDark)} />

                      {/* If in a classroom, show presence + leave */}
                      {classrooms.current && (
                        <DropdownMenu.Item
                          className={menuItemStyles(isDark)}
                          onSelect={handlers.leaveClassroom}
                          data-action="leave-classroom"
                        >
                          <span
                            className={css({
                              width: '8px',
                              height: '8px',
                              borderRadius: '50%',
                              backgroundColor: 'green.500',
                            })}
                          />
                          <span>In {classrooms.current.classroom.name} — Leave</span>
                        </DropdownMenu.Item>
                      )}

                      {/* If not in classroom and has exactly 1 enrollment: direct action */}
                      {!classrooms.current && classrooms.enrolled.length === 1 && (
                        <DropdownMenu.Item
                          className={menuItemStyles(isDark)}
                          onSelect={handlers.enterClassroom}
                          data-action="enter-classroom"
                        >
                          <span>🏫</span>
                          <span>Enter {classrooms.enrolled[0].name}</span>
                        </DropdownMenu.Item>
                      )}

                      {/* If not in classroom and has multiple enrollments: use submenu */}
                      {!classrooms.current && classrooms.enrolled.length > 1 && (
                        <DropdownMenu.Sub>
                          <DropdownMenu.SubTrigger className={subTriggerStyles(isDark)}>
                            <span>🏫</span>
                            <span>Enter Classroom</span>
                            <span className={css({ marginLeft: 'auto' })}>→</span>
                          </DropdownMenu.SubTrigger>
                          <DropdownMenu.Portal>
                            <DropdownMenu.SubContent
                              className={css({
                                minWidth: '160px',
                                backgroundColor: isDark ? 'gray.800' : 'white',
                                borderRadius: '8px',
                                border: '1px solid',
                                borderColor: isDark ? 'gray.700' : 'gray.200',
                                padding: '4px',
                                boxShadow: 'lg',
                                zIndex: Z_INDEX.DROPDOWN + 1,
                              })}
                              sideOffset={4}
                            >
                              {classrooms.enrolled.map((c) => (
                                <DropdownMenu.Item
                                  key={c.id}
                                  className={menuItemStyles(isDark)}
                                  onSelect={() => handlers.enterSpecificClassroom(c.id)}
                                  data-action="enter-specific-classroom"
                                >
                                  {c.name}
                                </DropdownMenu.Item>
                              ))}
                            </DropdownMenu.SubContent>
                          </DropdownMenu.Portal>
                        </DropdownMenu.Sub>
                      )}

                      {/* Enroll option */}
                      <DropdownMenu.Item
                        className={menuItemStyles(isDark)}
                        onSelect={handlers.openEnrollModal}
                        data-action="enroll-in-classroom"
                      >
                        <span>➕</span>
                        <span>Enroll in Classroom</span>
                      </DropdownMenu.Item>
                    </>
                  )}

                  {/* Show enroll option even if no enrollments yet */}
                  {classrooms.enrolled.length === 0 &&
                    !classrooms.current &&
                    actions.enrollInClassroom && (
                      <DropdownMenu.Item
                        className={menuItemStyles(isDark)}
                        onSelect={handlers.openEnrollModal}
                        data-action="enroll-in-classroom"
                      >
                        <span>{ACTION_DEFINITIONS.enrollInClassroom.icon}</span>
                        <span>{ACTION_DEFINITIONS.enrollInClassroom.label}</span>
                      </DropdownMenu.Item>
                    )}

                  <DropdownMenu.Separator className={separatorStyles(isDark)} />

                  {/* Management actions */}
                  {actions.archive && (
                    <DropdownMenu.Item
                      className={menuItemStyles(isDark)}
                      onSelect={handlers.toggleArchive}
                    >
                      <span>{ACTION_DEFINITIONS.archive.icon}</span>
                      <span>{ACTION_DEFINITIONS.archive.label}</span>
                    </DropdownMenu.Item>
                  )}

                  {actions.unarchive && (
                    <DropdownMenu.Item
                      className={menuItemStyles(isDark)}
                      onSelect={handlers.toggleArchive}
                    >
                      <span>{ACTION_DEFINITIONS.unarchive.icon}</span>
                      <span>{ACTION_DEFINITIONS.unarchive.label}</span>
                    </DropdownMenu.Item>
                  )}

                  {actions.shareAccess && (
                    <DropdownMenu.Item
                      className={menuItemStyles(isDark)}
                      onSelect={handlers.openShareAccess}
                    >
                      <span>{ACTION_DEFINITIONS.shareAccess.icon}</span>
                      <span>{ACTION_DEFINITIONS.shareAccess.label}</span>
                    </DropdownMenu.Item>
                  )}
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          )}
        </div>

        {/* Nav Banner Slot - shown when not in session
          On dashboard/summary: receives projected banner when content banner scrolls out of view
          On other pages: shows compact banner directly */}
        <NavBannerSlot
          className={css({
            flex: 1,
            display: 'flex',
            justifyContent: 'center',
          })}
        />
      </div>

      {/* Sub-modals for actions */}
      <FamilyCodeDisplay
        playerId={student.id}
        playerName={student.name}
        isOpen={modals.shareAccess.isOpen}
        onClose={modals.shareAccess.close}
      />

      <EnrollChildModal
        isOpen={modals.enroll.isOpen}
        onClose={modals.enroll.close}
        playerId={student.id}
        playerName={student.name}
      />

      <PlayerStuffModal
        open={showStuffModal}
        onClose={() => setShowStuffModal(false)}
        playerId={student.id}
        playerName={student.name}
        playerEmoji={student.emoji}
      />
    </nav>
  )
}

// =============================================================================
// Helper style functions (shared with StudentActionMenu)
// =============================================================================

function menuItemStyles(isDark: boolean) {
  return css({
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '8px 12px',
    borderRadius: '4px',
    fontSize: '13px',
    cursor: 'pointer',
    outline: 'none',
    color: isDark ? 'gray.200' : 'gray.700',
    _hover: {
      backgroundColor: isDark ? 'gray.700' : 'gray.100',
    },
    _focus: {
      backgroundColor: isDark ? 'gray.700' : 'gray.100',
    },
  })
}

function separatorStyles(isDark: boolean) {
  return css({
    height: '1px',
    backgroundColor: isDark ? 'gray.700' : 'gray.200',
    margin: '4px 0',
  })
}

function subTriggerStyles(isDark: boolean) {
  return css({
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '8px 12px',
    borderRadius: '4px',
    fontSize: '13px',
    cursor: 'pointer',
    outline: 'none',
    color: isDark ? 'gray.200' : 'gray.700',
    _hover: {
      backgroundColor: isDark ? 'gray.700' : 'gray.100',
    },
    _focus: {
      backgroundColor: isDark ? 'gray.700' : 'gray.100',
    },
    // SubTrigger specific: highlight when open
    '&[data-state="open"]': {
      backgroundColor: isDark ? 'gray.700' : 'gray.100',
    },
  })
}

export default PracticeSubNav
