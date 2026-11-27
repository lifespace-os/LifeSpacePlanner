"use client"

import { useEffect, useState } from "react"
import { signIn } from "next-auth/react"
import { LANGUAGES, translate, type Language, type MessageKey } from "@/lib/i18n"

type Problem = "notAllowed" | "failed" | null

function GoogleMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0">
      <path
        fill="#4285F4"
        d="M22.5 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h5.9a5.05 5.05 0 0 1-2.19 3.31v2.75h3.55c2.08-1.91 3.28-4.73 3.28-8.09Z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.55-2.75c-.98.66-2.24 1.05-3.73 1.05-2.87 0-5.3-1.94-6.17-4.55H2.17v2.84A11 11 0 0 0 12 23Z"
      />
      <path
        fill="#FBBC05"
        d="M5.83 14.09a6.6 6.6 0 0 1 0-4.18V7.07H2.17a11 11 0 0 0 0 9.86l3.66-2.84Z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.07.56 4.21 1.65l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.17 7.07l3.66 2.84C6.7 7.32 9.13 5.38 12 5.38Z"
      />
    </svg>
  )
}

/** The one way in. Words come straight from the message lists, because no workspace (and no saved language) exists yet. */
export function SigninForm({ callbackUrl, problem }: { callbackUrl: string; problem: Problem }) {
  const [lang, setLang] = useState<Language>("en")
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const t = (key: MessageKey) => translate(lang, key)

  useEffect(() => {
    const preferred = navigator.language.toLowerCase().startsWith("ru") ? "ru" : "en"
    setLang(preferred)
  }, [])

  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])

  async function start() {
    setBusy(true)
    setFailed(false)
    try {
      await signIn("google", { redirectTo: callbackUrl })
    } catch {
      setBusy(false)
      setFailed(true)
    }
  }

  const message =
    problem === "notAllowed" ? t("auth.signin.notAllowed") : problem === "failed" || failed ? t("auth.signin.failed") : null

  return (
    <main className="flex min-h-dvh items-center justify-center bg-desk px-6 py-10">
      <div className="flex w-full max-w-sm flex-col gap-6 rounded-md border border-line bg-board p-8 shadow-sm">
        <div className="flex items-start justify-between gap-4">
          <p className="flex items-baseline gap-2 text-ink">
            <span className="font-serif text-xl font-medium tracking-tight">LifeSpace</span>
          </p>
          <div role="group" aria-label={t("auth.signin.language")} className="flex gap-1">
            {LANGUAGES.map((language) => (
              <button
                key={language.id}
                type="button"
                lang={language.id}
                aria-pressed={lang === language.id}
                onClick={() => setLang(language.id)}
                className={`min-h-11 min-w-11 rounded-md px-3 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                  lang === language.id ? "bg-ink text-board" : "text-ink-soft hover:bg-line/40"
                }`}
              >
                {language.id.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <h1 className="font-serif text-4xl font-medium tracking-tight text-ink text-balance">{t("auth.signin.title")}</h1>
          <p className="text-sm leading-relaxed text-ink-soft text-pretty">{t("auth.signin.lead")}</p>
        </div>

        {message && (
          <p role="alert" className="rounded-md bg-accent-soft px-3 py-2 text-sm text-accent">
            {message}
          </p>
        )}

        <button
          type="button"
          onClick={start}
          disabled={busy}
          className="flex min-h-11 items-center justify-center gap-3 rounded-md bg-ink px-4 py-2 text-sm text-board transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60"
        >
          <span className="flex size-6 items-center justify-center rounded-full bg-board">
            <GoogleMark />
          </span>
          {busy ? t("auth.signin.working") : t("auth.signin.google")}
        </button>

        <p className="text-xs leading-relaxed text-ink-soft text-pretty">{t("auth.signin.newHere")}</p>
      </div>
    </main>
  )
}
