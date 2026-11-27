import { handleAddTag, handleRemoveTag } from "@/lib/cards-api-write-handler"

export const dynamic = "force-dynamic"

type Context = { params: Promise<{ id: string }> }

/** Adds one hashtag to a card. */
export async function POST(request: Request, { params }: Context) {
  const { id } = await params
  return handleAddTag(request, id)
}

/** Removes one hashtag from a card. The card itself stays. */
export async function DELETE(request: Request, { params }: Context) {
  const { id } = await params
  return handleRemoveTag(request, id)
}
