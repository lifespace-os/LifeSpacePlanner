import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server"
import { auth } from "@/auth"
import { isAuthEnabled, isEmailAllowed } from "@/lib/auth-config"

const signedIn = auth((request) => {
  const { pathname, search } = request.nextUrl
  if (pathname === "/signin" || pathname.startsWith("/signin/") || pathname.startsWith("/api/auth/")) {
    return NextResponse.next()
  }

  const user = request.auth?.user
  if (user?.id && isEmailAllowed(user.email)) return NextResponse.next()

  if (pathname === "/api" || pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } })
  }

  // A relative Location keeps the public address right when the app sits behind Railway's proxy.
  const back = encodeURIComponent(`${pathname}${search}`)
  return new NextResponse(null, { status: 307, headers: { Location: `/signin?callbackUrl=${back}` } })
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
