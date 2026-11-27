"use client"

import { useId } from "react"
import { SignOutButton } from "@/components/account/sign-out-button"
import { useAccount } from "@/components/account/use-account"
import { useT } from "@/components/language-provider"

const secondaryButton =
  "min-h-11 rounded-md border border-line bg-card px-4 py-2 text-sm text-ink transition-colors hover:bg-line/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60"

/** The signed-in email and Sign out. With sign-in off it only says that cards stay on this machine. */
export function AccountSection({ className = "" }: { className?: string }) {
  const t = useT()
  const headingId = useId()
  const account = useAccount()
  if (!account) return null

  return (
    <section aria-labelledby={headingId} className={`flex flex-col gap-3 ${className}`}>
      <h2 id={headingId} className="font-serif text-2xl font-medium tracking-tight">
        {t("account.title")}
      </h2>
      {account.enabled && account.email ? (
        <>
          <p className="break-all text-sm text-ink-soft">{t("account.signedInAs", { email: account.email })}</p>
          <div>
            <SignOutButton className={secondaryButton} />
          </div>
        </>
      ) : (
        <p className="text-sm text-ink-soft">{t("account.local")}</p>
      )}
    </section>
  )
}
