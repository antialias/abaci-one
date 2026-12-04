'use client'

/**
 * The site's menu (☰): the header's (AppNavBar) and the live practice
 * session's slim bar's ≡ (plan of record A41) render this one component, with
 * the same contents and words. The slim bar passes its own trigger.
 */

import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import Link from 'next/link'
import { signOut, useSession } from 'next-auth/react'
import { useTranslations } from 'next-intl'
import React, { useState } from 'react'
import { createPortal } from 'react-dom'
import { css } from '../../../styled-system/css'
import { navItemsFor } from '../../config/navItems'
import { Z_INDEX } from '../../constants/zIndex'
import { useDeploymentInfoPanel } from '@tidepool/debug-panel'
import { useTheme } from '../../contexts/ThemeContext'
import { useVisualDebug } from '../../contexts/VisualDebugContext'
import { AbacusDisplayDropdown } from '../AbacusDisplayDropdown'
import { ThemeToggle } from '../ThemeToggle'

/**
 * Hamburger menu component for utility navigation
 */
// Shared menu content component
function MenuContent({
  isFullscreen,
  isArcadePage,
  pathname,
  toggleFullscreen,
  router,
  onNavigate,
  isMobile,
  resolvedTheme,
  session,
  sessionStatus,
}: {
  isFullscreen: boolean
  isArcadePage: boolean
  pathname: string | null
  toggleFullscreen: () => void
  router: any
  onNavigate?: () => void
  isMobile?: boolean
  resolvedTheme?: 'light' | 'dark'
  session: any
  sessionStatus: string
}) {
  const isDark = resolvedTheme === 'dark'
  const { open: openDeploymentInfo } = useDeploymentInfoPanel()
  const { isVisualDebugEnabled, toggleVisualDebug, isDebugAllowed } = useVisualDebug()
  const t = useTranslations('common.nav')

  const linkStyle = {
    display: 'flex',
    alignItems: 'center',
    gap: isMobile ? '10px' : '10px',
    padding: isMobile ? '8px 12px' : '10px 14px',
    borderRadius: '8px',
    color: isDark ? 'rgba(209, 213, 219, 1)' : 'rgba(55, 65, 81, 1)',
    fontSize: isMobile ? '14px' : '14px',
    fontWeight: 500,
    textDecoration: 'none',
    transition: 'all 0.2s ease',
  }

  const separatorStyle = {
    height: '1px',
    background: isDark ? 'rgba(75, 85, 99, 0.5)' : 'rgba(229, 231, 235, 0.8)',
    margin: isMobile ? '8px 0' : '6px 0',
  }

  const sectionHeaderStyle = {
    fontSize: isMobile ? '10px' : '10px',
    fontWeight: 600,
    color: isDark ? 'rgba(196, 181, 253, 0.7)' : 'rgba(139, 92, 246, 0.7)',
    marginBottom: isMobile ? '6px' : '6px',
    marginLeft: isMobile ? '12px' : '12px',
    marginTop: isMobile ? '6px' : '6px',
    textTransform: 'uppercase' as const,
    letterSpacing: '0.5px',
  }

  const handleLinkClick = (href: string) => {
    if (isMobile) {
      router.push(href)
      onNavigate?.()
    }
  }

  const renderNavLink = (href: string, icon: string, label: string) => {
    const linkElement = (
      <Link
        href={href}
        onClick={
          isMobile
            ? (e) => {
                e.preventDefault()
                handleLinkClick(href)
              }
            : undefined
        }
        style={linkStyle}
        onMouseEnter={(e) => {
          e.currentTarget.style.background = isDark
            ? 'rgba(139, 92, 246, 0.2)'
            : 'rgba(139, 92, 246, 0.1)'
          e.currentTarget.style.color = isDark ? 'rgba(196, 181, 253, 1)' : 'rgba(109, 40, 217, 1)'
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.background = 'transparent'
          e.currentTarget.style.color = isDark ? 'rgba(209, 213, 219, 1)' : 'rgba(55, 65, 81, 1)'
        }}
      >
        <span style={{ fontSize: isMobile ? '18px' : '16px' }}>{icon}</span>
        <span>{label}</span>
      </Link>
    )

    return isMobile ? linkElement : <DropdownMenu.Item asChild>{linkElement}</DropdownMenu.Item>
  }

  const containerStyle = isMobile
    ? {
        width: '100%',
        maxWidth: '1000px',
        margin: '0 auto',
        padding: '60px 16px 16px',
        boxSizing: 'border-box' as const,
        minHeight: 0, // Allow flex children to shrink
        flex: '1 1 auto',
        display: 'flex',
        flexDirection: 'column' as const,
      }
    : {}

  const controlButtonStyle = {
    display: 'flex',
    alignItems: 'center',
    gap: isMobile ? '10px' : '10px',
    padding: isMobile ? '8px 12px' : '10px 14px',
    borderRadius: '8px',
    color: isDark ? 'rgba(209, 213, 219, 1)' : 'rgba(55, 65, 81, 1)',
    fontSize: isMobile ? '14px' : '14px',
    fontWeight: 500,
    cursor: 'pointer',
    transition: 'all 0.2s ease',
  }

  return (
    <div style={containerStyle}>
      {isMobile ? (
        <>
          {/* Top bar — abacus (left corner), account (center), theme (right corner) */}
          <div
            data-element="top-bar"
            style={{
              display: 'flex',
              alignItems: 'stretch',
              margin: '0 -16px 4px -16px',
            }}
          >
            <AbacusDisplayDropdown
              triggerStyle={{
                borderRadius: '0 0 8px 0',
                borderTop: 'none',
                borderLeft: 'none',
                boxShadow: 'none',
                flexShrink: 0,
              }}
            />
            <div
              data-element="account-section"
              style={{
                flex: 1,
                minWidth: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '0 8px',
              }}
            >
              {sessionStatus === 'authenticated' && session?.user ? (
                <Link
                  href="/settings"
                  data-action="preferences"
                  onClick={(e) => {
                    e.preventDefault()
                    handleLinkClick('/settings')
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    textDecoration: 'none',
                    borderRadius: '8px',
                    padding: '4px 8px',
                    transition: 'background 0.2s ease',
                    minWidth: 0,
                    maxWidth: '100%',
                  }}
                  title="Preferences"
                >
                  {session.user.image ? (
                    <img
                      src={session.user.image}
                      alt={session.user.name ?? 'User'}
                      referrerPolicy="no-referrer"
                      style={{
                        width: '24px',
                        height: '24px',
                        borderRadius: '50%',
                        objectFit: 'cover',
                        flexShrink: 0,
                      }}
                    />
                  ) : (
                    <div
                      style={{
                        width: '24px',
                        height: '24px',
                        borderRadius: '50%',
                        background: 'rgba(139, 92, 246, 0.8)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: 'white',
                        fontSize: '11px',
                        fontWeight: 600,
                        flexShrink: 0,
                      }}
                    >
                      {(session.user.name ?? session.user.email ?? '?')[0].toUpperCase()}
                    </div>
                  )}
                  <div
                    style={{
                      fontSize: '13px',
                      fontWeight: 600,
                      color: isDark ? 'white' : 'rgba(17, 24, 39, 1)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      minWidth: 0,
                    }}
                  >
                    {session.user.name || session.user.email}
                  </div>
                </Link>
              ) : sessionStatus !== 'loading' ? (
                <Link
                  href="/auth/signin"
                  data-action="sign-in"
                  onClick={(e) => {
                    e.preventDefault()
                    handleLinkClick('/auth/signin')
                  }}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '6px 12px',
                    borderRadius: '8px',
                    background: isDark ? 'rgba(139, 92, 246, 0.2)' : 'rgba(139, 92, 246, 0.15)',
                    color: isDark ? 'rgba(196, 181, 253, 1)' : 'rgba(109, 40, 217, 1)',
                    fontSize: '13px',
                    fontWeight: 500,
                    textDecoration: 'none',
                    transition: 'all 0.2s ease',
                  }}
                >
                  Sign In
                </Link>
              ) : null}
            </div>
            <ThemeToggle
              style={{
                borderRadius: '0 0 0 8px',
                borderTop: 'none',
                borderRight: 'none',
                boxShadow: 'none',
                flexShrink: 0,
              }}
            />
          </div>
          <div style={separatorStyle} />

          <div
            className={css({
              display: 'grid',
              gridTemplateColumns: '1fr',
              gap: '16px',
              minHeight: 0, // Allow grid to shrink
              flex: '1 1 auto',
              alignContent: 'start',
              overflowY: 'auto',
              '@media (min-width: 480px) and (orientation: landscape)': {
                gridTemplateColumns: 'repeat(2, 1fr)',
                gap: '20px',
                gridTemplateRows: 'min-content',
              },
              '@media (max-height: 600px)': {
                gap: '8px',
              },
            })}
          >
            {/* Column 1: Navigation + Controls */}
            <div>
              {/* Site Navigation Section */}
              <div style={sectionHeaderStyle}>Navigation</div>

              {navItemsFor('drawer').map((item) => (
                <React.Fragment key={item.href}>
                  {renderNavLink(item.href, item.emoji, t(item.labelKey))}
                </React.Fragment>
              ))}

              <div style={separatorStyle} />

              {/* Controls Section */}
              <div style={sectionHeaderStyle}>Controls</div>

              <div
                onClick={() => {
                  toggleFullscreen()
                  onNavigate?.()
                }}
                style={controlButtonStyle}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = isDark
                    ? 'rgba(59, 130, 246, 0.2)'
                    : 'rgba(59, 130, 246, 0.1)'
                  e.currentTarget.style.color = isDark
                    ? 'rgba(147, 197, 253, 1)'
                    : 'rgba(29, 78, 216, 1)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'transparent'
                  e.currentTarget.style.color = isDark
                    ? 'rgba(209, 213, 219, 1)'
                    : 'rgba(55, 65, 81, 1)'
                }}
              >
                <span style={{ fontSize: '18px' }}>{isFullscreen ? '🪟' : '⛶'}</span>
                <span>{isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}</span>
              </div>

              {isArcadePage && (
                <div
                  onClick={() => {
                    router.push('/games')
                    onNavigate?.()
                  }}
                  style={controlButtonStyle}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = isDark
                      ? 'rgba(239, 68, 68, 0.2)'
                      : 'rgba(239, 68, 68, 0.1)'
                    e.currentTarget.style.color = isDark
                      ? 'rgba(252, 165, 165, 1)'
                      : 'rgba(185, 28, 28, 1)'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = 'transparent'
                    e.currentTarget.style.color = isDark
                      ? 'rgba(209, 213, 219, 1)'
                      : 'rgba(55, 65, 81, 1)'
                  }}
                >
                  <span style={{ fontSize: '18px' }}>🚪</span>
                  <span>Exit Arcade</span>
                </div>
              )}

              {openDeploymentInfo && (
                <div
                  onClick={() => {
                    openDeploymentInfo()
                    onNavigate?.()
                  }}
                  style={controlButtonStyle}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = isDark
                      ? 'rgba(34, 197, 94, 0.2)'
                      : 'rgba(34, 197, 94, 0.1)'
                    e.currentTarget.style.color = isDark
                      ? 'rgba(134, 239, 172, 1)'
                      : 'rgba(21, 128, 61, 1)'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = 'transparent'
                    e.currentTarget.style.color = isDark
                      ? 'rgba(209, 213, 219, 1)'
                      : 'rgba(55, 65, 81, 1)'
                  }}
                >
                  <span style={{ fontSize: '18px' }}>ℹ️</span>
                  <span>Deployment Info</span>
                </div>
              )}
            </div>

            {/* Column 2: Developer (if allowed) */}
            <div>
              {isDebugAllowed && (
                <>
                  <div style={sectionHeaderStyle}>Developer</div>
                  <Link
                    href="/debug"
                    data-action="debug-hub-link"
                    onClick={(e) => {
                      e.preventDefault()
                      handleLinkClick('/debug')
                    }}
                    style={linkStyle}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = isDark
                        ? 'rgba(234, 179, 8, 0.2)'
                        : 'rgba(234, 179, 8, 0.1)'
                      e.currentTarget.style.color = isDark
                        ? 'rgba(253, 224, 71, 1)'
                        : 'rgba(161, 98, 7, 1)'
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = 'transparent'
                      e.currentTarget.style.color = isDark
                        ? 'rgba(209, 213, 219, 1)'
                        : 'rgba(55, 65, 81, 1)'
                    }}
                  >
                    <span style={{ fontSize: '18px' }}>🛠️</span>
                    <span>Debug Hub</span>
                  </Link>
                  <Link
                    href="/vision-training"
                    data-action="vision-training-link"
                    onClick={(e) => {
                      e.preventDefault()
                      handleLinkClick('/vision-training')
                    }}
                    style={linkStyle}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = isDark
                        ? 'rgba(234, 179, 8, 0.2)'
                        : 'rgba(234, 179, 8, 0.1)'
                      e.currentTarget.style.color = isDark
                        ? 'rgba(253, 224, 71, 1)'
                        : 'rgba(161, 98, 7, 1)'
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = 'transparent'
                      e.currentTarget.style.color = isDark
                        ? 'rgba(209, 213, 219, 1)'
                        : 'rgba(55, 65, 81, 1)'
                    }}
                  >
                    <span style={{ fontSize: '18px' }}>👁️</span>
                    <span>Vision Training</span>
                  </Link>
                  <Link
                    href="/admin"
                    data-action="admin-link"
                    onClick={(e) => {
                      e.preventDefault()
                      handleLinkClick('/admin')
                    }}
                    style={linkStyle}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = isDark
                        ? 'rgba(234, 179, 8, 0.2)'
                        : 'rgba(234, 179, 8, 0.1)'
                      e.currentTarget.style.color = isDark
                        ? 'rgba(253, 224, 71, 1)'
                        : 'rgba(161, 98, 7, 1)'
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = 'transparent'
                      e.currentTarget.style.color = isDark
                        ? 'rgba(209, 213, 219, 1)'
                        : 'rgba(55, 65, 81, 1)'
                    }}
                  >
                    <span style={{ fontSize: '18px' }}>⚙️</span>
                    <span>Admin</span>
                  </Link>
                  <div
                    data-setting="visual-debug"
                    onClick={() => {
                      toggleVisualDebug()
                    }}
                    style={controlButtonStyle}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = isDark
                        ? 'rgba(234, 179, 8, 0.2)'
                        : 'rgba(234, 179, 8, 0.1)'
                      e.currentTarget.style.color = isDark
                        ? 'rgba(253, 224, 71, 1)'
                        : 'rgba(161, 98, 7, 1)'
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = 'transparent'
                      e.currentTarget.style.color = isDark
                        ? 'rgba(209, 213, 219, 1)'
                        : 'rgba(55, 65, 81, 1)'
                    }}
                  >
                    <span style={{ fontSize: '18px' }}>{isVisualDebugEnabled ? '🔍' : '🐞'}</span>
                    <span>Visual Debug {isVisualDebugEnabled ? 'ON' : 'OFF'}</span>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Sign out — pinned to bottom */}
          {sessionStatus === 'authenticated' && (
            <>
              <div style={{ flex: 1 }} />
              <div style={separatorStyle} />
              <div
                data-action="sign-out"
                onClick={() => {
                  signOut({ callbackUrl: '/' })
                  onNavigate?.()
                }}
                style={{
                  ...controlButtonStyle,
                  color: isDark ? 'rgba(252, 165, 165, 1)' : 'rgba(185, 28, 28, 1)',
                  justifyContent: 'center',
                  padding: '10px 12px',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = isDark
                    ? 'rgba(239, 68, 68, 0.2)'
                    : 'rgba(239, 68, 68, 0.1)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'transparent'
                }}
              >
                <span>Sign out</span>
              </div>
            </>
          )}
        </>
      ) : (
        <>
          {/* Desktop: Single column layout */}
          {/* Top bar — abacus (left corner), account (center), theme (right corner) */}
          <div
            data-element="top-bar"
            style={{
              display: 'flex',
              alignItems: 'stretch',
              margin: '-8px -8px 4px -8px',
            }}
          >
            <AbacusDisplayDropdown
              triggerStyle={{
                borderRadius: '10px 0 8px 0',
                borderTop: 'none',
                borderLeft: 'none',
                boxShadow: 'none',
                flexShrink: 0,
              }}
            />
            <div
              data-element="account-section"
              style={{
                flex: 1,
                minWidth: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '0 6px',
              }}
            >
              {sessionStatus === 'authenticated' && session?.user ? (
                <DropdownMenu.Item asChild>
                  <Link
                    href="/settings"
                    data-action="preferences"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '2px 6px',
                      borderRadius: '6px',
                      textDecoration: 'none',
                      transition: 'background 0.2s ease',
                      minWidth: 0,
                      maxWidth: '100%',
                    }}
                    title="Preferences"
                  >
                    {session.user.image ? (
                      <img
                        src={session.user.image}
                        alt={session.user.name ?? 'User'}
                        referrerPolicy="no-referrer"
                        style={{
                          width: '20px',
                          height: '20px',
                          borderRadius: '50%',
                          objectFit: 'cover',
                          flexShrink: 0,
                        }}
                      />
                    ) : (
                      <div
                        style={{
                          width: '20px',
                          height: '20px',
                          borderRadius: '50%',
                          background: 'rgba(139, 92, 246, 0.8)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: 'white',
                          fontSize: '9px',
                          fontWeight: 600,
                          flexShrink: 0,
                        }}
                      >
                        {(session.user.name ?? session.user.email ?? '?')[0].toUpperCase()}
                      </div>
                    )}
                    <div
                      style={{
                        fontSize: '12px',
                        fontWeight: 500,
                        color: isDark ? 'rgba(209, 213, 219, 1)' : 'rgba(55, 65, 81, 1)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        minWidth: 0,
                      }}
                    >
                      {session.user.name || session.user.email}
                    </div>
                  </Link>
                </DropdownMenu.Item>
              ) : sessionStatus !== 'loading' ? (
                <Link
                  href="/auth/signin"
                  data-action="sign-in"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '4px 10px',
                    borderRadius: '8px',
                    background: isDark ? 'rgba(139, 92, 246, 0.2)' : 'rgba(139, 92, 246, 0.15)',
                    color: isDark ? 'rgba(196, 181, 253, 1)' : 'rgba(109, 40, 217, 1)',
                    fontSize: '12px',
                    fontWeight: 500,
                    textDecoration: 'none',
                    transition: 'all 0.2s ease',
                  }}
                >
                  Sign In
                </Link>
              ) : null}
            </div>
            <ThemeToggle
              style={{
                borderRadius: '0 10px 0 8px',
                borderTop: 'none',
                borderRight: 'none',
                boxShadow: 'none',
                flexShrink: 0,
              }}
            />
          </div>

          <DropdownMenu.Separator style={separatorStyle} />

          {/* Site Navigation Section */}
          <div style={sectionHeaderStyle}>Navigation</div>

          {navItemsFor('dropdown').map((item) => (
            <React.Fragment key={item.href}>
              {renderNavLink(item.href, item.emoji, t(item.labelKey))}
            </React.Fragment>
          ))}

          <DropdownMenu.Separator style={separatorStyle} />

          {/* Controls Section */}
          <div style={sectionHeaderStyle}>Controls</div>

          <DropdownMenu.Item
            onSelect={toggleFullscreen}
            style={controlButtonStyle}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = isDark
                ? 'rgba(59, 130, 246, 0.2)'
                : 'rgba(59, 130, 246, 0.1)'
              e.currentTarget.style.color = isDark
                ? 'rgba(147, 197, 253, 1)'
                : 'rgba(29, 78, 216, 1)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'transparent'
              e.currentTarget.style.color = isDark
                ? 'rgba(209, 213, 219, 1)'
                : 'rgba(55, 65, 81, 1)'
            }}
          >
            <span style={{ fontSize: '16px' }}>{isFullscreen ? '🪟' : '⛶'}</span>
            <span>{isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}</span>
          </DropdownMenu.Item>

          {isArcadePage && (
            <DropdownMenu.Item
              onSelect={() => router.push('/games')}
              style={controlButtonStyle}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = isDark
                  ? 'rgba(239, 68, 68, 0.2)'
                  : 'rgba(239, 68, 68, 0.1)'
                e.currentTarget.style.color = isDark
                  ? 'rgba(252, 165, 165, 1)'
                  : 'rgba(185, 28, 28, 1)'
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'transparent'
                e.currentTarget.style.color = isDark
                  ? 'rgba(209, 213, 219, 1)'
                  : 'rgba(55, 65, 81, 1)'
              }}
            >
              <span style={{ fontSize: '16px' }}>🚪</span>
              <span>Exit Arcade</span>
            </DropdownMenu.Item>
          )}

          <DropdownMenu.Separator style={separatorStyle} />

          {/* Developer Section - shown in dev or when ?debug=1 is used */}
          {isDebugAllowed && (
            <>
              <div style={sectionHeaderStyle}>Developer</div>
              <DropdownMenu.Item asChild>
                <Link
                  href="/debug"
                  data-action="debug-hub-link"
                  style={linkStyle}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = isDark
                      ? 'rgba(234, 179, 8, 0.2)'
                      : 'rgba(234, 179, 8, 0.1)'
                    e.currentTarget.style.color = isDark
                      ? 'rgba(253, 224, 71, 1)'
                      : 'rgba(161, 98, 7, 1)'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = 'transparent'
                    e.currentTarget.style.color = isDark
                      ? 'rgba(209, 213, 219, 1)'
                      : 'rgba(55, 65, 81, 1)'
                  }}
                >
                  <span style={{ fontSize: '16px' }}>🛠️</span>
                  <span>Debug Hub</span>
                </Link>
              </DropdownMenu.Item>
              <DropdownMenu.Item asChild>
                <Link
                  href="/vision-training"
                  data-action="vision-training-link"
                  style={linkStyle}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = isDark
                      ? 'rgba(234, 179, 8, 0.2)'
                      : 'rgba(234, 179, 8, 0.1)'
                    e.currentTarget.style.color = isDark
                      ? 'rgba(253, 224, 71, 1)'
                      : 'rgba(161, 98, 7, 1)'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = 'transparent'
                    e.currentTarget.style.color = isDark
                      ? 'rgba(209, 213, 219, 1)'
                      : 'rgba(55, 65, 81, 1)'
                  }}
                >
                  <span style={{ fontSize: '16px' }}>👁️</span>
                  <span>Vision Training</span>
                </Link>
              </DropdownMenu.Item>
              <DropdownMenu.Item asChild>
                <Link
                  href="/admin"
                  data-action="admin-link"
                  style={linkStyle}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = isDark
                      ? 'rgba(234, 179, 8, 0.2)'
                      : 'rgba(234, 179, 8, 0.1)'
                    e.currentTarget.style.color = isDark
                      ? 'rgba(253, 224, 71, 1)'
                      : 'rgba(161, 98, 7, 1)'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = 'transparent'
                    e.currentTarget.style.color = isDark
                      ? 'rgba(209, 213, 219, 1)'
                      : 'rgba(55, 65, 81, 1)'
                  }}
                >
                  <span style={{ fontSize: '16px' }}>⚙️</span>
                  <span>Admin</span>
                </Link>
              </DropdownMenu.Item>
              <DropdownMenu.Item
                data-setting="visual-debug"
                onSelect={toggleVisualDebug}
                style={controlButtonStyle}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = isDark
                    ? 'rgba(234, 179, 8, 0.2)'
                    : 'rgba(234, 179, 8, 0.1)'
                  e.currentTarget.style.color = isDark
                    ? 'rgba(253, 224, 71, 1)'
                    : 'rgba(161, 98, 7, 1)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'transparent'
                  e.currentTarget.style.color = isDark
                    ? 'rgba(209, 213, 219, 1)'
                    : 'rgba(55, 65, 81, 1)'
                }}
              >
                <span style={{ fontSize: '16px' }}>{isVisualDebugEnabled ? '🔍' : '🐞'}</span>
                <span>Visual Debug {isVisualDebugEnabled ? 'ON' : 'OFF'}</span>
              </DropdownMenu.Item>
            </>
          )}

          {/* Sign out — pinned to bottom */}
          {sessionStatus === 'authenticated' && (
            <>
              <DropdownMenu.Separator style={separatorStyle} />
              <DropdownMenu.Item
                data-action="sign-out"
                onSelect={() => signOut({ callbackUrl: '/' })}
                style={{
                  ...controlButtonStyle,
                  color: isDark ? 'rgba(252, 165, 165, 1)' : 'rgba(185, 28, 28, 1)',
                  justifyContent: 'center',
                  padding: '10px 14px',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = isDark
                    ? 'rgba(239, 68, 68, 0.2)'
                    : 'rgba(239, 68, 68, 0.1)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'transparent'
                }}
              >
                <span>Sign out</span>
              </DropdownMenu.Item>
            </>
          )}
        </>
      )}
    </div>
  )
}

function AvatarBadge({
  session,
  isDark,
  isFullscreen,
}: {
  session: any
  isDark: boolean
  isFullscreen: boolean
}) {
  const user = session?.user
  if (!user) return null

  const borderColor = isFullscreen
    ? 'rgba(0, 0, 0, 0.85)'
    : isDark
      ? 'rgba(31, 41, 55, 0.9)'
      : 'white'

  return (
    <div
      data-element="avatar-badge"
      style={{
        position: 'absolute',
        bottom: '-2px',
        right: '-2px',
        width: '16px',
        height: '16px',
        borderRadius: '50%',
        border: `2px solid ${borderColor}`,
        overflow: 'hidden',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: user.image ? 'transparent' : 'rgba(139, 92, 246, 0.9)',
        pointerEvents: 'none',
      }}
    >
      {user.image ? (
        <img
          src={user.image}
          alt=""
          referrerPolicy="no-referrer"
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
          }}
        />
      ) : (
        <span
          style={{
            fontSize: '8px',
            fontWeight: 700,
            color: 'white',
            lineHeight: 1,
          }}
        >
          {(user.name ?? user.email ?? '?')[0].toUpperCase()}
        </span>
      )}
    </div>
  )
}

export interface HamburgerMenuProps {
  isFullscreen: boolean
  isArcadePage: boolean
  pathname: string | null
  toggleFullscreen: () => void
  router: any
  /**
   * The button that opens the menu, in place of the header's ☰ (the slim
   * bar's ≡, A41). It must take a ref and spread the props it is given
   */
  trigger?: React.ReactElement
  /** Which edge of the trigger the dropdown lines up with (the header's: start) */
  align?: 'start' | 'end'
}

export function HamburgerMenu({
  isFullscreen,
  isArcadePage,
  pathname,
  toggleFullscreen,
  router,
  trigger,
  align = 'start',
}: HamburgerMenuProps) {
  const [open, setOpen] = useState(false)
  const [isMobile, setIsMobile] = useState(false)
  const { resolvedTheme } = useTheme()
  const { data: session, status: sessionStatus } = useSession()
  const isDark = resolvedTheme === 'dark'

  // Detect mobile viewport - check the smaller dimension to catch landscape orientation
  React.useEffect(() => {
    const checkMobile = () => {
      // Mobile if the smaller dimension is less than 640px (catches both portrait and landscape)
      const smallerDimension = Math.min(window.innerWidth, window.innerHeight)
      setIsMobile(smallerDimension < 640)
    }
    checkMobile()
    window.addEventListener('resize', checkMobile)
    return () => window.removeEventListener('resize', checkMobile)
  }, [])

  const handleOpenChange = (newOpen: boolean) => {
    setOpen(newOpen)
  }

  const handleClose = () => {
    setOpen(false)
  }

  // Mobile full-screen menu
  if (isMobile) {
    return (
      <>
        {trigger ? (
          React.cloneElement(trigger, {
            onClick: () => setOpen(!open),
            'aria-expanded': open,
            'aria-haspopup': 'menu',
          } as Record<string, unknown>)
        ) : (
          <button
            type="button"
            onClick={() => setOpen(!open)}
            style={{
              position: 'relative',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '44px',
              height: '44px',
              padding: '8px',
              background: isFullscreen ? 'rgba(0, 0, 0, 0.85)' : 'white',
              border: isFullscreen ? '1px solid rgba(255, 255, 255, 0.1)' : '1px solid #e5e7eb',
              borderRadius: '8px',
              boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)',
              backdropFilter: isFullscreen ? 'blur(15px)' : 'none',
              cursor: 'pointer',
              transition: 'all 0.2s ease',
            }}
          >
            <span
              style={{
                fontSize: '20px',
                color: isFullscreen ? 'white' : '#374151',
              }}
            >
              {open ? '✕' : '☰'}
            </span>
            {sessionStatus === 'authenticated' && !open && (
              <AvatarBadge session={session} isDark={isDark} isFullscreen={isFullscreen} />
            )}
          </button>
        )}

        {open &&
          typeof document !== 'undefined' &&
          createPortal(
            <>
              <div
                data-component="site-menu"
                className={css({
                  position: 'fixed',
                  inset: 0,
                  background:
                    resolvedTheme === 'dark'
                      ? 'linear-gradient(135deg, rgba(17, 24, 39, 0.97), rgba(31, 41, 55, 0.97))'
                      : 'linear-gradient(135deg, rgba(249, 250, 251, 0.97), rgba(243, 244, 246, 0.97))',
                  backdropFilter: 'blur(12px)',
                  zIndex: Z_INDEX.GAME_NAV.HAMBURGER_MENU,
                  display: 'flex',
                  flexDirection: 'column',
                  minHeight: 0,
                  animation: 'mobileMenuFadeIn 0.2s ease-out',
                })}
                onClick={(e) => {
                  // Close if clicking the backdrop
                  if (e.target === e.currentTarget) {
                    handleClose()
                  }
                }}
              >
                {/* Close button */}
                <button
                  type="button"
                  onClick={handleClose}
                  className={css({
                    position: 'fixed',
                    top: '16px',
                    right: '16px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: '44px',
                    height: '44px',
                    padding: '8px',
                    background: resolvedTheme === 'dark' ? 'rgba(31, 41, 55, 0.9)' : 'white',
                    border:
                      resolvedTheme === 'dark'
                        ? '1px solid rgba(255, 255, 255, 0.1)'
                        : '1px solid #e5e7eb',
                    borderRadius: '8px',
                    boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)',
                    cursor: 'pointer',
                    transition: 'all 0.2s ease',
                    zIndex: 1,
                    _hover: {
                      background: resolvedTheme === 'dark' ? 'rgba(55, 65, 81, 0.9)' : '#f9fafb',
                    },
                  })}
                  aria-label="Close menu"
                >
                  <span
                    style={{
                      fontSize: '20px',
                      color: resolvedTheme === 'dark' ? 'white' : '#374151',
                    }}
                  >
                    ✕
                  </span>
                </button>

                <MenuContent
                  isFullscreen={isFullscreen}
                  isArcadePage={isArcadePage}
                  pathname={pathname}
                  toggleFullscreen={toggleFullscreen}
                  router={router}
                  onNavigate={handleClose}
                  isMobile={true}
                  resolvedTheme={resolvedTheme}
                  session={session}
                  sessionStatus={sessionStatus}
                />
              </div>

              <style
                dangerouslySetInnerHTML={{
                  __html: `
              @keyframes mobileMenuFadeIn {
                from {
                  opacity: 0;
                }
                to {
                  opacity: 1;
                }
              }
            `,
                }}
              />
            </>,
            document.body
          )}
      </>
    )
  }

  // Desktop dropdown menu
  return (
    <DropdownMenu.Root open={open} onOpenChange={handleOpenChange}>
      <DropdownMenu.Trigger asChild>
        {trigger ?? (
          <button
            type="button"
            style={{
              position: 'relative',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '44px',
              height: '44px',
              padding: '8px',
              background: isFullscreen
                ? 'rgba(0, 0, 0, 0.85)'
                : resolvedTheme === 'dark'
                  ? 'rgba(31, 41, 55, 0.9)'
                  : 'white',
              border: isFullscreen
                ? '1px solid rgba(255, 255, 255, 0.1)'
                : resolvedTheme === 'dark'
                  ? '1px solid rgba(75, 85, 99, 0.5)'
                  : '1px solid #e5e7eb',
              borderRadius: '8px',
              boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)',
              backdropFilter: isFullscreen ? 'blur(15px)' : 'none',
              cursor: 'pointer',
              transition: 'all 0.2s ease',
            }}
          >
            <span
              style={{
                fontSize: '20px',
                color: isFullscreen
                  ? 'white'
                  : resolvedTheme === 'dark'
                    ? 'rgba(209, 213, 219, 1)'
                    : '#374151',
              }}
            >
              ☰
            </span>
            {sessionStatus === 'authenticated' && !open && (
              <AvatarBadge session={session} isDark={isDark} isFullscreen={isFullscreen} />
            )}
          </button>
        )}
      </DropdownMenu.Trigger>

      <DropdownMenu.Portal>
        <DropdownMenu.Content
          data-component="site-menu"
          side="bottom"
          align={align}
          sideOffset={8}
          onInteractOutside={(e) => {
            // Don't close the hamburger menu when clicking inside the nested style dropdown
            const target = e.target as HTMLElement
            if (
              target.closest('[role="dialog"]') ||
              target.closest('[data-radix-popper-content-wrapper]')
            ) {
              e.preventDefault()
            }
          }}
          className={css({
            background:
              resolvedTheme === 'dark'
                ? 'linear-gradient(135deg, rgba(17, 24, 39, 0.97), rgba(31, 41, 55, 0.97))'
                : 'linear-gradient(135deg, rgba(255, 255, 255, 0.97), rgba(249, 250, 251, 0.97))',
            backdropFilter: 'blur(12px)',
            borderRadius: '12px',
            padding: '8px',
            boxShadow:
              resolvedTheme === 'dark'
                ? '0 8px 24px rgba(0, 0, 0, 0.4), 0 0 0 1px rgba(139, 92, 246, 0.3)'
                : '0 8px 24px rgba(0, 0, 0, 0.15), 0 0 0 1px rgba(139, 92, 246, 0.2)',
            minWidth: '220px',
            zIndex: Z_INDEX.GAME_NAV.HAMBURGER_MENU,
            animation: 'dropdownFadeIn 0.2s ease-out',
          })}
        >
          <MenuContent
            isFullscreen={isFullscreen}
            isArcadePage={isArcadePage}
            pathname={pathname}
            toggleFullscreen={toggleFullscreen}
            router={router}
            isMobile={false}
            resolvedTheme={resolvedTheme}
            session={session}
            sessionStatus={sessionStatus}
          />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>

      <style
        dangerouslySetInnerHTML={{
          __html: `
            @keyframes dropdownFadeIn {
              from {
                opacity: 0;
                transform: translateY(-4px);
              }
              to {
                opacity: 1;
                transform: translateY(0);
              }
            }
          `,
        }}
      />
    </DropdownMenu.Root>
  )
}
