import { readFile } from "fs/promises"
import { checkCardsApiAccess } from "@/lib/cards-api-auth"
import { filterCards, mapCards, parseTypeFilter } from "@/lib/cards-api"
import { dataDir } from "@/lib/data-dir"
import { storagePaths } from "@/lib/user-storage"
import { parseWorkspace } from "@/lib/workspace"

const NO_STORE = { "Cache-Control": "no-store" }

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: NO_STORE })
}

function isEnoent(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT"
}

/**
 * Read-only list of one person's live cards, for a script or an LLM. No session: the X-API-Key header is the only credential.
 * It reads one file and writes nothing: no seed copy, no folder, no migration.
 */
export async function handleCardsRequest(
  request: Request,
  env: Record<string, string | undefined> = process.env,
  base: string = dataDir(),
): Promise<Response> {
  const access = checkCardsApiAccess(request.headers, env)
  if (!access.ok) return json(access.body, access.status)

  const type = parseTypeFilter(new URL(request.url).searchParams.get("type"))
  if (type === "invalid") return json({ error: "type must be mission, backlog or day-task" }, 400)

  const { workspaceFile } = storagePaths({ kind: "user", id: access.userId, email: null }, base)
  let text: string
  try {
    text = await readFile(workspaceFile, "utf8")
  } catch (error) {
    if (isEnoent(error)) return json({ cards: [] })
    return json({ error: "Could not read the workspace file." }, 422)
  }

  let parsedJson: unknown
  try {
    parsedJson = JSON.parse(text)
  } catch {
    return json({ error: "The workspace file is not valid JSON." }, 422)
  }
  const parsed = parseWorkspace(parsedJson)
  if (!parsed.ok) return json({ error: parsed.reason }, 422)

  return json({ cards: filterCards(mapCards(parsed.doc), type) })
}
