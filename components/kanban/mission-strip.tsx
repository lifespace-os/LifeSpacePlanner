"use client"

import { useState } from "react"
import Link from "next/link"
import clsx from "clsx"
import { useLanguage } from "@/components/language-provider"

type MissionStripProps = {
  missionText: string
  filtering: boolean
  shown: number
  total: number
  onToggle: () => void
}

/** The saved mission sentence above the board. Pressing it keeps only the cards with a path to the mission. */
export function MissionStrip({ missionText, filtering, shown, total, onToggle }: MissionStripProps) {
  const { t } = useLanguage()
  const [open, setOpen] = useState(false)

  if (!missionText) {
    return (
      <p className="mx-6 mb-3 text-sm text-ink-soft">
        {t("missionStrip.emptyBefore")}{" "}
        <Link href="/" className="font-medium text-ink underline underline-offset-2 hover:text-accent">
          {t("nav.whiteboard")}
        </Link>
        {t("missionStrip.emptyAfter")}
      </p>
    )
  }

  return (
    <div
      className={clsx(
        "group mx-6 mb-3 flex items-start gap-1 rounded-lg border transition-colors",
        filtering ? "border-accent bg-accent-soft" : "border-accent/30 bg-accent-soft/60 hover:bg-accent-soft",
      )}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={filtering}
        aria-label={
          filtering
            ? t("missionStrip.ariaFiltering", { mission: missionText, shown, total })
            : t("missionStrip.ariaPlain", { mission: missionText })
        }
        className="flex min-w-0 flex-1 items-center justify-between gap-4 rounded-lg px-4 py-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <span className="flex min-w-0 items-baseline gap-3">
          <span className="shrink-0 text-[11px] uppercase tracking-[0.18em] text-ink-soft">{t("missionStrip.title")}</span>
          <span
            className={clsx(
              "min-w-0 font-serif text-base leading-snug text-ink",
              open ? "text-pretty" : "truncate group-hover:whitespace-normal group-hover:text-pretty group-focus-within:whitespace-normal group-focus-within:text-pretty",
            )}
          >
            {`\u201C${missionText}\u201D`}
          </span>
        </span>
        <span className="shrink-0 text-right text-sm text-ink-soft" aria-hidden="true">
          {filtering ? t("missionStrip.count", { shown, total }) : t("missionStrip.showOnly")}
        </span>
      </button>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label={t(open ? "missionStrip.collapse" : "missionStrip.expand")}
        className="mr-1 mt-1 shrink-0 rounded-md px-2 py-1 text-sm text-ink-soft hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <span aria-hidden="true">{open ? "\u25B4" : "\u25BE"}</span>
      </button>
    </div>
  )
}
