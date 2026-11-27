import { isAuthEnabled, isEmailAllowed, sanitizeUserId, type AuthEnv } from "@/lib/auth-config"
import { prepareStorage, storagePaths, type Identity, type StoragePaths } from "@/lib/user-storage"

export type SessionLike = { user?: { id?: string | null; email?: string | null } | null } | null | undefined

export type Guard =
  | { ok: true; identity: Identity; paths: StoragePaths; key: string }
  | { ok: false; response: Response }

export function unauthorized() {
  return Response.json({ error: "unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } })
}

/**
 * Decides who is asking. With sign-in off it is the local person and the old paths. With it on, a valid session
 * for an allowed email is required, and the paths are that person's own folder.
 */
export async function resolveGuard(
  getSession: () => Promise<SessionLike>,
  env: AuthEnv = process.env,
  base?: string,
): Promise<Guard> {
  if (!isAuthEnabled(env)) {
    const identity: Identity = { kind: "local" }
    return { ok: true, identity, paths: storagePaths(identity, base), key: "local" }
  }

  let session: SessionLike
  try {
    session = await getSession()
  } catch {
    return { ok: false, response: unauthorized() }
  }

  const id = sanitizeUserId(session?.user?.id)
  const email = session?.user?.email ?? null
  if (!id || !isEmailAllowed(email, env)) return { ok: false, response: unauthorized() }

  const identity: Identity = { kind: "user", id, email }
  return { ok: true, identity, paths: storagePaths(identity, base), key: id }
}

/** The guard every protected route calls first. Also runs the one-time move of the old single workspace. */
export async function requireUser(): Promise<Guard> {
  const guard = await resolveGuard(async () => {
    const { auth } = await import("@/auth")
    return (await auth()) as SessionLike
  })
  if (guard.ok) await prepareStorage(guard.identity)
  return guard
}
