"use client"

import { useState } from "react"
import clsx from "clsx"
import { Check, ChevronDown } from "lucide-react"
import { useLanguage } from "@/components/language-provider"
import type { KanbanCard, KanbanColumn } from "@/lib/kanban-data"
import { columnLabel } from "@/lib/kanban-names"

type MoveToProps = {
  card: KanbanCard
  columns: KanbanColumn[]
  /** Cards held by each column, not counting Results. */
  counts: Record<string, number>
  onMove: (columnId: string) => void
}

/** The "Move to..." action in the phone's card sheet. It replaces drag and drop on touch screens. */
export function MoveTo({ card, columns, counts, onMove }: MoveToProps) {
  const { t } = useLanguage()
  const [open, setOpen] = useState(false)
  const current = columns.find((column) => column.id === card.columnId)

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls="mobile-move-list"
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-12 w-full items-center justify-between gap-3 rounded-lg border border-line bg-board px-4 text-left text-base font-medium text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <span>{t("mobile.moveTo")}</span>
        <span className="flex min-w-0 items-center gap-2 text-sm font-normal text-ink-soft">
          <span className="truncate">{current ? columnLabel(t, current) : ""}</span>
          <ChevronDown aria-hidden="true" className={clsx("size-4 shrink-0 transition-transform", open && "rotate-180")} />
        </span>
      </button>

      {open && (
        <ul id="mobile-move-list" className="mt-2 flex flex-col gap-1.5">
          {columns.map((column) => {
            const here = column.id === card.columnId
            const count = counts[column.id] ?? 0
            const full = !here && column.limit !== undefined && count >= column.limit
            return (
              <li key={column.id}>
                <button
                  type="button"
                  disabled={here || full}
                  onClick={() => onMove(column.id)}
                  className="flex min-h-12 w-full items-center justify-between gap-3 rounded-lg border border-line px-4 text-left text-base text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent enabled:active:bg-line/50 disabled:text-ink-soft"
                >
                  <span className="truncate">{columnLabel(t, column)}</span>
                  {here && (
                    <span className="flex shrink-0 items-center gap-1.5 text-sm">
                      <Check aria-hidden="true" className="size-4" />
                      {t("mobile.moveCurrent")}
                    </span>
                  )}
                  {full && (
                    <span className="shrink-0 text-sm">
                      {t("mobile.moveFull", { count, limit: column.limit ?? 0 })}
                    </span>
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
