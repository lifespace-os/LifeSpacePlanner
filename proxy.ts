import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server"
import { auth } from "@/auth"
import { isAuthEnabled, isEmailAllowed } from "@/lib/auth-config"
import { signInRedirectUrl } from "@/lib/auth-redirect"

/** Only the cards API and the kanban move route skip the session. `/api/workspace` itself and every other path do not. */
function isCardsApiPath(pathname: string) {
  return (
    pathname === "/api/workspace/cards" ||
    pathname.startsWith("/api/workspace/cards/") ||
    pathname.startsWith("/api/workspace/kanban/")
  )
}

const signedIn = auth((request) => {
  const { pathname, search } = request.nextUrl
  if (pathname === "/signin" || pathname.startsWith("/signin/") || pathname.startsWith("/api/auth/")) {
    return NextResponse.next()
  }
  // Sessionless on purpose: the machine cards API checks its own X-API-Key and answers 401 itself.
  if (isCardsApiPath(pathname)) return NextResponse.next()

  const user = request.auth?.user
  if (user?.id && isEmailAllowed(user.email)) return NextResponse.next()

  if (pathname === "/api" || pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } })
  }

  return NextResponse.redirect(signInRedirectUrl(request.nextUrl, pathname, search), 307)
})

/** With sign-in on, every page and API route needs a session. With it off, nothing is blocked. */
export function proxy(request: NextRequest, event: NextFetchEvent) {
  if (!isAuthEnabled()) return NextResponse.next()
  // Auth.js types its wrapper as a route handler; as middleware it is called with the request and the fetch event.
  const run = signedIn as unknown as (request: NextRequest, event: NextFetchEvent) => Promise<Response>
  return run(request, event)
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
}
