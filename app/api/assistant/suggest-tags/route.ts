import { requireUser } from "@/lib/auth-guard"
import { createRateLimiter, isSameOrigin, readLimitedJson } from "@/lib/assistant/guard"
import { LlmError, completeJson, readLlmConfig } from "@/lib/assistant/llm"
import { readSavedWorkspace } from "@/lib/assistant/saved-workspace"
import {
  MAX_REQUEST_BYTES,
  UnreadableReplyError,
  parseSuggestRequest,
  suggestTags,
} from "@/lib/assistant/suggest-tags"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

const limiter = createRateLimiter(30, 60_000)

function fail(status: number, error: string, headers?: Record<string, string>) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store", ...headers } })
}

/** Suggests hashtags for up to 40 cards. Nothing is written: the person accepts or rejects each suggestion. */
export async function POST(request: Request) {
  const guard = await requireUser()
  if (!guard.ok) return guard.response

  if (!isSameOrigin(request)) return fail(403, "forbidden_origin")

  const config = readLlmConfig()
  if (!config) return fail(503, "llm_not_configured")

  const turn = limiter.take(`assistant:${guard.key}`)
  if (!turn.ok) return fail(429, "rate_limited", { "Retry-After": String(turn.retryAfterSeconds) })

  const body = await readLimitedJson(request, MAX_REQUEST_BYTES)
  if (!body.ok) return fail(body.status, body.status === 413 ? "too_large" : "invalid_request")
  const parsed = parseSuggestRequest(body.value)
  if (!parsed.ok) return fail(parsed.status, parsed.status === 413 ? "too_large" : "invalid_request")

  try {
    const suggestions = await suggestTags(
      { saved: await readSavedWorkspace(guard.paths.workspaceFile), complete: (messages, format) => completeJson(config, messages, format) },
      parsed.value,
    )
    return Response.json({ suggestions }, { headers: { "Cache-Control": "no-store" } })
  } catch (error) {
    const status = error instanceof LlmError ? error.status : null
    console.error(`suggest-tags: the model call failed${status ? ` (status ${status})` : ""}${error instanceof UnreadableReplyError ? " (unreadable reply)" : ""}`)
    return fail(502, "model_failed")
  }
}
