"use client"

import { useCallback, useEffect, useState } from "react"
import { LayoutDashboard, Waypoints } from "lucide-react"
import { useLanguage } from "@/components/language-provider"

export type WhiteboardView = "board" | "graph"

const VIEW_COOKIE = "kaizen_whiteboard_view"
const ONE_YEAR = 60 * 60 * 24 * 365

/**
 * Which view of the Whiteboard the person last chose. It is a screen preference, not workspace data, so a
 * plain cookie remembers it in this browser.
 */
export function useWhiteboardView() {
  const [view, setViewState] = useState<WhiteboardView>("board")

  useEffect(() => {
    if (document.cookie.split("; ").includes(`${VIEW_COOKIE}=graph`)) setViewState("graph")
  }, [])

  const setView = useCallback((next: WhiteboardView) => {
    setViewState(next)
    document.cookie = `${VIEW_COOKIE}=${next}; path=/; max-age=${ONE_YEAR}; samesite=lax`
  }, [])

  return [view, setView] as const
}

type Props = {
  view: WhiteboardView
  onChange: (view: WhiteboardView) => void
}

/** Round button fixed at the bottom-right: the graph icon while the whiteboard shows, the board icon while the graph shows. */
export function GraphViewToggle({ view, onChange }: Props) {
  const { t } = useLanguage()
  const toGraph = view === "board"
  const label = toGraph ? t("graph.show") : t("graph.hide")
  const Icon = toGraph ? Waypoints : LayoutDashboard

  return (
    <button
      type="button"
      onClick={() => onChange(toGraph ? "graph" : "board")}
      aria-label={label}
      title={label}
      className="fixed bottom-[var(--graph-toggle-bottom,max(1.25rem,env(safe-area-inset-bottom)))] right-4 z-40 flex size-14 items-center justify-center rounded-full border border-line bg-card text-ink shadow-lg transition-[bottom,transform] duration-200 hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none sm:right-[var(--graph-toggle-right,1.5rem)] sm:transition-transform"
    >
      <Icon aria-hidden="true" className="size-6" />
    </button>
  )
}
