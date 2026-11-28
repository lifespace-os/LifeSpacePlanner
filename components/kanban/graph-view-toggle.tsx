"use client"

import { useCallback, useEffect, useState } from "react"
import { Columns3, Waypoints } from "lucide-react"
import { useLanguage } from "@/components/language-provider"

export type BoardView = "columns" | "graph"

const VIEW_COOKIE = "kaizen_board_view"
const ONE_YEAR = 60 * 60 * 24 * 365

/**
 * Which view of the board the person last chose. It is a screen preference, not workspace data, so a plain
 * cookie remembers it in this browser, the same way the add button remembers being tucked away.
 */
export function useBoardView() {
  const [view, setViewState] = useState<BoardView>("columns")

  useEffect(() => {
    if (document.cookie.split("; ").includes(`${VIEW_COOKIE}=graph`)) setViewState("graph")
  }, [])

  const setView = useCallback((next: BoardView) => {
    setViewState(next)
    document.cookie = `${VIEW_COOKIE}=${next}; path=/; max-age=${ONE_YEAR}; samesite=lax`
  }, [])

  return [view, setView] as const
}

type Props = {
  view: BoardView
  onChange: (view: BoardView) => void
}

/** Round button at the bottom-right of the board: the graph icon while columns show, the columns icon while the graph shows. */
export function GraphViewToggle({ view, onChange }: Props) {
  const { t } = useLanguage()
  const toGraph = view === "columns"
  const label = toGraph ? t("graph.show") : t("graph.hide")
  const Icon = toGraph ? Waypoints : Columns3

  return (
    <button
      type="button"
      onClick={() => onChange(toGraph ? "graph" : "columns")}
      aria-label={label}
      title={label}
      className="absolute bottom-[max(1.25rem,env(safe-area-inset-bottom))] right-4 z-30 flex size-14 items-center justify-center rounded-full border border-line bg-card text-ink shadow-lg transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none sm:right-6"
    >
      <Icon aria-hidden="true" className="size-6" />
    </button>
  )
}
