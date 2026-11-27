/**
 * Absolute sign-in URL for an unauthenticated page request.
 * Next.js builds a URL from the redirect's Location without a base, so a relative
 * path throws "Invalid URL". The request's own origin is the base, which keeps the
 * public host correct behind a proxy.
 */
export function signInRedirectUrl(base: string | URL, pathname: string, search: string): URL {
  const back = encodeURIComponent(`${pathname}${search}`)
  return new URL(`/signin?callbackUrl=${back}`, base)
}
