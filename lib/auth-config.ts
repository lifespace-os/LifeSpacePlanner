/** Settings that decide whether sign-in is on, and who may sign in. Pure, so the rules can be tested without a server. */

export type AuthEnv = Record<string, string | undefined>

function clean(value: string | undefined) {
  return value?.trim() ?? ""
}

/** Sign-in is on only when the secret and both Google values are set and AUTH_DISABLED is not "true". */
export function isAuthEnabled(env: AuthEnv = process.env) {
  if (clean(env.AUTH_DISABLED).toLowerCase() === "true") return false
  return Boolean(clean(env.AUTH_SECRET) && clean(env.AUTH_GOOGLE_ID) && clean(env.AUTH_GOOGLE_SECRET))
}

function emailList(value: string | undefined) {
  return clean(value)
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean)
}

/** The ALLOWED_EMAILS list, lower-cased. Empty when the variable is not set. */
export function allowedEmails(env: AuthEnv = process.env) {
  return emailList(env.ALLOWED_EMAILS)
}

/** The OWNER_EMAIL value, lower-cased, or null when it is not set. */
export function ownerEmail(env: AuthEnv = process.env) {
  const owner = clean(env.OWNER_EMAIL).toLowerCase()
  return owner || null
}

/** True when no allowlist is set, or the email is on it. Matching ignores case and spaces. */
export function isEmailAllowed(email: string | null | undefined, env: AuthEnv = process.env) {
  const list = allowedEmails(env)
  if (list.length === 0) return true
  const candidate = typeof email === "string" ? email.trim().toLowerCase() : ""
  return candidate !== "" && list.includes(candidate)
}

const USER_ID_MAX = 128

/**
 * The part of an Auth.js user id that may appear in a folder name: only letters, digits, "_" and "-" are kept.
 * Dots and slashes are dropped, so no id can point outside the users folder. An id with nothing left is refused.
 */
export function sanitizeUserId(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const kept = raw.replace(/[^A-Za-z0-9_-]/g, "").slice(0, USER_ID_MAX)
  return kept === "" ? null : kept
}

/**
 * The id a person's folder is named after: the provider's own account id (for Google, the `sub`).
 * Without an adapter Auth.js hands every OAuth sign-in a fresh random `user.id`, so that value must never be used.
 * Returns null when the provider gave no usable account id; the sign-in is then refused.
 */
export function stableUserId(account: { providerAccountId?: unknown } | null | undefined): string | null {
  return sanitizeUserId(account?.providerAccountId)
}

/** A same-origin path to return to after sign-in, or "/" for anything else. */
export function safeCallbackPath(raw: unknown) {
  if (typeof raw !== "string") return "/"
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return "/"
  if (/[\u0000-\u001f]/.test(raw)) return "/"
  if (raw === "/signin" || raw.startsWith("/signin?") || raw.startsWith("/signin/")) return "/"
  return raw
}
