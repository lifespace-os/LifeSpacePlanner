import type { Suggestion, SuggestLanguage, SuggestNote } from "@/lib/assistant/suggest-tags"

/** The most cards the server takes in one request. A longer list goes in batches of this size. */
export const SUGGEST_BATCH = 40

export type SuggestError = "rate" | "off" | "partial" | "generic"

export type SuggestOutcome = { suggestions: Suggestion[]; error: SuggestError | null }

export function chunk<T>(items: T[], size: number): T[][] {
  const batches: T[][] = []
  for (let at = 0; at < items.length; at += size) batches.push(items.slice(at, at + size))
  return batches
}

/**
 * Asks the server for hashtag suggestions, 40 cards at a time. A batch that fails does not drop the batches
 * that worked: the outcome keeps their suggestions and reports "partial".
 */
export async function requestSuggestions(
  notes: SuggestNote[],
  language: SuggestLanguage,
  fetchImpl: typeof fetch = fetch,
): Promise<SuggestOutcome> {
  const suggestions: Suggestion[] = []
  let failed = 0
  let firstError: SuggestError | null = null

  for (const batch of chunk(notes, SUGGEST_BATCH)) {
    try {
      const response = await fetchImpl("/api/assistant/suggest-tags", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notes: batch, language }),
      })
      if (response.status === 503) return { suggestions, error: "off" }
      if (response.status === 429) {
        return { suggestions, error: suggestions.length > 0 ? "partial" : "rate" }
      }
      if (!response.ok) throw new Error("failed")
      const payload = (await response.json()) as { suggestions?: Suggestion[] }
      if (Array.isArray(payload.suggestions)) suggestions.push(...payload.suggestions)
    } catch {
      failed += 1
      firstError ??= "generic"
    }
  }

  if (failed === 0) return { suggestions, error: null }
  return { suggestions, error: suggestions.length > 0 ? "partial" : (firstError ?? "generic") }
}
