import { timingSafeEqual } from "crypto"
import { sanitizeUserId } from "@/lib/auth-config"

type Env = Record<string, string | undefined>
type HeaderSource = { get(name: string): string | null }

export type CardsApiAccess =
  | { ok: true; userId: string }
  | { ok: false; status: 401 | 503; body: { error: string } }

const UNAUTHORIZED: CardsApiAccess = { ok: false, status: 401, body: { error: "unauthorized" } }

/** Constant-time comparison. A length mismatch still does a comparison, so the time does not hint at the length. */
function sameSecret(given: string, expected: string) {
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  if (a.length !== b.length) {
    timingSafeEqual(b, b)
    return false
  }
  return timingSafeEqual(a, b)
}

function checkAccess(headers: HeaderSource, env: Env, keyName: "CARDS_API_KEY" | "CARDS_API_WRITE_KEY"): CardsApiAccess {
  const expected = env[keyName]?.trim()
  const given = headers.get("x-api-key")?.trim()
  if (!expected || !given) return UNAUTHORIZED
  if (!sameSecret(given, expected)) return UNAUTHORIZED

  const userId = sanitizeUserId(env.CARDS_API_USER_ID?.trim())
  if (!userId) return { ok: false, status: 503, body: { error: "cards api is not configured" } }
  return { ok: true, userId }
}

/**
 * Checks the X-API-Key header against the read key and finds the one folder the key may read.
 * Fails closed: an unset key always gives 401, and an unusable user id gives 503 without reading anything.
 */
export function checkCardsApiAccess(headers: HeaderSource, env: Env = process.env): CardsApiAccess {
  return checkAccess(headers, env, "CARDS_API_KEY")
}

/**
 * The same check for the write routes, against `CARDS_API_WRITE_KEY` only. The read key is never accepted here,
 * and the write key is never accepted by the read route.
 */
export function checkCardsWriteAccess(headers: HeaderSource, env: Env = process.env): CardsApiAccess {
  return checkAccess(headers, env, "CARDS_API_WRITE_KEY")
}
