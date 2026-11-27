import { readFile } from "fs/promises"
import { parseWorkspace, type WorkspaceDoc } from "@/lib/workspace"

/** The saved workspace of one person, read only. A missing or broken file gives null, and nothing is written. */
export async function readSavedWorkspace(workspaceFile: string): Promise<WorkspaceDoc | null> {
  try {
    const text = await readFile(workspaceFile, "utf8")
    const parsed = parseWorkspace(JSON.parse(text))
    return parsed.ok ? parsed.doc : null
  } catch {
    return null
  }
}
