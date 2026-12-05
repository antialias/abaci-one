/**
 * The phone token on the wire, for both sides (no server imports here).
 *
 * The kid's screen puts the token in the QR's fragment
 * (`/remote-camera/<id>#<token>`): a fragment is never sent to a server, so it
 * stays out of server logs and referrers, and every QR scanner keeps it. The
 * phone page reads it from `location.hash`, sends it in a header when it
 * checks the pairing (never in a query string) and on every socket join.
 */

/** The header the phone page's pairing check carries the token in. */
export const PHONE_TOKEN_HEADER = 'x-remote-camera-token'

/** The token in a URL fragment (`#<token>`, with or without the `#`), or null. */
export function phoneTokenFromHash(hash: string | null | undefined): string | null {
  const raw = (hash ?? '').replace(/^#/, '')
  if (!raw) return null
  try {
    return decodeURIComponent(raw)
  } catch {
    return null
  }
}

/** The phone's URL for a pairing: the token, when it has one, in the fragment. */
export function phoneUrlFor(
  baseUrl: string,
  sessionId: string,
  phoneToken: string | null | undefined
): string {
  const url = `${baseUrl}/remote-camera/${sessionId}`
  return phoneToken ? `${url}#${encodeURIComponent(phoneToken)}` : url
}
