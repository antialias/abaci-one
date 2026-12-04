'use client'

/**
 * The slim bar's two menus (plan of record A41): the session controls (⏸ ▾:
 * Pause, Browse the problems, Back to the dashboard, End the session) and the
 * site's menu (≡: the session surface of the one nav config, then Settings).
 * The buttons are icons with an aria-label; the menus are the grown-up's, so
 * they use words.
 */

import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'
import { navItemsFor } from '@/config/navItems'
import { Z_INDEX } from '@/constants/zIndex'
import { css } from '../../../styled-system/css'

export function PauseIcon() {
  return (
    <svg viewBox="0 0 24 24" width="100%" height="100%" fill="currentColor" aria-hidden="true">
      <rect x="6" y="5" width="4" height="14" rx="1.2" />
      <rect x="14" y="5" width="4" height="14" rx="1.2" />
    </svg>
  )
}

export function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" width="100%" height="100%" fill="currentColor" aria-hidden="true">
      <path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5z" />
    </svg>
  )
}

export function MenuIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="100%"
      height="100%"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  )
}

/** A white control of the bar's height (the picture, ⏸ ▾, ≡, the break's way back) */
export function barButtonClass(isDark: boolean, widthFactor = 1) {
  return css({
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '3px',
    flexShrink: 0,
    height: 'var(--session-bar-control)',
    padding: 0,
    borderRadius: '10px',
    border: '1px solid',
    borderColor: isDark ? 'gray.600' : 'gray.300',
    backgroundColor: isDark ? 'gray.800' : 'white',
    color: isDark ? 'gray.200' : '#334155',
    cursor: 'pointer',
    transition: 'background-color 0.15s ease',
    _hover: { backgroundColor: isDark ? 'gray.700' : 'gray.50' },
    _focusVisible: { outline: '2px solid', outlineColor: 'blue.400', outlineOffset: '2px' },
    '@media (min-width: 768px) and (min-height: 600px)': { borderRadius: '12px' },
  })
}

function menuContentClass(isDark: boolean) {
  return css({
    minWidth: '210px',
    padding: '6px 0',
    borderRadius: '14px',
    border: '1px solid',
    borderColor: isDark ? 'gray.600' : 'gray.300',
    backgroundColor: isDark ? 'gray.800' : 'white',
    boxShadow: '0 12px 30px rgba(15, 23, 42, 0.18)',
    zIndex: Z_INDEX.DROPDOWN,
    '@media (min-width: 768px) and (min-height: 600px)': { minWidth: '250px' },
  })
}

function menuItemClass(isDark: boolean) {
  return css({
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '10px 16px',
    fontSize: '15px',
    fontWeight: '600',
    lineHeight: 1.25,
    color: isDark ? 'gray.100' : '#0f172a',
    textDecoration: 'none',
    cursor: 'pointer',
    outline: 'none',
    _highlighted: { backgroundColor: isDark ? 'gray.700' : 'gray.100' },
    '&[data-disabled]': { opacity: 0.6, cursor: 'wait' },
    '@media (min-width: 768px) and (min-height: 600px)': { fontSize: '17px', padding: '12px 16px' },
  })
}

function ItemIcon({ children }: { children: ReactNode }) {
  return (
    <span aria-hidden="true" className={css({ width: '1.25em', textAlign: 'center' })}>
      {children}
    </span>
  )
}

export interface SessionControlsMenuProps {
  studentId: string
  isPaused: boolean
  isBrowseMode: boolean
  isEndingSession?: boolean
  /** A parent or teacher: Observe the session too */
  canObserve?: boolean
  onPause: () => void
  onResume: () => void
  onToggleBrowse: () => void
  onEndEarly: () => void
  isDark: boolean
}

/** ⏸ ▾ and its menu. The button shows ▶ while paused and 🔍 while browsing */
export function SessionControlsMenu({
  studentId,
  isPaused,
  isBrowseMode,
  isEndingSession = false,
  canObserve = false,
  onPause,
  onResume,
  onToggleBrowse,
  onEndEarly,
  isDark,
}: SessionControlsMenuProps) {
  const itemClass = menuItemClass(isDark)
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          data-element="session-controls"
          data-paused={isPaused || undefined}
          data-browsing={isBrowseMode || undefined}
          aria-label="Session controls"
          className={barButtonClass(isDark)}
          style={{ width: 'calc(var(--session-bar-control) * 1.45)' }}
        >
          <span
            className={css({
              display: 'flex',
              width: 'calc(var(--session-bar-control) * 0.5)',
              height: 'calc(var(--session-bar-control) * 0.5)',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 'calc(var(--session-bar-control) * 0.42)',
              lineHeight: 1,
            })}
          >
            {isBrowseMode ? '🔍' : isPaused ? <PlayIcon /> : <PauseIcon />}
          </span>
          <span
            aria-hidden="true"
            className={css({
              fontSize: 'calc(var(--session-bar-control) * 0.3)',
              color: isDark ? 'gray.400' : '#64748b',
            })}
          >
            ▾
          </span>
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          data-component="session-controls-menu"
          side="bottom"
          align="start"
          sideOffset={6}
          className={menuContentClass(isDark)}
        >
          <DropdownMenu.Item
            data-action={isPaused ? 'resume-session' : 'pause-session'}
            className={itemClass}
            onSelect={isPaused ? onResume : onPause}
          >
            <ItemIcon>{isPaused ? '▶\uFE0E' : '⏸\uFE0E'}</ItemIcon>
            <span>{isPaused ? 'Resume' : 'Pause'}</span>
          </DropdownMenu.Item>
          <DropdownMenu.Item
            data-action="toggle-browse"
            data-active={isBrowseMode || undefined}
            className={itemClass}
            onSelect={onToggleBrowse}
          >
            <ItemIcon>{isBrowseMode ? '↩︎' : '🔍'}</ItemIcon>
            <span>{isBrowseMode ? 'Back to the problem' : 'Browse the problems'}</span>
          </DropdownMenu.Item>
          <DropdownMenu.Item asChild className={itemClass}>
            <Link href={`/practice/${studentId}/dashboard`} data-action="back-to-dashboard">
              <ItemIcon>↩︎</ItemIcon>
              <span>Back to the dashboard</span>
            </Link>
          </DropdownMenu.Item>
          {canObserve && (
            <DropdownMenu.Item
              data-action="observe-session"
              className={itemClass}
              onSelect={() => {
                window.open(`/practice/${studentId}/observe`, '_blank')
              }}
            >
              <ItemIcon>👁️</ItemIcon>
              <span>Observe the session</span>
            </DropdownMenu.Item>
          )}
          <DropdownMenu.Item
            data-action="end-session"
            className={itemClass}
            disabled={isEndingSession}
            onSelect={(e) => {
              // Stays open while the end is in flight, reading "Ending…"
              e.preventDefault()
              if (!isEndingSession) onEndEarly()
            }}
          >
            <ItemIcon>{isEndingSession ? '⏳' : '⏹\uFE0E'}</ItemIcon>
            <span>{isEndingSession ? 'Ending…' : 'End the session'}</span>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}

/** ≡ and the site's menu: the one nav config's session surface, then Settings */
export function SiteMenu({ isDark }: { isDark: boolean }) {
  const t = useTranslations('common.nav')
  const itemClass = menuItemClass(isDark)
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          data-element="site-menu-trigger"
          aria-label="Site menu"
          className={barButtonClass(isDark)}
          style={{ width: 'var(--session-bar-control)' }}
        >
          <span
            className={css({
              display: 'flex',
              width: 'calc(var(--session-bar-control) * 0.55)',
              height: 'calc(var(--session-bar-control) * 0.55)',
            })}
          >
            <MenuIcon />
          </span>
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          data-component="site-menu"
          side="bottom"
          align="end"
          sideOffset={6}
          className={menuContentClass(isDark)}
        >
          {navItemsFor('session').map((item) => (
            <DropdownMenu.Item key={item.href} asChild className={itemClass}>
              <Link href={item.href} data-action="site-nav" data-href={item.href}>
                <ItemIcon>{item.emoji}</ItemIcon>
                <span>{t(item.labelKey)}</span>
              </Link>
            </DropdownMenu.Item>
          ))}
          <DropdownMenu.Item asChild className={itemClass}>
            <Link href="/settings" data-action="site-nav" data-href="/settings">
              <ItemIcon>⚙️</ItemIcon>
              <span>Settings</span>
            </Link>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
