type Env = Record<string, string | undefined>

/**
 * True when the request comes from a page of this app. The Origin header must be there and name this host
 * (or a host listed in LLM_ALLOWED_ORIGINS). A browser sets Origin on a POST and a page cannot change it.
 */
export function isSameOrigin(request: Request, env: Env = process.env): boolean {
  const origin = request.headers.get("origin")
  if (!origin) return false
  const site = request.headers.get("sec-fetch-site")
  if (site && site !== "same-origin") return false
  let originHost: string
  try {
    originHost = new URL(origin).host
  } catch {
    return false
  }
  const hosts = [request.headers.get("host"), request.headers.get("x-forwarded-host")]
    .flatMap((value) => (value ? value.split(",") : []))
    .map((value) => value.trim().toLowerCase())
  const extra = (env.LLM_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
    .map((value) => {
      try {
        return new URL(value).host.toLowerCase()
      } catch {
        return value.toLowerCase()
      }
    })
  return [...hosts, ...extra].includes(originHost.toLowerCase())
}

export type LimitedJson = { ok: true; value: unknown } | { ok: false; status: 400 | 413 }

/** Reads a JSON body of at most `maxBytes`. A body that is too long is refused before it is all read. */
export async function readLimitedJson(request: Request, maxBytes: number): Promise<LimitedJson> {
  const declared = Number(request.headers.get("content-length"))
  if (Number.isFinite(declared) && declared > maxBytes) return { ok: false, status: 413 }
  if (!request.body) return { ok: false, status: 400 }

  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel()
      return { ok: false, status: 413 }
    }
    chunks.push(value)
  }
  const text = new TextDecoder().decode(Buffer.concat(chunks))
  try {
    return { ok: true, value: JSON.parse(text) }
  } catch {
    return { ok: false, status: 400 }
  }
}

export type RateLimiter = { take: (key: string) => { ok: true } | { ok: false; retryAfterSeconds: number } }

/** A sliding window kept in memory: at most `limit` calls per `windowMs` for each key. */
export function createRateLimiter(limit: number, windowMs: number, now: () => number = Date.now): RateLimiter {
  const calls = new Map<string, number[]>()
  return {
    take(key) {
      const time = now()
      const recent = (calls.get(key) ?? []).filter((at) => time - at < windowMs)
      if (recent.length >= limit) {
        calls.set(key, recent)
        return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((recent[0] + windowMs - time) / 1000)) }
      }
      recent.push(time)
      calls.set(key, recent)
      return { ok: true }
    },
  }
}
