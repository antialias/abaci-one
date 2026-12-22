import Link from 'next/link'
import { getViewer } from '@/lib/viewer'
import { css } from '../../../../styled-system/css'
import { stack } from '../../../../styled-system/patterns'

/**
 * Lightweight Not Found page for invalid student IDs
 *
 * Shown when navigating to /practice/[studentId] with an ID that doesn't exist.
 * Deliberately doesn't import PageWithNav or other heavy components to keep
 * the not-found bundle small (avoiding ~2.4MB of JS loaded on every page).
 *
 * A signed-out visitor lands here from their own bookmark, so they are told
 * to sign in, not that the student is gone.
 */
export default async function StudentNotFound() {
  const isSignedIn = (await getViewer()).kind === 'user'
  return (
    <div
      data-component="practice-not-found"
      className={css({
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        bg: 'gray.50',
        padding: '2rem',
      })}
    >
      <div
        className={stack({
          gap: '1rem',
          alignItems: 'center',
          textAlign: 'center',
        })}
      >
        <div className={css({ fontSize: '4rem' })}>🔍</div>
        <h1
          className={css({
            fontSize: '1.5rem',
            fontWeight: 'bold',
            color: 'gray.800',
          })}
        >
          {isSignedIn ? 'Student Not Found' : 'Sign in to see this student'}
        </h1>
        <p className={css({ color: 'gray.600' })}>
          {isSignedIn
            ? "We couldn't find a student with this ID. They may have been removed."
            : "You're signed out on this device."}
        </p>
        <Link
          href={isSignedIn ? '/practice' : '/auth/signin'}
          data-action={isSignedIn ? 'select-student' : 'sign-in'}
          scroll={false}
          className={css({
            display: 'inline-block',
            padding: '0.75rem 2rem',
            fontSize: '1rem',
            fontWeight: 'bold',
            color: 'white',
            backgroundColor: 'blue.500',
            borderRadius: '8px',
            textDecoration: 'none',
            _hover: { backgroundColor: 'blue.600' },
          })}
        >
          {isSignedIn ? 'Select a Student' : 'Sign in'}
        </Link>
      </div>
    </div>
  )
}
