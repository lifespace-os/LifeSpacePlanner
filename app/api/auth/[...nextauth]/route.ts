import type { NextRequest } from "next/server"
import { isAuthEnabled } from "@/lib/auth-config"

export const dynamic = "force-dynamic"

function off() {
  return new Response("Not found", { status: 404 })
}

export async function GET(request: NextRequest) {
  if (!isAuthEnabled()) return off()
  const { handlers } = await import("@/auth")
  return handlers.GET(request)
}

export async function POST(request: NextRequest) {
  if (!isAuthEnabled()) return off()
  const { handlers } = await import("@/auth")
  return handlers.POST(request)
}
