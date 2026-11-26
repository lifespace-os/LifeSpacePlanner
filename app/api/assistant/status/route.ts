import { llmConfigured } from "@/lib/assistant/llm"

export const dynamic = "force-dynamic"

/** Says only whether the assistant is set up. The key, the address and the model name never leave the server. */
export async function GET() {
  return Response.json({ configured: llmConfigured() }, { headers: { "Cache-Control": "no-store" } })
}
