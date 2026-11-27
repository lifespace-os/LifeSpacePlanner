import { checkCardsWriteAccess } from "@/lib/cards-api-auth"
import {
  addTag,
  createCard,
  moveCard,
  noteToKanban,
  removeTag,
  updateCard,
  type WriteResult,
} from "@/lib/cards-api-write"
import { dataDir } from "@/lib/data-dir"
import { storagePaths } from "@/lib/user-storage"
import { emptyWorkspace, type WorkspaceDoc } from "@/lib/workspace"
import { readStoredWorkspace, writeWorkspaceAtomic } from "@/lib/workspace-file"

export const MAX_BODY_BYTES = 16 * 1024

const NO_STORE = { "Cache-Control": "no-store" }

type Env = Record<string, string | undefined>
type Mutate = (doc: WorkspaceDoc, fields: Record<string, unknown>) => WriteResult

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: NO_STORE })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** Reads at most MAX_BODY_BYTES. Returns null when the body is larger, without reading the rest. */
async function readLimitedText(request: Request): Promise<string | null> {
  const declared = Number(request.headers.get("content-length"))
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return null
  if (!request.body) return ""
  const reader = request.body.getReader()
  const decoder = new TextDecoder()
  let text = ""
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > MAX_BODY_BYTES) {
      await reader.cancel()
      return null
    }
    text += decoder.decode(value, { stream: true })
  }
  return text + decoder.decode()
}

/**
 * The revision a write is based on: the `If-Match` header (`5` or `"5"`), or `expectedRevision` in the body.
 * Both may be given if they agree. Neither is an error: a write is never last-write-wins.
 */
export function parseExpectedRevision(
  headers: { get(name: string): string | null },
  body: Record<string, unknown>,
): { ok: true; revision: number } | { ok: false; error: string } {
  const header = headers.get("if-match")?.trim()
  let fromHeader: number | undefined
  if (header) {
    const match = /^(?:W\/)?"?(\d+)"?$/.exec(header)
    if (!match) return { ok: false, error: "If-Match must be the current revision number." }
    fromHeader = Number(match[1])
  }
  let fromBody: number | undefined
  if (body.expectedRevision !== undefined) {
    const value = body.expectedRevision
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
      return { ok: false, error: "expectedRevision must be a whole number." }
    }
    fromBody = value
  }
  if (fromHeader !== undefined && fromBody !== undefined && fromHeader !== fromBody) {
    return { ok: false, error: "If-Match and expectedRevision disagree." }
  }
  const revision = fromHeader ?? fromBody
  if (revision === undefined || !Number.isSafeInteger(revision)) {
    return { ok: false, error: "Send the revision you based this on, as If-Match or expectedRevision." }
  }
  return { ok: true, revision }
}

/**
 * One write: check the write key, read the body, check the revision, change the document, and write it with the same
 * tmp-and-rename write the app uses. It reads only this person's file. It never copies the seed, never migrates a legacy
 * file, and never touches a session. A missing file starts from `emptyWorkspace()`.
 */
async function runWrite(request: Request, env: Env, base: string, mutate: Mutate): Promise<Response> {
  const access = checkCardsWriteAccess(request.headers, env)
  if (!access.ok) return json(access.body, access.status)

  const text = await readLimitedText(request)
  if (text === null) return json({ error: "The request body is too large." }, 400)
  let parsed: unknown = {}
  if (text.trim() !== "") {
    try {
      parsed = JSON.parse(text)
    } catch {
      return json({ error: "The request body is not valid JSON." }, 400)
    }
  }
  if (!isRecord(parsed)) return json({ error: "The request body must be a JSON object." }, 400)

  const expected = parseExpectedRevision(request.headers, parsed)
  if (!expected.ok) return json({ error: expected.error }, 400)
  const { expectedRevision: _revision, ...fields } = parsed

  const { workspaceFile } = storagePaths({ kind: "user", id: access.userId, email: null }, base)
  const stored = await readStoredWorkspace(workspaceFile)
  if (!stored.missing && "error" in stored) return json({ error: stored.error }, 422)
  const doc = stored.missing ? emptyWorkspace() : stored.doc
  const current = stored.missing ? 0 : doc.revision
  if (current !== expected.revision) {
    return json({ error: "The workspace changed somewhere else.", revision: current }, 409)
  }

  const result = mutate(doc, fields)
  if (!result.ok) return json({ error: result.error }, result.status)
  if (!result.changed) return json({ revision: current, card: result.card }, result.status)

  const next: WorkspaceDoc = { ...result.doc, revision: current + 1 }
  try {
    await writeWorkspaceAtomic(workspaceFile, next)
  } catch {
    return json({ error: "Could not write the workspace file." }, 500)
  }
  return json({ revision: next.revision, card: result.card, ...(result.copied ? { copied: result.copied } : {}) }, result.status)
}

export function handleCreateCard(request: Request, env: Env = process.env, base: string = dataDir()) {
  return runWrite(request, env, base, (doc, fields) => createCard(doc, fields))
}

export function handleUpdateCard(request: Request, id: string, env: Env = process.env, base: string = dataDir()) {
  return runWrite(request, env, base, (doc, fields) => updateCard(doc, id, fields))
}

export function handleAddTag(request: Request, id: string, env: Env = process.env, base: string = dataDir()) {
  return runWrite(request, env, base, (doc, fields) => addTag(doc, id, fields.tag))
}

export function handleRemoveTag(request: Request, id: string, env: Env = process.env, base: string = dataDir()) {
  return runWrite(request, env, base, (doc, fields) => removeTag(doc, id, fields.tag))
}

export function handleToKanban(request: Request, id: string, env: Env = process.env, base: string = dataDir()) {
  return runWrite(request, env, base, (doc, fields) => noteToKanban(doc, id, fields))
}

export function handleMoveCard(request: Request, id: string, env: Env = process.env, base: string = dataDir()) {
  return runWrite(request, env, base, (doc, fields) => moveCard(doc, id, fields))
}
