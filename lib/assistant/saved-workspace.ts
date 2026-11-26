import { readFile } from "fs/promises"
import path from "path"
import { dataDir } from "@/lib/data-dir"
import { parseWorkspace, type WorkspaceDoc } from "@/lib/workspace"

/** The saved workspace, read only. A missing or broken file gives null, and nothing is written. */
export async function readSavedWorkspace(): Promise<WorkspaceDoc | null> {
  try {
    const text = await readFile(path.join(dataDir(), "workspace.json"), "utf8")
    const parsed = parseWorkspace(JSON.parse(text))
    return parsed.ok ? parsed.doc : null
  } catch {
    return null
  }
}
