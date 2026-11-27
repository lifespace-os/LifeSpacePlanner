import { readFile, unlink } from "fs/promises"
import path from "path"
import { requireUser } from "@/lib/auth-guard"
import { isMediaId } from "@/lib/media"

const CONTENT_TYPE: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" }

/** Sends one stored picture. Only ids this app made are served, so no other path can be reached. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = await requireUser()
  if (!guard.ok) return guard.response
  const { id } = await context.params
  if (!isMediaId(id)) return new Response("Not found", { status: 404 })
  try {
    const bytes = await readFile(path.join(guard.paths.mediaDir, id))
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": CONTENT_TYPE[id.slice(id.lastIndexOf(".") + 1)],
        "Cache-Control": "private, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    })
  } catch {
    return new Response("Not found", { status: 404 })
  }
}

/** Removes one stored picture. The app asks only when nothing, the trash included, still points at it. */
export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = await requireUser()
  if (!guard.ok) return guard.response
  const { id } = await context.params
  if (!isMediaId(id)) return new Response("Not found", { status: 404 })
  try {
    await unlink(path.join(guard.paths.mediaDir, id))
  } catch (error) {
    const missing = typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT"
    if (!missing) return new Response("Could not remove the picture", { status: 500 })
  }
  return new Response(null, { status: 204 })
}
