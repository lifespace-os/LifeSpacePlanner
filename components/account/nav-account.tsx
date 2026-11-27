"use client"

import { SignOutButton } from "@/components/account/sign-out-button"
import { useAccount } from "@/components/account/use-account"

/** Email and Sign out for the desktop header. Renders nothing while sign-in is off. */
export function NavAccount() {
  const account = useAccount()
  if (!account?.enabled || !account.email) return null

  return (
    <div className="ml-1 flex items-center gap-2">
      <span className="hidden max-w-40 truncate text-xs text-ink-soft xl:inline">{account.email}</span>
      <SignOutButton className="rounded-md px-3 py-1.5 text-sm text-ink-soft transition-colors hover:bg-line/50 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60" />
    </div>
  )
}
