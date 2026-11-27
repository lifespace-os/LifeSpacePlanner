import { mkdir, rename, stat, writeFile } from "fs/promises"
import path from "path"
import { allowedEmails, ownerEmail, sanitizeUserId, type AuthEnv } from "@/lib/auth-config"
import { dataDir } from "@/lib/data-dir"

/** Who is asking. "local" is the single-person mode (auth off): the legacy paths, no sign-in. */
export type Identity = { kind: "local" } | { kind: "user"; id: string; email: string | null }

export type StoragePaths = {
  /** The folder that holds this person's files. */
  root: string
  workspaceFile: string
  mediaDir: string
}

export const LEGACY_MARKER = ".legacy-workspace-migrated"

/** The workspace and media folders for one identity under `base` (the data folder). */
export function storagePaths(identity: Identity, base: string = dataDir()): StoragePaths {
  if (identity.kind === "local") {
    return { root: base, workspaceFile: path.join(base, "workspace.json"), mediaDir: path.join(base, "media") }
  }
  const id = sanitizeUserId(identity.id)
  if (!id) throw new Error("The user id cannot be used as a folder name.")
  const root = path.join(base, "users", id)
  return { root, workspaceFile: path.join(root, "workspace.json"), mediaDir: path.join(root, "media") }
}

async function exists(target: string) {
  try {
    await stat(target)
    return true
  } catch {
    return false
  }
}

/** Whether this signed-in person is the one who inherits the old single workspace. */
export function isMigrationTarget(email: string | null, env: AuthEnv = process.env) {
  const owner = ownerEmail(env)
  const address = email?.trim().toLowerCase() ?? ""
  if (owner) return address !== "" && address === owner
  // With an allowlist the sign-in check has already admitted this person; with none, the first person in inherits it.
  if (allowedEmails(env).length > 0) return address !== ""
  return true
}

export type MigrationResult = "moved" | "not-needed" | "not-target"

/**
 * Moves the old single workspace (and its media folder) into the first eligible person's folder, once.
 * The files are renamed, never copied, and the marker is written after the move. Nothing is deleted before then.
 */
export async function migrateLegacyWorkspace(
  identity: Identity,
  base: string = dataDir(),
  env: AuthEnv = process.env,
): Promise<MigrationResult> {
  if (identity.kind !== "user") return "not-needed"
  const marker = path.join(base, LEGACY_MARKER)
  if (await exists(marker)) return "not-needed"

  const legacy = storagePaths({ kind: "local" }, base)
  if (!(await exists(legacy.workspaceFile))) return "not-needed"

  const target = storagePaths(identity, base)
  if (await exists(target.workspaceFile)) return "not-needed"
  if (!isMigrationTarget(identity.email, env)) return "not-target"

  await mkdir(target.root, { recursive: true })
  try {
    await rename(legacy.workspaceFile, target.workspaceFile)
  } catch (error) {
    // A parallel request got there first: the file is already gone, so there is nothing left to move.
    if (isCode(error, "ENOENT")) return "not-needed"
    throw error
  }

  if ((await exists(legacy.mediaDir)) && !(await exists(target.mediaDir))) {
    try {
      await rename(legacy.mediaDir, target.mediaDir)
    } catch {
      console.error("auth: the old media folder could not be moved; it is left where it was")
    }
  }

  await writeFile(marker, new Date().toISOString())
  return "moved"
}

const prepared = new Set<string>()

/** Runs the one-time move for a signed-in person, at most once per process for each person. */
export async function prepareStorage(identity: Identity) {
  if (identity.kind !== "user" || prepared.has(identity.id)) return
  try {
    await migrateLegacyWorkspace(identity)
    prepared.add(identity.id)
  } catch {
    console.error("auth: the one-time workspace move failed and will be tried again")
  }
}

function isCode(error: unknown, code: string) {
  return typeof error === "object" && error !== null && "code" in error && error.code === code
}
