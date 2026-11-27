import { handleUpdateCard } from "@/lib/cards-api-write-handler"

export const dynamic = "force-dynamic"

type Context = { params: Promise<{ id: string }> }

/** Partial update of one live card. There is no DELETE here: cards are never hard-deleted through this API. */
export async function PATCH(request: Request, { params }: Context) {
  const { id } = await params
  return handleUpdateCard(request, id)
}
