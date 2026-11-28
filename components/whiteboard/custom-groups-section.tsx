"use client"

import { useState } from "react"
import { Pencil, Plus, Trash2 } from "lucide-react"
import { ConfirmDialog } from "@/components/settings/confirm-dialog"
import { useLanguage } from "@/components/language-provider"
import type { CustomGroup } from "@/lib/graph-clusters"
import { CUSTOM_GROUP_LIMIT } from "@/lib/graph-settings-model"

const iconButton =
  "flex size-9 items-center justify-center rounded-md text-ink-soft transition-colors hover:bg-line/50 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"

/** The "Custom groups" section of the Graph settings panel: the user's own tag sets, never the Kaizen subgroups. */
export function CustomGroupsSection({
  groups,
  counts,
  onNew,
  onEdit,
  onDelete,
}: {
  groups: CustomGroup[]
  counts: ReadonlyMap<string, number>
  onNew: () => void
  onEdit: (id: string) => void
  onDelete: (id: string) => void
}) {
  const { t } = useLanguage()
  const [pending, setPending] = useState<CustomGroup | null>(null)

  return (
    <div className="flex flex-col gap-2">
      {groups.length === 0 ? (
        <p className="text-xs leading-snug text-ink-soft">{t("graph.custom.empty")}</p>
      ) : (
        <ul className="flex flex-col">
          {groups.map((group) => {
            const count = counts.get(group.id) ?? 0
            return (
              <li key={group.id} className="flex min-h-11 items-center gap-2 py-0.5">
                <span aria-hidden="true" className="size-3 shrink-0 rounded-full border border-ink/30" style={{ backgroundColor: group.color }} />
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{group.name}</span>
                <span className="shrink-0 text-xs tabular-nums text-ink-soft" aria-label={t("graph.custom.cards", { count })}>
                  {count}
                </span>
                <button type="button" onClick={() => onEdit(group.id)} aria-label={t("graph.custom.edit", { name: group.name })} className={iconButton}>
                  <Pencil aria-hidden="true" className="size-4" />
                </button>
                <button type="button" onClick={() => setPending(group)} aria-label={t("graph.custom.delete", { name: group.name })} className={iconButton}>
                  <Trash2 aria-hidden="true" className="size-4" />
                </button>
              </li>
            )
          })}
        </ul>
      )}
      <button
        type="button"
        onClick={onNew}
        disabled={groups.length >= CUSTOM_GROUP_LIMIT}
        className="flex min-h-9 items-center justify-center gap-1.5 rounded-md border border-line bg-board px-2.5 text-xs text-ink transition-colors hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-line"
      >
        <Plus aria-hidden="true" className="size-4" />
        {t("graph.custom.new")}
      </button>

      <ConfirmDialog
        open={pending !== null}
        title={pending ? t("graph.custom.delete", { name: pending.name }) : ""}
        confirmLabel={t("graph.custom.deleteYes")}
        onCancel={() => setPending(null)}
        onConfirm={() => {
          if (pending) onDelete(pending.id)
          setPending(null)
        }}
      >
        {pending ? t("graph.custom.deleteConfirm", { name: pending.name }) : null}
      </ConfirmDialog>
    </div>
  )
}
