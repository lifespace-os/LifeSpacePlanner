"use client"

import { useMemo, useRef, useState } from "react"
import clsx from "clsx"
import { useLanguage } from "@/components/language-provider"
import { useMission } from "@/components/mission-provider"
import { CardEditor } from "@/components/kanban/card-editor"
import { useKanban } from "@/components/kanban/kanban-provider"
import { MoveTo } from "@/components/mobile/move-to"
import { draftOf, formatDue, sameDraft, type KanbanBoardId, type KanbanCard } from "@/lib/kanban-data"
import { moveStatus, planMove } from "@/lib/kanban-move"
import { boardLabel, columnLabel } from "@/lib/kanban-names"
import { todayIso } from "@/lib/repeat"
import { newId } from "@/lib/workspace"

const SWIPE_DISTANCE = 60

/** The Kanban for phones: one column at a time, big cards, and the card window as a bottom sheet. */
export function MobileKanban() {
  const { t, tn, locale } = useLanguage()
  const { missionText } = useMission()
  const { boardId, setBoardId, columnsByBoard, cards, setCards, openId, openCard, closeCard, drafts, editDraft, revertDraft, saveDraft } =
    useKanban()
  const columns = columnsByBoard[boardId]
  const [columnId, setColumnId] = useState(columns[0]?.id ?? "")
  const [status, setStatus] = useState("")
  const touchStart = useRef<{ x: number; y: number } | null>(null)

  const active = columns.find((column) => column.id === columnId) ?? columns[0]
  const activeIndex = active ? columns.indexOf(active) : 0

  const boardCards = useMemo(() => cards.filter((card) => card.boardId === boardId && !card.inResults), [cards, boardId])
  const counts = useMemo(() => {
    const result: Record<string, number> = {}
    for (const card of boardCards) result[card.columnId] = (result[card.columnId] ?? 0) + 1
    return result
  }, [boardCards])

  const openCardData = openId ? cards.find((card) => card.id === openId) : undefined
  const openColumns = openCardData ? columnsByBoard[openCardData.boardId] : []
  const openCounts = useMemo(() => {
    const result: Record<string, number> = {}
    if (!openCardData) return result
    for (const card of cards) {
      if (card.boardId === openCardData.boardId && !card.inResults) result[card.columnId] = (result[card.columnId] ?? 0) + 1
    }
    return result
  }, [cards, openCardData])

  if (!active) return null
  const shown = boardCards.filter((card) => card.columnId === active.id)

  function goTo(index: number) {
    const next = columns[Math.min(columns.length - 1, Math.max(0, index))]
    if (next) setColumnId(next.id)
  }

  function changeBoard(next: KanbanBoardId) {
    setBoardId(next)
    setColumnId(columnsByBoard[next][0]?.id ?? "")
    setStatus("")
  }

  function moveOpenCard(target: string) {
    if (!openCardData) return
    const plan = planMove(
      cards,
      columnsByBoard,
      { cardId: openCardData.id, boardId: openCardData.boardId, columnId: target, beforeId: null },
      todayIso(),
      () => newId("card"),
    )
    if (!plan) return
    setStatus(moveStatus(t, plan, openCardData.title))
    if (plan.kind === "full") return
    setCards(plan.cards)
    if (plan.toBoardId === boardId) setColumnId(target)
    closeCard()
  }

  return (
    <div className="flex h-full flex-col">
      <header className="shrink-0 border-b border-line bg-card px-4 pb-3 pt-3">
        {missionText && (
          <p className="mb-2 line-clamp-2 text-pretty font-serif text-sm leading-snug text-ink-soft">
            <span className="sr-only">{t("missionStrip.title")}: </span>
            {`\u201C${missionText}\u201D`}
          </p>
        )}
        <div className="flex items-center gap-3">
          <label htmlFor="mobile-board" className="sr-only">
            {t("mobile.board")}
          </label>
          <select
            id="mobile-board"
            value={boardId}
            onChange={(event) => changeBoard(event.target.value as KanbanBoardId)}
            className="min-h-11 shrink-0 rounded-lg border border-line bg-board px-3 text-base text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {(Object.keys(columnsByBoard) as KanbanBoardId[]).map((id) => (
              <option key={id} value={id}>
                {boardLabel(t, id)}
              </option>
            ))}
          </select>
        </div>

        <div role="tablist" aria-label={t("mobile.columns")} className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1">
          {columns.map((column) => {
            const selected = column.id === active.id
            return (
              <button
                key={column.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setColumnId(column.id)}
                className={clsx(
                  "flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                  selected ? "border-ink bg-ink text-board" : "border-line text-ink",
                )}
              >
                {columnLabel(t, column)}
                <span className={clsx("text-xs", selected ? "text-board/80" : "text-ink-soft")}>{counts[column.id] ?? 0}</span>
              </button>
            )
          })}
        </div>
      </header>

      <section
        aria-label={columnLabel(t, active)}
        className="min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain px-4 py-4"
        onTouchStart={(event) => {
          const point = event.touches[0]
          touchStart.current = point ? { x: point.clientX, y: point.clientY } : null
        }}
        onTouchEnd={(event) => {
          const start = touchStart.current
          const point = event.changedTouches[0]
          touchStart.current = null
          if (!start || !point) return
          const dx = point.clientX - start.x
          const dy = point.clientY - start.y
          if (Math.abs(dx) < SWIPE_DISTANCE || Math.abs(dx) < Math.abs(dy) * 1.5) return
          goTo(activeIndex + (dx < 0 ? 1 : -1))
        }}
      >
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 className="font-serif text-2xl font-medium text-ink">{columnLabel(t, active)}</h2>
          <p className="text-sm text-ink-soft">
            {tn("mobile.cards", shown.length)}
            {active.limit !== undefined && (
              <span aria-label={t("mobile.limitAria", { count: shown.length, limit: active.limit })}>
                {` · ${shown.length}/${active.limit}`}
              </span>
            )}
          </p>
        </div>

        <p role="status" className="mb-3 empty:hidden text-sm text-ink-soft">
          {status}
        </p>

        {shown.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line px-4 py-10 text-center text-base text-ink-soft">
            {t("mobile.empty")}
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {shown.map((card) => (
              <li key={card.id}>
                <MobileCard card={card} locale={locale} onOpen={() => openCard(card.id)} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {openCardData && (
        <CardEditor
          key={openCardData.id}
          sheet
          card={openCardData}
          draft={drafts[openCardData.id] ?? draftOf(openCardData)}
          dirty={openCardData.id in drafts && !sameDraft(drafts[openCardData.id]!, draftOf(openCardData))}
          onChange={(patch) => editDraft(openCardData.id, patch)}
          onClose={closeCard}
          onSave={() => {
            if (saveDraft(openCardData.id)) closeCard()
          }}
          onRevert={() => revertDraft(openCardData.id)}
          extra={<MoveTo card={openCardData} columns={openColumns} counts={openCounts} onMove={moveOpenCard} />}
        />
      )}
    </div>
  )
}

function MobileCard({ card, locale, onOpen }: { card: KanbanCard; locale: string; onOpen: () => void }) {
  const { t } = useLanguage()
  const tags = card.hashtags ?? []
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={onOpen}
      className="flex min-h-16 w-full flex-col gap-2 rounded-xl border border-line bg-card px-4 py-4 text-left shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:bg-line/40"
    >
      <span className="text-pretty text-base font-medium leading-snug text-ink">{card.title}</span>
      {(card.due || card.owner) && (
        <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm text-ink-soft">
          {card.due && <time dateTime={card.due}>{t("card.due", { date: formatDue(card.due, locale) })}</time>}
          {card.owner && <span className="truncate">{card.owner}</span>}
        </span>
      )}
      {tags.length > 0 && (
        <span className="flex flex-wrap gap-1.5">
          {tags.map((tag) => (
            <span key={tag} className="rounded-full bg-accent-soft px-2.5 py-1 text-xs font-medium text-accent">
              #{tag}
            </span>
          ))}
        </span>
      )}
    </button>
  )
}
