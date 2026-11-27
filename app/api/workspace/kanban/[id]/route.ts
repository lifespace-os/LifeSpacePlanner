import { handleMoveCard } from "@/lib/cards-api-write-handler"

export const dynamic = "force-dynamic"

type Context = { params: Promise<{ id: string }> }

/** Moves or reorders one kanban card with the same rules as the board. */
export async function PATCH(request: Request, { params }: Context) {
  const { id } = await params
  return handleMoveCard(request, id)
}
