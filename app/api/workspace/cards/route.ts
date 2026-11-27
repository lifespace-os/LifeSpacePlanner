import { handleCardsRequest } from "@/lib/cards-api-handler"
import { handleCreateCard } from "@/lib/cards-api-write-handler"

export const dynamic = "force-dynamic"

/** Read-only list of the person's cards. Guarded by the X-API-Key header (the read key), not by a session. */
export async function GET(request: Request) {
  return handleCardsRequest(request)
}

/** Creates one card. Guarded by the write key and a revision, not by a session. */
export async function POST(request: Request) {
  return handleCreateCard(request)
}
