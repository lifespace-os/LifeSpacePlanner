import { llmConfigured } from "@/lib/assistant/llm"
import { requireUser } from "@/lib/auth-guard"

export const dynamic = "force-dynamic"

/** Says only whether the assistant is set up. The key, the address and the model name never leave the server. */
export async function GET() {
  const guard = await requireUser()
  if (!guard.ok) return guard.response
  return Response.json({ configured: llmConfigured() }, { headers: { "Cache-Control": "no-store" } })
}
