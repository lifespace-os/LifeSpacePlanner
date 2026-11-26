/**
 * A small client for any OpenAI-compatible chat API (OpenAI, OpenRouter, Ollama, LM Studio).
 * Server only: it reads the key from the environment and nothing here is sent to the browser.
 */

export type LlmConfig = {
  baseUrl: string
  apiKey: string
  model: string
  timeoutMs: number
}

export type ChatMessage = { role: "system" | "user"; content: string }

export const DEFAULT_LLM_BASE_URL = "https://api.openai.com/v1"
const DEFAULT_TIMEOUT_MS = 45_000
const MAX_REPLY_BYTES = 1_000_000

type Env = Record<string, string | undefined>

/** The model settings, or null when the key or the model is not set. */
export function readLlmConfig(env: Env = process.env): LlmConfig | null {
  const apiKey = env.LLM_API_KEY?.trim()
  const model = env.LLM_MODEL?.trim()
  if (!apiKey || !model) return null
  const baseUrl = (env.LLM_BASE_URL?.trim() || DEFAULT_LLM_BASE_URL).replace(/\/+$/, "")
  const timeout = Number(env.LLM_TIMEOUT_MS)
  return { baseUrl, apiKey, model, timeoutMs: Number.isFinite(timeout) && timeout >= 1000 ? timeout : DEFAULT_TIMEOUT_MS }
}

export function llmConfigured(env: Env = process.env) {
  return readLlmConfig(env) !== null
}

/** A failed model call. It carries a status at most, never the request or the reply, so it is safe to log. */
export class LlmError extends Error {
  readonly status: number | null

  constructor(message: string, status: number | null = null) {
    super(message)
    this.name = "LlmError"
    this.status = status
  }
}

export type JsonSchemaFormat = { name: string; schema: Record<string, unknown> }

/**
 * Asks for one JSON reply. The reply is requested as a JSON schema; a server that does not know that option
 * is asked again with plain JSON mode. Returns the text of the reply.
 */
export async function completeJson(
  config: LlmConfig,
  messages: ChatMessage[],
  format: JsonSchemaFormat,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const structured = { type: "json_schema", json_schema: { name: format.name, strict: true, schema: format.schema } }
  try {
    return await request(config, messages, structured, fetchImpl)
  } catch (error) {
    if (error instanceof LlmError && (error.status === 400 || error.status === 404 || error.status === 422)) {
      return request(config, messages, { type: "json_object" }, fetchImpl)
    }
    throw error
  }
}

async function request(
  config: LlmConfig,
  messages: ChatMessage[],
  responseFormat: Record<string, unknown>,
  fetchImpl: typeof fetch,
): Promise<string> {
  let response: Response
  try {
    response = await fetchImpl(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.apiKey}` },
      body: JSON.stringify({ model: config.model, messages, temperature: 0.2, response_format: responseFormat }),
      signal: AbortSignal.timeout(config.timeoutMs),
      cache: "no-store",
    })
  } catch {
    throw new LlmError("The model could not be reached.")
  }
  if (!response.ok) throw new LlmError("The model answered with an error.", response.status)

  const length = Number(response.headers.get("content-length"))
  if (Number.isFinite(length) && length > MAX_REPLY_BYTES) throw new LlmError("The model reply was too large.")
  let payload: unknown
  try {
    payload = JSON.parse(await response.text())
  } catch {
    throw new LlmError("The model reply was not JSON.")
  }
  const content = replyText(payload)
  if (content === null) throw new LlmError("The model reply had no text.")
  return content
}

function replyText(payload: unknown): string | null {
  if (typeof payload !== "object" || payload === null) return null
  const choices = (payload as { choices?: unknown }).choices
  if (!Array.isArray(choices)) return null
  const message = (choices[0] as { message?: { content?: unknown } } | undefined)?.message
  return typeof message?.content === "string" ? message.content : null
}
