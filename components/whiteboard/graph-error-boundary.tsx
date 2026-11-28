"use client"

import { Component, useEffect, type ErrorInfo, type ReactNode } from "react"
import { RotateCcw, TriangleAlert } from "lucide-react"
import { useLanguage } from "@/components/language-provider"
import { GraphSettingsPanel, useGraphSettings } from "@/components/whiteboard/graph-settings"
import { GRAPH_FILTERS, type GraphFilterId } from "@/lib/tag-graph"

type Props = { children: ReactNode }
type State = { error: Error | null; attempt: number }

const NO_COUNTS = Object.fromEntries(GRAPH_FILTERS.map((filter) => [filter.id, 0])) as Record<GraphFilterId, number>

/**
 * What stands in for the graph when it throws while drawing. The settings panel is still here, so the setting
 * that caused it can be switched off, and the rest of the app is untouched.
 */
function GraphFallback({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const { t } = useLanguage()
  const { settings, update, reset, loaded } = useGraphSettings()

  useEffect(() => {
    if (loaded) console.error("[graph] The graph could not be displayed with these settings.", error, settings)
    // Logged once, with the settings as they were read back after the crash.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded])

  return (
    <div className="relative flex h-full min-h-0 w-full overflow-hidden bg-board">
      <div className="flex min-h-0 min-w-0 flex-1 items-center justify-center px-6">
        <div role="alert" className="flex max-w-sm flex-col items-center gap-4 text-center">
          <TriangleAlert aria-hidden="true" className="size-8 text-ink-soft" />
          <p className="text-sm text-ink">{t("graph.crash")}</p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={onRetry}
              className="flex min-h-10 items-center gap-2 rounded-lg border border-line bg-card px-3 text-sm text-ink transition-colors hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <RotateCcw aria-hidden="true" className="size-4" />
              {t("graph.crash.reload")}
            </button>
            <button
              type="button"
              onClick={() => {
                reset()
                onRetry()
              }}
              className="min-h-10 rounded-lg border border-line bg-card px-3 text-sm text-ink transition-colors hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {t("graph.crash.reset")}
            </button>
          </div>
        </div>
      </div>
      <GraphSettingsPanel
        settings={settings}
        onChange={update}
        legend={[]}
        filterCounts={NO_COUNTS}
        sphereLegend={{ entries: [], noKaizen: 0 }}
        sphereFocus={null}
        onSphereFocus={() => {}}
        onFit={() => {}}
      />
    </div>
  )
}

/** Catches a render or lifecycle error in the graph and shows a fallback in its place; "Reload graph" mounts it again. */
export class GraphErrorBoundary extends Component<Props, State> {
  state: State = { error: null, attempt: 0 }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[graph] render error", error, info.componentStack)
  }

  private retry = () => this.setState((state) => ({ error: null, attempt: state.attempt + 1 }))

  render() {
    if (this.state.error) return <GraphFallback error={this.state.error} onRetry={this.retry} />
    return <div key={this.state.attempt} className="contents">{this.props.children}</div>
  }
}
