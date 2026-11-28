"use client"

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import clsx from "clsx"
import { ChevronLeft, ChevronRight, Scan, SlidersHorizontal, X } from "lucide-react"
import { useLanguage } from "@/components/language-provider"
import type { GraphMode } from "@/lib/tag-graph"

export type GraphSettings = {
  kaizen: boolean
  auxiliary: boolean
  mode: GraphMode
  showShared: boolean
  colorByColumn: boolean
  sizeByDegree: boolean
  collapsed: boolean
}

const DEFAULTS: GraphSettings = {
  kaizen: true,
  auxiliary: false,
  mode: "hub",
  showShared: true,
  colorByColumn: false,
  sizeByDegree: true,
  collapsed: false,
}

const STORAGE_KEY = "kaizen.graph.settings"

function sanitize(raw: unknown): GraphSettings {
  const value = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>
  const flag = (key: keyof GraphSettings) => (typeof value[key] === "boolean" ? (value[key] as boolean) : (DEFAULTS[key] as boolean))
  return {
    kaizen: flag("kaizen"),
    auxiliary: flag("auxiliary"),
    mode: value.mode === "direct" ? "direct" : "hub",
    showShared: flag("showShared"),
    colorByColumn: flag("colorByColumn"),
    sizeByDegree: flag("sizeByDegree"),
    collapsed: flag("collapsed"),
  }
}

/**
 * The graph's toggles, remembered for the user. The saved values are read after mount so the server and the
 * first client render agree; `loaded` says when they are in.
 */
export function useGraphSettings() {
  const [settings, setSettings] = useState<GraphSettings>(DEFAULTS)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY)
      if (saved) setSettings(sanitize(JSON.parse(saved)))
    } catch {
      // A blocked or broken store only means the defaults stay.
    }
    setLoaded(true)
  }, [])

  const update = useCallback((patch: Partial<GraphSettings>) => {
    setSettings((previous) => {
      const next = { ...previous, ...patch }
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      } catch {
        // Not being able to save is not worth an error.
      }
      return next
    })
  }, [])

  return { settings, update, loaded }
}

type LegendEntry = { id: string; name: string; color: string }

type PanelProps = {
  settings: GraphSettings
  onChange: (patch: Partial<GraphSettings>) => void
  legend: LegendEntry[]
  onFit: () => void
}

function SwitchRow({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string
  hint?: string
  checked: boolean
  disabled?: boolean
  onChange: (next: boolean) => void
}) {
  const id = `${label.replace(/\s+/g, "-").toLowerCase()}-label`
  return (
    <div className={clsx("flex min-h-11 items-start justify-between gap-3 py-1.5", disabled && "opacity-50")}>
      <div className="min-w-0">
        <p id={id} className="text-sm font-medium text-ink">
          {label}
        </p>
        {hint && <p className="mt-0.5 text-xs leading-snug text-ink-soft">{hint}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={id}
        aria-disabled={disabled || undefined}
        onClick={() => {
          if (!disabled) onChange(!checked)
        }}
        className="relative mt-0.5 flex h-9 w-12 shrink-0 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <span
          aria-hidden="true"
          className={clsx(
            "relative h-6 w-11 rounded-full border transition-colors",
            checked ? "border-ink bg-ink" : "border-line bg-card",
          )}
        >
          <span
            className={clsx(
              "absolute top-0.5 size-4.5 rounded-full transition-transform",
              checked ? "translate-x-5 bg-board" : "translate-x-0.5 bg-ink-soft",
            )}
          />
        </span>
      </button>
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

function PanelBody({ settings, onChange, legend, onFit }: PanelProps) {
  const { t } = useLanguage()
  const modes: { id: GraphMode; label: string; hint: string }[] = [
    { id: "hub", label: t("graph.mode.hub"), hint: t("graph.mode.hubHint") },
    { id: "direct", label: t("graph.mode.direct"), hint: t("graph.mode.directHint") },
  ]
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
          label={t("graph.layer.auxiliary")}
          hint={t("graph.layer.auxiliaryHint")}
          checked={settings.auxiliary}
          onChange={(auxiliary) => onChange({ auxiliary })}
        />
      </Section>

      <Section title={t("graph.links")}>
        <div role="radiogroup" aria-label={t("graph.mode.label")} className="grid grid-cols-2 gap-1 rounded-lg border border-line bg-board p-1">
          {modes.map((mode) => {
            const on = settings.mode === mode.id
            return (
              <button
                key={mode.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => onChange({ mode: mode.id })}
                className={clsx(
                  "min-h-9 rounded-md px-2 text-xs leading-tight transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                  on ? "bg-ink font-medium text-board" : "text-ink-soft hover:text-ink",
                )}
              >
                {mode.label}
              </button>
            )
          })}
        </div>
        <p className="mt-1.5 text-xs leading-snug text-ink-soft">{settings.mode === "hub" ? modes[0]!.hint : modes[1]!.hint}</p>
        <SwitchRow
          label={t("graph.sharedCount")}
          hint={settings.mode === "direct" ? undefined : t("graph.sharedCountHint")}
          checked={settings.showShared}
          disabled={settings.mode !== "direct"}
          onChange={(showShared) => onChange({ showShared })}
        />
      </Section>

      <Section title={t("graph.legend")}>
        <SwitchRow
          label={t("graph.colorByColumn")}
          checked={settings.colorByColumn}
          onChange={(colorByColumn) => onChange({ colorByColumn })}
        />
        {settings.colorByColumn && legend.length > 0 && (
          <ul className="mb-1 flex flex-col gap-1.5 pl-1">
            {legend.map((entry) => (
              <li key={entry.id} className="flex items-center gap-2 text-xs text-ink">
                <span aria-hidden="true" className="size-3 shrink-0 rounded-full border border-ink/30" style={{ backgroundColor: entry.color }} />
                <span className="truncate">{entry.name}</span>
              </li>
            ))}
          </ul>
        )}
        <SwitchRow
          label={t("graph.sizeByLinks")}
          checked={settings.sizeByDegree}
          onChange={(sizeByDegree) => onChange({ sizeByDegree })}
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

/**
 * The "Graph settings" panel on the right of the graph. On a wide screen it folds into a slim rail; on a phone it
 * is a sheet that a small round button opens. The bottom of both keeps clear of the round view switch.
 */
export function GraphSettingsPanel(props: PanelProps) {
  const { t } = useLanguage()
  const { settings, onChange } = props
  const [sheetOpen, setSheetOpen] = useState(false)
  const openerRef = useRef<HTMLButtonElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!sheetOpen) return
    closeRef.current?.focus()
    const onKey = (event: KeyboardEvent) => {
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
        aria-label={t("graph.settings.title")}
        className={clsx(
          "hidden shrink-0 flex-col border-l border-line bg-card sm:flex",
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
          <>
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
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-28 pt-3">
              <PanelBody {...props} />
            </div>
          </>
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
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(max(1.25rem,env(safe-area-inset-bottom))+5rem)] pt-3">
            <PanelBody {...props} />
          </div>
        </div>
      )}
    </>
  )
}
