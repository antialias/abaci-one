import { getToken } from 'next-auth/jwt'
import { type NextRequest, NextResponse } from 'next/server'
import { defaultLocale, LOCALE_COOKIE_NAME, type Locale, locales } from './i18n/routing'
import {
  createGuestToken,
  GUEST_COOKIE_NAME,
  GUEST_TOKEN_HEADER,
  verifyGuestToken,
} from './lib/guest-token'

/**
 * NextAuth session cookie names
 * v5 uses 'authjs.session-token' in dev and '__Secure-authjs.session-token' in prod
 */
const NEXTAUTH_SESSION_COOKIE =
  process.env.NODE_ENV === 'production' ? '__Secure-authjs.session-token' : 'authjs.session-token'

/** Whether the browser sent a session cookie at all (NextAuth splits a long one into `.0`, `.1`…). */
function sentSessionCookie(request: NextRequest): boolean {
  return request.cookies
    .getAll()
    .some(
      ({ name, value }) =>
        value !== '' &&
        (name === NEXTAUTH_SESSION_COOKIE || name.startsWith(`${NEXTAUTH_SESSION_COOKIE}.`))
    )
}

/**
 * Whether that cookie is a session we can still read. One signed with a
 * replaced AUTH_SECRET, or expired, is not: its owner is signed out, so they
 * get a guest identity like any other visitor. (Counting it as a session left
 * the page with no viewer at all, and `getUserId()` threw.)
 */
async function hasReadableSession(request: NextRequest): Promise<boolean> {
  // Only the cookie header: `getToken` would otherwise also accept a bearer token.
  const headers = new Headers({ cookie: request.headers.get('cookie') ?? '' })
  const token = await getToken({
    req: { headers },
    secret: process.env.AUTH_SECRET,
    cookieName: NEXTAUTH_SESSION_COOKIE,
  })
  return token !== null
}

/**
 * Middleware to:
 * 1. Detect and set locale based on Accept-Language header or cookie
 * 2. Ensure every visitor gets a guest token (unless authenticated)
 * 3. Add pathname and locale to headers for Server Components
 */
export async function middleware(request: NextRequest) {
  const start = performance.now()

  // Create mutable headers to pass to server components
  const requestHeaders = new Headers(request.headers)

  // Guest identity reaches server code only through headers this middleware
  // writes. Drop any a client sent; `x-guest-id` is the old bare-id header,
  // which nothing reads any more.
  requestHeaders.delete('x-guest-id')
  requestHeaders.delete(GUEST_TOKEN_HEADER)

  // Detect locale from cookie or Accept-Language header
  let locale = request.cookies.get(LOCALE_COOKIE_NAME)?.value as Locale | undefined

  // Track if we need to set a new locale cookie
  const needsLocaleCookie = !locale || !locales.includes(locale)

  if (needsLocaleCookie) {
    // Parse Accept-Language header
    const acceptLanguage = request.headers.get('accept-language')
    if (acceptLanguage) {
      const preferred = acceptLanguage
        .split(',')
        .map((lang) => lang.split(';')[0].trim().slice(0, 2))
        .find((lang) => locales.includes(lang as Locale))
      locale = (preferred as Locale) || defaultLocale
    } else {
      locale = defaultLocale
    }
  }

  // Add locale to request headers for Server Components
  requestHeaders.set('x-locale', locale ?? defaultLocale)

  // Add pathname to request headers so Server Components can access it
  requestHeaders.set('x-pathname', request.nextUrl.pathname)

  // Check if user has a NextAuth session (authenticated user)
  const hasSessionCookie = sentSessionCookie(request)
  const hasAuthSession = hasSessionCookie && (await hasReadableSession(request))

  // Protect /admin pages — redirect unauthenticated users to sign-in
  if (request.nextUrl.pathname.startsWith('/admin') && !hasAuthSession) {
    const signInUrl = new URL('/auth/signin', request.url)
    signInUrl.searchParams.set('callbackUrl', request.nextUrl.pathname)
    return NextResponse.redirect(signInUrl)
  }

  // Redirect authenticated users from home page to practice. Someone whose
  // session has gone dead goes there too: it's where they expect to land, and
  // it offers to sign them back in.
  if (hasSessionCookie && request.nextUrl.pathname === '/') {
    return NextResponse.redirect(new URL('/practice', request.url))
  }

  // Guest cookie handling: skip for authenticated users
  const existing = request.cookies.get(GUEST_COOKIE_NAME)?.value
  // The signed guest token for this request, and whether the browser needs it
  // (a new guest, or one whose token was signed with the previous secret).
  let guestToken: string | null = null
  let issueGuestCookie = false
  let clearGuestCookie = false

  let verifyTime = 0
  if (!hasAuthSession) {
    let sid: string | null = null
    if (existing) {
      try {
        const t = performance.now()
        const verified = await verifyGuestToken(existing)
        verifyTime = performance.now() - t
        sid = verified.sid
        if (verified.stale) {
          // Signed with AUTH_SECRET_PREVIOUS: same guest, fresh signature.
          issueGuestCookie = true
        } else {
          guestToken = existing
        }
      } catch {
        sid = null
      }
    }

    if (!sid) {
      sid = crypto.randomUUID()
      issueGuestCookie = true
    }

    if (issueGuestCookie) {
      guestToken = await createGuestToken(sid)
    }
  } else {
    // Authenticated user — clear stale guest cookie if present
    if (existing) {
      clearGuestCookie = true
    }
  }

  // Pass the signed guest token to server components via request header
  if (guestToken) {
    requestHeaders.set(GUEST_TOKEN_HEADER, guestToken)
  }

  const total = performance.now() - start
  if (total > 50) {
    console.log(
      `[PERF] middleware: ${total.toFixed(1)}ms | ` +
        `verify=${verifyTime.toFixed(1)}ms | ` +
        `auth=${hasAuthSession} | ` +
        `path=${request.nextUrl.pathname}`
    )
  }

  // Create response with modified request headers
  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  })

  // Set locale cookie if it was new
  if (needsLocaleCookie && locale) {
    response.cookies.set({
      name: LOCALE_COOKIE_NAME,
      value: locale,
      path: '/',
      maxAge: 60 * 60 * 24 * 365, // 1 year
      sameSite: 'lax',
    })
  }

  // Set guest cookie if it was new or re-signed (unauthenticated visitors only)
  if (issueGuestCookie && guestToken) {
    response.cookies.set({
      name: GUEST_COOKIE_NAME,
      value: guestToken,
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 30, // 30 days
    })
  }

  // Clear stale guest cookie for authenticated users
  if (clearGuestCookie) {
    response.cookies.set({
      name: GUEST_COOKIE_NAME,
      value: '',
      path: '/',
      maxAge: 0,
    })
  }

  return response
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - api routes (next-intl doesn't need to handle these)
     *
     * Note: This matcher handles both i18n routing and guest tokens
     */
    '/((?!api|_next|_vercel|.*\\..*).*)',
  ],
}
