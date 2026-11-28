"use client"

import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react"
import clsx from "clsx"
import { Search, X } from "lucide-react"
import { useLanguage } from "@/components/language-provider"
import type { CustomGroup } from "@/lib/graph-clusters"
import { CUSTOM_GROUP_COLORS, CUSTOM_GROUP_NAME_MAX, CUSTOM_GROUP_TAG_MAX } from "@/lib/graph-settings-model"
import { tagKey } from "@/lib/tag-graph"
import { KAIZEN_TAG_GROUPS, SERVICE_TAGS, isAuxiliaryTag } from "@/lib/tag-model"

type Props = {
  open: boolean
  /** The group being edited, or null for a new one. */
  group: CustomGroup | null
  /** Color a new group starts with. */
  defaultColor: string
  /** Every tag on a visible card; the auxiliary section lists these. */
  tagsInUse: readonly string[]
  onSave: (group: Omit<CustomGroup, "id">) => void
  onClose: () => void
}

type Section = { id: string; title: string; swatch?: string; tags: string[] }

/** A small sheet to name a custom group, pick its color and choose its tags. Kaizen subgroups can be added whole. */
export function CustomGroupDialog({ open, group, defaultColor, tagsInUse, onSave, onClose }: Props) {
  const { t } = useLanguage()
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-xl border border-line bg-board p-0 text-ink shadow-lg backdrop:bg-ink/40"
    >
      {open && (
        <Form
          key={group?.id ?? "new"}
          titleId={titleId}
          group={group}
          defaultColor={defaultColor}
          tagsInUse={tagsInUse}
          onSave={onSave}
          onClose={onClose}
          t={t}
        />
      )}
    </dialog>
  )
}

function Form({
  titleId,
  group,
  defaultColor,
  tagsInUse,
  onSave,
  onClose,
  t,
}: Pick<Props, "group" | "defaultColor" | "tagsInUse" | "onSave" | "onClose"> & {
  titleId: string
  t: ReturnType<typeof useLanguage>["t"]
}) {
  const nameId = useId()
  const errorId = useId()
  const [name, setName] = useState(group?.name ?? "")
  const [color, setColor] = useState(group?.color ?? defaultColor)
  const [selected, setSelected] = useState<Set<string>>(() => new Set(group?.tags ?? []))
  const [query, setQuery] = useState("")
  const [error, setError] = useState(false)

  const sections = useMemo<Section[]>(() => {
    const list: Section[] = KAIZEN_TAG_GROUPS.map((entry) => ({
      id: entry.id,
      title: t(entry.labelKey),
      swatch: entry.color,
      tags: [...new Set(entry.tags.map(tagKey))],
    }))
    list.push({ id: "service", title: t("graph.layer.service"), tags: SERVICE_TAGS.map(tagKey) })
    const auxiliary = [...new Set(tagsInUse.map(tagKey).filter((tag) => tag && isAuxiliaryTag(tag)))].sort()
    list.push({ id: "auxiliary", title: t("graph.layer.auxiliary"), tags: auxiliary })
    return list
  }, [tagsInUse, t])

  const needle = query.trim().replace(/^#/, "").toLowerCase()
  const visible = sections
    .map((section) => ({ ...section, shown: needle ? section.tags.filter((tag) => tag.includes(needle)) : section.tags }))
    .filter((section) => section.shown.length > 0)

  const toggle = (tag: string) =>
    setSelected((previous) => {
      const next = new Set(previous)
      if (next.has(tag)) next.delete(tag)
      else if (next.size < CUSTOM_GROUP_TAG_MAX) next.add(tag)
      return next
    })

  const toggleAll = (tags: string[]) =>
    setSelected((previous) => {
      const next = new Set(previous)
      const all = tags.every((tag) => next.has(tag))
      for (const tag of tags) {
        if (all) next.delete(tag)
        else if (next.size < CUSTOM_GROUP_TAG_MAX) next.add(tag)
      }
      return next
    })

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) {
      setError(true)
      return
    }
    onSave({ name: trimmed.slice(0, CUSTOM_GROUP_NAME_MAX), color, tags: [...selected].sort() })
  }

  const chip = "min-h-8 rounded-md border px-2 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"

  return (
    <form onSubmit={submit} className="flex max-h-[min(40rem,calc(100dvh-2rem))] flex-col">
      <div className="flex items-start justify-between gap-3 px-5 pt-5">
        <h2 id={titleId} className="font-serif text-xl font-medium tracking-tight text-balance">
          {group ? t("graph.custom.dialog.edit") : t("graph.custom.dialog.new")}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("graph.custom.close")}
          className="flex size-9 shrink-0 items-center justify-center rounded-md text-ink-soft hover:bg-line/50 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={nameId} className="text-sm font-medium">
            {t("graph.custom.name")}
          </label>
          <input
            id={nameId}
            value={name}
            maxLength={CUSTOM_GROUP_NAME_MAX}
            autoFocus
            required
            aria-invalid={error}
            aria-describedby={error ? errorId : undefined}
            placeholder={t("graph.custom.namePlaceholder")}
            onChange={(event) => {
              setName(event.target.value)
              setError(false)
            }}
            className="min-h-10 rounded-md border border-line bg-card px-3 text-sm text-ink placeholder:text-ink-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent aria-[invalid=true]:border-release"
          />
          {error && (
            <p id={errorId} role="alert" className="text-xs text-release">
              {t("graph.custom.nameRequired")}
            </p>
          )}
        </div>

        <div role="radiogroup" aria-label={t("graph.custom.color")} className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">{t("graph.custom.color")}</span>
          <div className="flex flex-wrap gap-2">
            {[...new Set([...CUSTOM_GROUP_COLORS, color])].map((swatch) => (
              <button
                key={swatch}
                type="button"
                role="radio"
                aria-checked={swatch === color}
                aria-label={t("graph.custom.colorOption", { color: swatch })}
                onClick={() => setColor(swatch)}
                className={clsx(
                  "size-8 rounded-full border-2 transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                  swatch === color ? "scale-110 border-ink" : "border-transparent hover:scale-105",
                )}
                style={{ backgroundColor: swatch }}
              />
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium">{t("graph.custom.tags")}</span>
            <span aria-live="polite" className="text-xs text-ink-soft">
              {t("graph.custom.selected", { count: selected.size })}
            </span>
          </div>
          <div className="relative">
            <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-soft" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label={t("graph.custom.search")}
              placeholder={t("graph.custom.search")}
              className="min-h-10 w-full rounded-md border border-line bg-card pl-9 pr-3 text-sm text-ink placeholder:text-ink-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            />
          </div>
          {visible.length === 0 && <p className="text-xs text-ink-soft">{t("graph.custom.noTags")}</p>}
          {visible.map((section) => {
            const allOn = section.tags.every((tag) => selected.has(tag))
            return (
              <div key={section.id} className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-ink-soft">
                    {section.swatch && <span aria-hidden="true" className="size-2.5 rounded-full" style={{ backgroundColor: section.swatch }} />}
                    {section.title}
                  </h3>
                  <button
                    type="button"
                    onClick={() => toggleAll(section.tags)}
                    className="min-h-8 rounded-md px-2 text-xs text-ink underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    {allOn ? t("graph.custom.removeAll") : t("graph.custom.addAll")}
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {section.shown.map((tag) => {
                    const on = selected.has(tag)
                    return (
                      <button
                        key={tag}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggle(tag)}
                        className={clsx(chip, on ? "border-ink bg-ink text-board" : "border-line bg-card text-ink hover:border-ink")}
                      >
                        #{tag}
                      </button>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      <div className="flex justify-end gap-2 border-t border-line px-5 py-4">
        <button
          type="button"
          onClick={onClose}
          className="rounded-md border border-line bg-card px-4 py-2 text-sm text-ink transition-colors hover:bg-line/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {t("graph.custom.cancel")}
        </button>
        <button
          type="submit"
          className="rounded-md bg-ink px-4 py-2 text-sm text-board transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {t("graph.custom.save")}
        </button>
      </div>
    </form>
  )
}
