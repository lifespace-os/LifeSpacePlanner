"use client"

import { useState } from "react"
import { signOut } from "next-auth/react"
import { useT } from "@/components/language-provider"

/** Ends the session and returns to the sign-in page. `className` lets each place use its own button look. */
export function SignOutButton({ className }: { className: string }) {
  const t = useT()
  const [busy, setBusy] = useState(false)

  async function leave() {
    setBusy(true)
    try {
      await signOut({ redirectTo: "/signin" })
    } catch {
      setBusy(false)
    }
  }

  return (
    <button type="button" onClick={leave} disabled={busy} className={className}>
      {busy ? t("account.signingOut") : t("account.signOut")}
    </button>
  )
}
