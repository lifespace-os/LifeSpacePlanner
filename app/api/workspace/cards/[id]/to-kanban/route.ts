import { handleToKanban } from "@/lib/cards-api-write-handler"

export const dynamic = "force-dynamic"

type Context = { params: Promise<{ id: string }> }

/** Turns a whiteboard card into a kanban task. This is a move: the note leaves the whiteboard. */
export async function POST(request: Request, { params }: Context) {
  const { id } = await params
  return handleToKanban(request, id)
}
