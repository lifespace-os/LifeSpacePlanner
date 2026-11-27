import { mkdir, readFile, rename, writeFile } from "fs/promises"
import path from "path"
import { parseWorkspace, type WorkspaceDoc } from "@/lib/workspace"

export type StoredWorkspace =
  | { missing: true }
  | { missing: false; doc: WorkspaceDoc }
  | { missing: false; error: string }

function isEnoent(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT"
}

/**
 * Reads one workspace file. A missing file is `{ missing: true }`, not an error. A broken file is reported and left alone.
 * It never copies a seed, never creates a folder and never writes.
 */
export async function readStoredWorkspace(filePath: string): Promise<StoredWorkspace> {
  let text: string
  try {
    text = await readFile(filePath, "utf8")
  } catch (error) {
    if (isEnoent(error)) return { missing: true }
    return { missing: false, error: "Could not read the workspace file." }
  }
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return { missing: false, error: "The workspace file is not valid JSON." }
  }
  const parsed = parseWorkspace(json)
  if (!parsed.ok) return { missing: false, error: parsed.reason }
  return { missing: false, doc: parsed.doc }
}

/** Writes the whole document next to the file, then renames it over the file, so a reader never sees half a file. */
export async function writeWorkspaceAtomic(filePath: string, doc: WorkspaceDoc) {
  await mkdir(path.dirname(filePath), { recursive: true })
  const temporary = `${filePath}.tmp`
  await writeFile(temporary, JSON.stringify(doc, null, 2))
  await rename(temporary, filePath)
}
