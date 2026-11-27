import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { SigninForm } from "@/components/account/signin-form"
import { isAuthEnabled, safeCallbackPath } from "@/lib/auth-config"

export const metadata: Metadata = { title: "Sign in — LifeSpace Planner" }
export const dynamic = "force-dynamic"

type SearchParams = Promise<{ callbackUrl?: string | string[]; error?: string | string[] }>

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value
}

export default async function SigninPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams
  const callbackUrl = safeCallbackPath(first(params.callbackUrl))

  // With sign-in off there is nothing to do here.
  if (!isAuthEnabled()) redirect(callbackUrl)

  const error = first(params.error)
  const problem = error === "AccessDenied" ? "notAllowed" : error ? "failed" : null

  return <SigninForm callbackUrl={callbackUrl} problem={problem} />
}
