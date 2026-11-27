import { isAuthEnabled } from "@/lib/auth-config"
import { requireUser } from "@/lib/auth-guard"

export const dynamic = "force-dynamic"

/** Who is signed in. With sign-in off there is no account, and the answer says so. */
export async function GET() {
  const guard = await requireUser()
  if (!guard.ok) return guard.response
  const email = guard.identity.kind === "user" ? guard.identity.email : null
  return Response.json({ enabled: isAuthEnabled(), email }, { headers: { "Cache-Control": "no-store" } })
}
