"use client"

import useSWRImmutable from "swr/immutable"

export type Account = { enabled: boolean; email: string | null }

async function readAccount(url: string): Promise<Account> {
  const response = await fetch(url, { cache: "no-store" })
  if (!response.ok) return { enabled: false, email: null }
  const body = (await response.json()) as { enabled?: unknown; email?: unknown }
  return { enabled: body.enabled === true, email: typeof body.email === "string" ? body.email : null }
}

/** Who is signed in. Undefined until the answer comes; `enabled` is false when sign-in is off. */
export function useAccount(): Account | undefined {
  const { data } = useSWRImmutable("/api/account", readAccount, { shouldRetryOnError: false })
  return data
}
