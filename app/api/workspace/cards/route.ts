import { handleCardsRequest } from "@/lib/cards-api-handler"

export const dynamic = "force-dynamic"

/** Read-only list of the person's cards. Guarded by the X-API-Key header, not by a session. */
export async function GET(request: Request) {
  return handleCardsRequest(request)
}
