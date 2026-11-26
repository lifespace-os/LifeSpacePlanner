"use client"

import { useState } from "react"
import clsx from "clsx"
import { CalendarCheck, Columns3 } from "lucide-react"
import { useLanguage } from "@/components/language-provider"
import { MobileKanban } from "@/components/mobile/mobile-kanban"
import { MobileToday } from "@/components/mobile/mobile-today"
import { useWorkspace } from "@/components/workspace-provider"

type Tab = "kanban" | "today"

const TABS: { id: Tab; labelKey: "mobile.tab.kanban" | "mobile.tab.today"; Icon: typeof Columns3 }[] = [
  { id: "kanban", labelKey: "mobile.tab.kanban", Icon: Columns3 },
  { id: "today", labelKey: "mobile.tab.today", Icon: CalendarCheck },
]

/** The phone layout: one screen at a time, with a tab bar at the bottom. */
export function MobileApp() {
  const { t } = useLanguage()
  const { status } = useWorkspace()
  const [tab, setTab] = useState<Tab>("kanban")
  const problem = status === "error" ? t("nav.saveError") : status === "conflict" ? t("nav.saveConflict") : null

  return (
    <div className="flex h-dvh flex-col bg-board text-ink">
      {problem && (
        <p role="alert" className="shrink-0 bg-accent-soft px-4 py-2 text-sm text-accent">
          {problem}
        </p>
      )}

      <div className="min-h-0 flex-1">
        <div role="tabpanel" id="mobile-panel-kanban" aria-labelledby="mobile-tab-kanban" hidden={tab !== "kanban"} className="h-full">
          <MobileKanban />
        </div>
        <div role="tabpanel" id="mobile-panel-today" aria-labelledby="mobile-tab-today" hidden={tab !== "today"} className="h-full">
          <MobileToday />
        </div>
      </div>

      <nav
        role="tablist"
        aria-label={t("mobile.tabs")}
        className="flex shrink-0 border-t border-line bg-card pb-[env(safe-area-inset-bottom)]"
      >
        {TABS.map(({ id, labelKey, Icon }) => {
          const selected = tab === id
          return (
            <button
              key={id}
              type="button"
              role="tab"
              id={`mobile-tab-${id}`}
              aria-selected={selected}
              aria-controls={`mobile-panel-${id}`}
              onClick={() => setTab(id)}
              className={clsx(
                "flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-medium focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
                selected ? "text-accent" : "text-ink-soft",
              )}
            >
              <Icon aria-hidden="true" className="size-6" />
              {t(labelKey)}
            </button>
          )
        })}
      </nav>
    </div>
  )
}
