"use client"

import useSWRImmutable from "swr/immutable"

async function readStatus(url: string): Promise<boolean> {
  const response = await fetch(url, { cache: "no-store" })
  if (!response.ok) return false
  const body = (await response.json()) as { configured?: unknown }
  return body.configured === true
}

/** Whether the server has an AI key and a model. Undefined until the answer comes. */
export function useAssistantConfigured(): boolean | undefined {
  const { data } = useSWRImmutable("/api/assistant/status", readStatus, { shouldRetryOnError: false })
  return data
}
