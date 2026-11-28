"use client"

import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import clsx from "clsx"
import { ChevronLeft, ChevronRight, Minus, Plus, Scan, SlidersHorizontal, X } from "lucide-react"
import { CustomGroupsSection } from "@/components/whiteboard/custom-groups-section"
import { useLanguage } from "@/components/language-provider"
import { Switch } from "@/components/ui/switch"
import { MIN_SHARED_RANGE, type CustomGroup } from "@/lib/graph-clusters"
import {
  DEFAULT_SETTINGS,
  SETTINGS_STORAGE_KEY,
  allGroups,
  sanitizeSettings,
  subgroupsLocked,
  type GraphSettings,
  type NodeColorMode,
} from "@/lib/graph-settings-model"
import { GRAPH_FILTERS, KAIZEN_TAG_GROUPS, type GraphFilterId, type SphereLegendEntry } from "@/lib/tag-graph"

export type { GraphSettings, NodeColorMode }

/**
 * The graph's toggles, remembered for the user. The saved values are read after mount so the server and the
 * first client render agree; `loaded` says when they are in.
 */
export function useGraphSettings() {
  const [settings, setSettings] = useState<GraphSettings>(DEFAULT_SETTINGS)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(SETTINGS_STORAGE_KEY)
      if (saved) setSettings(sanitizeSettings(JSON.parse(saved)))
    } catch {
      // A blocked or broken store only means the defaults stay.
    }
    setLoaded(true)
  }, [])

  const update = useCallback((patch: Partial<GraphSettings>) => {
    setSettings((previous) => {
      const next = { ...previous, ...patch }
      try {
        window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next))
      } catch {
        // Not being able to save is not worth an error.
      }
      return next
    })
  }, [])

  /** Back to the defaults, keeping the panel folded or open as it is. */
  const reset = useCallback(() => {
    setSettings((previous) => {
      const next = { ...DEFAULT_SETTINGS, collapsed: previous.collapsed }
      try {
        window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next))
      } catch {
        // Not being able to save is not worth an error.
      }
      return next
    })
  }, [])

  return { settings, update, reset, loaded }
}

type LegendEntry = { id: string; name: string; color: string }

/** What the panel needs to show and drive clusters and custom groups. Absent when the graph itself is not drawn. */
export type ClusterPanel = {
  /** Card pairs that pass "Min shared tags", and every card pair that shares a tag. */
  connections: { shown: number; total: number }
  expandedCount: number
  clusterCount: number
  onExpandAll: () => void
  onCollapseAll: () => void
  customGroups: CustomGroup[]
  /** How many visible cards each custom group holds, by group id. */
  customCounts: ReadonlyMap<string, number>
  onNewGroup: () => void
  onEditGroup: (id: string) => void
  onDeleteGroup: (id: string) => void
}

type PanelProps = {
  settings: GraphSettings
  clusters?: ClusterPanel
  onChange: (patch: Partial<GraphSettings>) => void
  legend: LegendEntry[]
  /** Per default filter, how many cards pass it. */
  filterCounts: Record<GraphFilterId, number>
  sphereLegend: { entries: SphereLegendEntry[]; noKaizen: number }
  /** The sphere picked in the legend to stand out, or null. */
  sphereFocus: string | null
  onSphereFocus: (id: string | null) => void
  onFit: () => void
}

/**
 * One choice out of a few. Only the chosen option is in the tab order; the arrow keys move the choice, as they
 * do in a native radio group.
 */
function RadioGroup<T extends string>({
  label,
  value,
  options,
  onChange,
  variant,
}: {
  label: string
  value: T
  options: { id: T; label: string }[]
  onChange: (next: T) => void
  variant: "segment" | "list"
}) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step =
      event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0
    if (step === 0) return
    event.preventDefault()
    const next = (index + step + options.length) % options.length
    onChange(options[next]!.id)
    buttons.current[next]?.focus()
  }
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={clsx(variant === "segment" ? "grid grid-cols-2 gap-1 rounded-lg border border-line bg-board p-1" : "flex flex-col")}
    >
      {options.map((option, index) => {
        const on = option.id === value
        return (
          <button
            key={option.id}
            ref={(element) => {
              buttons.current[index] = element
            }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(option.id)}
            onKeyDown={(event) => onKeyDown(event, index)}
            className={clsx(
              "min-h-9 text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              variant === "segment"
                ? clsx("rounded-md px-2 leading-tight transition-colors", on ? "bg-ink font-medium text-board" : "text-ink-soft hover:text-ink")
                : clsx("flex items-center gap-2.5 rounded-md px-1.5 text-left text-sm transition-colors", on ? "font-medium text-ink" : "text-ink-soft hover:text-ink"),
            )}
          >
            {variant === "list" && (
              <span
                aria-hidden="true"
                className={clsx("flex size-4 shrink-0 items-center justify-center rounded-full border", on ? "border-ink" : "border-line")}
              >
                {on && <span className="size-2 rounded-full bg-ink" />}
              </span>
            )}
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

function SwitchRow({
  label,
  hint,
  checked,
  disabled,
  swatch,
  onChange,
}: {
  label: string
  hint?: string
  checked: boolean
  disabled?: boolean
  swatch?: string
  onChange: (next: boolean) => void
}) {
  const switchId = useId()
  const hintId = `${switchId}-hint`
  return (
    <div className="flex min-h-11 items-start justify-between gap-3 py-1.5">
      <div className={clsx("min-w-0", disabled && "opacity-50")}>
        <label
          htmlFor={switchId}
          className={clsx("flex items-center gap-2 text-sm font-medium text-ink", disabled ? "cursor-not-allowed" : "cursor-pointer")}
        >
          {swatch && <span aria-hidden="true" className="size-3 shrink-0 rounded-full border border-ink/30" style={{ backgroundColor: swatch }} />}
          {label}
        </label>
        {hint && (
          <p id={hintId} className="mt-0.5 text-xs leading-snug text-ink-soft">
            {hint}
          </p>
        )}
      </div>
      <Switch
        id={switchId}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
        aria-describedby={hint ? hintId : undefined}
        className="mt-0.5"
      />
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-line pt-3 first:border-t-0 first:pt-0">
      <h3 className="mb-1 text-xs font-medium uppercase tracking-wide text-ink-soft">{title}</h3>
      {children}
    </section>
  )
}

function StepperRow({
  label,
  hint,
  value,
  min,
  max,
  disabled,
  onChange,
}: {
  label: string
  hint?: string
  value: number
  min: number
  max: number
  disabled?: boolean
  onChange: (next: number) => void
}) {
  const { t } = useLanguage()
  const id = useId()
  const button =
    "flex size-9 items-center justify-center rounded-md border border-line bg-board text-ink transition-colors hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-line"
  return (
    <div className="flex min-h-11 items-start justify-between gap-3 py-1.5">
      <div className={clsx("min-w-0", disabled && "opacity-50")}>
        <p id={id} className="text-sm font-medium text-ink">
          {label}
        </p>
        {hint && <p className="mt-0.5 text-xs leading-snug text-ink-soft">{hint}</p>}
      </div>
      <div role="group" aria-labelledby={id} className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          aria-label={t("graph.minShared.less")}
          disabled={disabled || value <= min}
          onClick={() => onChange(value - 1)}
          className={button}
        >
          <Minus aria-hidden="true" className="size-4" />
        </button>
        <output aria-live="polite" className={clsx("w-6 text-center text-sm tabular-nums text-ink", disabled && "opacity-50")}>
          {value}
        </output>
        <button
          type="button"
          aria-label={t("graph.minShared.more")}
          disabled={disabled || value >= max}
          onClick={() => onChange(value + 1)}
          className={button}
        >
          <Plus aria-hidden="true" className="size-4" />
        </button>
      </div>
    </div>
  )
}

function PanelBody({ settings, clusters, onChange, legend, filterCounts, sphereLegend, sphereFocus, onSphereFocus, onFit }: PanelProps) {
  const { t } = useLanguage()
  const direct = settings.mode === "direct"
  const locked = subgroupsLocked(settings)
  const shownGroups = locked ? allGroups(false) : settings.groups
  const groupButton =
    "min-h-9 rounded-md border border-line bg-board px-2.5 text-xs text-ink transition-colors hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-line"
  const nodeColors: { id: NodeColorMode; label: string }[] = [
    { id: "default", label: t("graph.nodeColor.default") },
    { id: "column", label: t("graph.nodeColor.column") },
    { id: "sphere", label: t("graph.nodeColor.sphere") },
  ]
  const toggleFilter = (id: GraphFilterId) =>
    onChange({ filters: settings.filters.includes(id) ? settings.filters.filter((other) => other !== id) : [...settings.filters, id] })
  return (
    <div className="flex flex-col gap-3">
      <Section title={t("graph.layers")}>
        <SwitchRow
          label={t("graph.layer.kaizen")}
          hint={t("graph.layer.kaizenHint")}
          checked={settings.kaizen}
          onChange={(kaizen) => onChange({ kaizen })}
        />
        <SwitchRow
          label={t("graph.layer.service")}
          hint={t("graph.layer.serviceHint")}
          checked={settings.service}
          disabled={!settings.kaizen}
          onChange={(service) => onChange({ service })}
        />
        <SwitchRow
          label={t("graph.layer.auxiliary")}
          hint={t("graph.layer.auxiliaryHint")}
          checked={settings.auxiliary}
          onChange={(auxiliary) => onChange({ auxiliary })}
        />
      </Section>

      <Section title={t("graph.groups")}>
        <div className="mb-1 flex items-center gap-2">
          <button type="button" disabled={locked} onClick={() => onChange({ groups: allGroups(true) })} className={groupButton}>
            {t("graph.groups.allOn")}
          </button>
          <button type="button" disabled={locked} onClick={() => onChange({ groups: allGroups(false) })} className={groupButton}>
            {t("graph.groups.allOff")}
          </button>
        </div>
        {KAIZEN_TAG_GROUPS.map((group) => (
          <SwitchRow
            key={group.id}
            label={t(group.labelKey)}
            swatch={group.color}
            checked={shownGroups[group.id]}
            disabled={locked}
            onChange={(on) => onChange({ groups: { ...settings.groups, [group.id]: on } })}
          />
        ))}
      </Section>

      <Section title={t("graph.filters")}>
        <div role="group" aria-label={t("graph.filterLabel")} className="flex flex-wrap gap-1.5">
          <button
            type="button"
            aria-pressed={settings.filters.length === 0}
            onClick={() => onChange({ filters: [] })}
            className={clsx(
              "min-h-9 rounded-full border px-3 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              settings.filters.length === 0 ? "border-ink bg-ink font-medium text-board" : "border-line bg-card text-ink-soft hover:text-ink",
            )}
          >
            {t("graph.clearFilter")}
          </button>
          {GRAPH_FILTERS.map((filter) => {
            const on = settings.filters.includes(filter.id)
            return (
              <button
                key={filter.id}
                type="button"
                aria-pressed={on}
                onClick={() => toggleFilter(filter.id)}
                className={clsx(
                  "flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                  on ? "border-ink bg-ink font-medium text-board" : "border-line bg-card text-ink-soft hover:text-ink",
                )}
              >
                {t(filter.labelKey)}
                <span className="tabular-nums opacity-70">{filterCounts[filter.id]}</span>
              </button>
            )
          })}
        </div>
      </Section>

      <Section title={t("graph.links")}>
        <SwitchRow
          label={t("graph.mode.hub")}
          hint={settings.mode === "hub" ? t("graph.mode.hubHint") : t("graph.mode.directHint")}
          checked={settings.mode === "hub"}
          onChange={(hubs) => onChange({ mode: hubs ? "hub" : "direct" })}
        />
        <SwitchRow
          label={t("graph.sharedCount")}
          hint={settings.mode === "direct" ? undefined : t("graph.sharedCountHint")}
          checked={settings.showShared}
          disabled={settings.mode !== "direct"}
          onChange={(showShared) => onChange({ showShared })}
        />
        <StepperRow
          label={t("graph.minShared")}
          hint={
            !direct
              ? t("graph.minSharedHint")
              : clusters
                ? t("graph.minShared.showing", { shown: clusters.connections.shown, total: clusters.connections.total })
                : undefined
          }
          value={settings.minShared}
          min={MIN_SHARED_RANGE.min}
          max={MIN_SHARED_RANGE.max}
          disabled={!direct}
          onChange={(minShared) => onChange({ minShared })}
        />
        <div className="flex items-center gap-2 pb-1 pt-1">
          <button type="button" disabled={!direct || !clusters || clusters.clusterCount === 0} onClick={clusters?.onExpandAll} className={groupButton}>
            {t("graph.clusters.expandAll")}
          </button>
          <button type="button" disabled={!direct || !clusters || clusters.expandedCount === 0} onClick={clusters?.onCollapseAll} className={groupButton}>
            {t("graph.clusters.collapseAll")}
          </button>
        </div>
        {!direct && <p className="text-xs leading-snug text-ink-soft">{t("graph.clustersHint")}</p>}
      </Section>

      {clusters && (
        <Section title={t("graph.custom")}>
          <CustomGroupsSection
            groups={clusters.customGroups}
            counts={clusters.customCounts}
            onNew={clusters.onNewGroup}
            onEdit={clusters.onEditGroup}
            onDelete={clusters.onDeleteGroup}
          />
        </Section>
      )}

      <Section title={t("graph.appearance")}>
        <p className="mb-1 text-sm font-medium text-ink">{t("graph.nodeColor.label")}</p>
        <RadioGroup
          variant="list"
          label={t("graph.nodeColor.label")}
          value={settings.nodeColor}
          options={nodeColors}
          onChange={(nodeColor) => onChange({ nodeColor })}
        />
        {settings.nodeColor === "column" && legend.length > 0 && (
          <div className="mb-1 mt-2 pl-1">
            <p className="mb-1.5 text-xs text-ink-soft">{t("graph.legend")}</p>
            <ul className="flex flex-col gap-1.5">
              {legend.map((entry) => (
                <li key={entry.id} className="flex items-center gap-2 text-xs text-ink">
                  <span aria-hidden="true" className="size-3 shrink-0 rounded-full border border-ink/30" style={{ backgroundColor: entry.color }} />
                  <span className="truncate">{entry.name}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {settings.nodeColor === "sphere" && (sphereLegend.entries.length > 0 || sphereLegend.noKaizen > 0) && (
          <div className="mb-1 mt-2">
            <p className="text-xs text-ink-soft">{t("graph.sphere.legend")}</p>
            {sphereLegend.entries.length > 0 && <p className="mb-1 text-xs text-ink-soft/80">{t("graph.sphere.hint")}</p>}
            <ul className="flex flex-col">
              {sphereLegend.entries.map((entry) => {
                const on = sphereFocus === entry.id
                return (
                  <li key={entry.id}>
                    <button
                      type="button"
                      aria-pressed={on}
                      onClick={() => onSphereFocus(on ? null : entry.id)}
                      className={clsx(
                        "flex min-h-9 w-full items-center gap-2 rounded-md px-1.5 text-left text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                        on ? "bg-board font-medium text-ink" : "text-ink hover:bg-board",
                      )}
                    >
                      <span aria-hidden="true" className="size-3 shrink-0 rounded-full border border-ink/30" style={{ backgroundColor: entry.color }} />
                      <span className="min-w-0 flex-1 truncate">{entry.labelKey ? t(entry.labelKey) : entry.name}</span>
                      <span className="tabular-nums text-ink-soft">{entry.count}</span>
                    </button>
                  </li>
                )
              })}
              {sphereLegend.noKaizen > 0 && (
                <li className="flex min-h-9 items-center gap-2 px-1.5 text-xs text-ink-soft">
                  <span aria-hidden="true" className="size-3 shrink-0 rounded-full border border-ink/30 bg-ink-soft opacity-60" />
                  <span className="min-w-0 flex-1 truncate">{t("graph.sphere.noKaizen")}</span>
                  <span className="tabular-nums">{sphereLegend.noKaizen}</span>
                </li>
              )}
            </ul>
          </div>
        )}
        <SwitchRow
          label={t("graph.sizeByLinks")}
          checked={settings.sizeByDegree}
          onChange={(sizeByDegree) => onChange({ sizeByDegree })}
        />
        <SwitchRow
          label={t("graph.hoverHighlight")}
          hint={t("graph.hoverHighlightHint")}
          checked={settings.hoverHighlight}
          onChange={(hoverHighlight) => onChange({ hoverHighlight })}
        />
      </Section>

      <button
        type="button"
        onClick={onFit}
        className="flex min-h-10 items-center justify-center gap-2 rounded-lg border border-line bg-board px-3 text-sm text-ink transition-colors hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <Scan aria-hidden="true" className="size-4" />
        {t("graph.fit")}
      </button>
    </div>
  )
}

const SWITCH_GAP_PX = 16

/**
 * Tells the round view switch where the panel starts, so the switch always sits 16px outside it. `--graph-toggle-right`
 * follows the panel's own edge frame by frame while it folds or opens, so the two move together.
 */
function useToggleClearance(
  aside: React.RefObject<HTMLElement | null>,
  sheet: React.RefObject<HTMLElement | null>,
  sheetOpen: boolean,
) {
  useEffect(() => {
    const root = document.documentElement.style
    const element = aside.current
    const sync = () => {
      const rect = element?.getBoundingClientRect()
      if (!rect || rect.width === 0) root.removeProperty("--graph-toggle-right")
      else root.setProperty("--graph-toggle-right", `${Math.max(0, document.documentElement.clientWidth - rect.left) + SWITCH_GAP_PX}px`)
    }
    sync()
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(sync)
    if (element) observer?.observe(element)
    window.addEventListener("resize", sync)
    return () => {
      observer?.disconnect()
      window.removeEventListener("resize", sync)
      root.removeProperty("--graph-toggle-right")
    }
  }, [aside])

  useEffect(() => {
    if (!sheetOpen) return
    const root = document.documentElement.style
    const element = sheet.current
    const sync = () => {
      const height = element?.getBoundingClientRect().height ?? 0
      if (height > 0) root.setProperty("--graph-toggle-bottom", `${height + SWITCH_GAP_PX}px`)
      else root.removeProperty("--graph-toggle-bottom")
    }
    sync()
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(sync)
    if (element) observer?.observe(element)
    return () => {
      observer?.disconnect()
      root.removeProperty("--graph-toggle-bottom")
    }
  }, [sheet, sheetOpen])
}

/**
 * The "Graph settings" panel on the right of the graph. On a wide screen it folds into a slim rail; on a phone it
 * is a sheet that a small round button opens. The round view switch moves clear of both (see useToggleClearance).
 */
export function GraphSettingsPanel(props: PanelProps) {
  const { t } = useLanguage()
  const { settings, onChange } = props
  const [sheetOpen, setSheetOpen] = useState(false)
  const openerRef = useRef<HTMLButtonElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const asideRef = useRef<HTMLElement>(null)
  const sheetRef = useRef<HTMLDivElement>(null)
  useToggleClearance(asideRef, sheetRef, sheetOpen)

  useEffect(() => {
    if (!sheetOpen) return
    closeRef.current?.focus()
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return
      setSheetOpen(false)
      openerRef.current?.focus()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [sheetOpen])

  return (
    <>
      <aside
        ref={asideRef}
        aria-label={t("graph.settings.title")}
        className={clsx(
          "hidden shrink-0 flex-col overflow-hidden border-l border-line bg-card transition-[width] duration-200 ease-out motion-reduce:transition-none sm:flex",
          settings.collapsed ? "w-10 items-center" : "w-[17.5rem]",
        )}
      >
        {settings.collapsed ? (
          <button
            type="button"
            aria-label={t("graph.settings.expand")}
            aria-expanded={false}
            title={t("graph.settings.expand")}
            onClick={() => onChange({ collapsed: false })}
            className="mt-2 flex size-9 items-center justify-center rounded-md text-ink-soft hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <ChevronLeft aria-hidden="true" className="size-5" />
          </button>
        ) : (
          <div className="flex h-full min-h-0 w-[17.5rem] shrink-0 flex-col">
            <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2">
              <h2 className="flex items-center gap-2 text-sm font-medium text-ink">
                <SlidersHorizontal aria-hidden="true" className="size-4 text-ink-soft" />
                {t("graph.settings.title")}
              </h2>
              <button
                type="button"
                aria-label={t("graph.settings.collapse")}
                aria-expanded
                title={t("graph.settings.collapse")}
                onClick={() => onChange({ collapsed: true })}
                className="flex size-9 items-center justify-center rounded-md text-ink-soft hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <ChevronRight aria-hidden="true" className="size-5" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6 pt-3">
              <PanelBody {...props} />
            </div>
          </div>
        )}
      </aside>

      {!sheetOpen && (
        <button
          ref={openerRef}
          type="button"
          aria-label={t("graph.settings.open")}
          aria-haspopup="dialog"
          title={t("graph.settings.open")}
          onClick={() => setSheetOpen(true)}
          className="fixed bottom-[calc(max(1.25rem,env(safe-area-inset-bottom))+4.25rem)] right-[1.375rem] z-30 flex size-11 items-center justify-center rounded-full border border-line bg-card text-ink shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:hidden"
        >
          <SlidersHorizontal aria-hidden="true" className="size-5" />
        </button>
      )}
      {sheetOpen && (
        <div
          ref={sheetRef}
          role="dialog"
          aria-label={t("graph.settings.title")}
          className="fixed inset-x-0 bottom-0 z-30 flex max-h-[70dvh] flex-col rounded-t-2xl border-t border-line bg-card shadow-lg sm:hidden"
        >
          <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2">
            <h2 className="flex items-center gap-2 text-sm font-medium text-ink">
              <SlidersHorizontal aria-hidden="true" className="size-4 text-ink-soft" />
              {t("graph.settings.title")}
            </h2>
            <button
              ref={closeRef}
              type="button"
              aria-label={t("graph.settings.close")}
              onClick={() => {
                setSheetOpen(false)
                openerRef.current?.focus()
              }}
              className="flex size-11 items-center justify-center rounded-md text-ink-soft hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <X aria-hidden="true" className="size-5" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-3">
            <PanelBody {...props} />
          </div>
        </div>
      )}
    </>
  )
}
