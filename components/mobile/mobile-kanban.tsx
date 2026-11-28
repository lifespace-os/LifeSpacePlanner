"use client"

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react"
import clsx from "clsx"
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react"
import { useLanguage } from "@/components/language-provider"
import { useMission } from "@/components/mission-provider"
import { CardEditor } from "@/components/kanban/card-editor"
import { useKanban } from "@/components/kanban/kanban-provider"
import { AddCardFab, useAddButtonHidden, type AddResult } from "@/components/kanban/add-card-fab"
import { GraphViewToggle, useBoardView } from "@/components/kanban/graph-view-toggle"
import { TagGraphView } from "@/components/kanban/tag-graph-view"
import { planQuickAdd } from "@/lib/quick-add"
import { MoveTo } from "@/components/mobile/move-to"
import { useCardDrag, type DropResult } from "@/components/mobile/use-card-drag"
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

  const [addHidden, setAddHidden] = useAddButtonHidden()
  const backlogColumn = columns.find((column) => column.id === "backlog")
  const fabShown = boardId === "day"
  const [view, setView] = useBoardView()
  const graphCards = useMemo(() => cards.filter((card) => !card.inResults), [cards])

  const addToBacklog = backlogColumn
    ? (title: string): AddResult => {
        const plan = planQuickAdd(cards, columnsByBoard, boardId, backlogColumn.id, title, todayIso(), newId("t"))
        if (plan.kind === "full") {
          const message = t("kanban.full", { column: columnLabel(t, backlogColumn), limit: plan.limit })
          setStatus(message)
          return { ok: false, message }
        }
        if (plan.kind === "none") return { ok: false, message: "" }
        setCards(plan.cards)
        const message = t("kanban.quickAdded", { title: plan.card.title, column: columnLabel(t, backlogColumn) })
        setStatus(message)
        return { ok: true, message }
      }
    : null

  const dropCard = (cardId: string, target: string): DropResult => {
    const card = cards.find((item) => item.id === cardId)
    if (!card) return "none"
    const plan = planMove(
      cards,
      columnsByBoard,
      { cardId, boardId: card.boardId, columnId: target, beforeId: null },
      todayIso(),
      () => newId("card"),
    )
    if (!plan) return "none"
    setStatus(moveStatus(t, plan, card.title))
    if (plan.kind === "full") return "blocked"
    setCards(plan.cards)
    setColumnId(target)
    return "moved"
  }

  const dragger = useCardDrag({
    onDrop: dropCard,
    onEdge: (direction) => goTo(activeIndex + direction),
    onReturn: (id) => setColumnId(id),
    onPicked: (cardId) => setStatus(t("mobile.dragPicked", { title: cards.find((item) => item.id === cardId)?.title ?? "" })),
    onStays: (cardId, id) => {
      const column = columns.find((item) => item.id === id)
      setStatus(
        t("mobile.dragStays", {
          title: cards.find((item) => item.id === cardId)?.title ?? "",
          column: column ? columnLabel(t, column) : "",
        }),
      )
    },
  })
  const { drag, overColumn, edge } = dragger
  const draggedCard = drag ? cards.find((card) => card.id === drag.cardId) : undefined

  useEffect(() => {
    if (!drag || !active) return
    document.querySelector(`[data-drop-chip="${CSS.escape(active.id)}"]`)?.scrollIntoView({ inline: "nearest", block: "nearest" })
  }, [drag, active])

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
    <div className="relative flex h-full flex-col">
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
          <div className="relative shrink-0">
            <ChevronDown
              aria-hidden="true"
              className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-soft"
            />
            <select
              id="mobile-board"
              value={boardId}
              onChange={(event) => changeBoard(event.target.value as KanbanBoardId)}
              className="min-h-12 min-w-40 cursor-pointer appearance-none rounded-lg border border-line bg-board py-2 pl-11 pr-5 text-base text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {(Object.keys(columnsByBoard) as KanbanBoardId[]).map((id) => (
                <option key={id} value={id}>
                  {boardLabel(t, id)}
                </option>
              ))}
            </select>
          </div>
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
                data-drop-column={column.id}
                data-drop-chip={column.id}
                onClick={() => setColumnId(column.id)}
                className={clsx(
                  "flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-[transform,background-color,border-color] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none",
                  selected ? "border-ink bg-ink text-board" : "border-line text-ink",
                  overColumn === column.id && "scale-105 border-accent bg-accent text-board",
                )}
              >
                {columnLabel(t, column)}
                <span className={clsx("text-xs", selected ? "text-board/80" : "text-ink-soft")}>{counts[column.id] ?? 0}</span>
              </button>
            )
          })}
        </div>
      </header>

      {view === "graph" ? (
        <TagGraphView cards={graphCards} onOpen={openCard} />
      ) : (
      <section
        aria-label={columnLabel(t, active)}
        data-drop-column={active.id}
        className={clsx(
          "min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain px-4 pt-4 pb-24 transition-colors duration-150 motion-reduce:transition-none",
          overColumn === active.id && "bg-accent-soft/60 ring-2 ring-inset ring-accent",
        )}
        onTouchStart={(event) => {
          const point = event.touches[0]
          touchStart.current = point ? { x: point.clientX, y: point.clientY } : null
        }}
        onTouchEnd={(event) => {
          const start = touchStart.current
          const point = event.changedTouches[0]
          touchStart.current = null
          if (!start || !point || dragger.busy.current) return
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
              <li key={card.id} className="relative">
                <MobileCard
                  card={card}
                  locale={locale}
                  lifted={drag?.cardId === card.id}
                  onOpen={() => {
                    if (!dragger.justDragged()) openCard(card.id)
                  }}
                  {...dragger.bindCard(card.id, card.columnId)}
                />
                {drag?.cardId === card.id && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-xl border-2 border-dashed border-accent/50 bg-accent-soft/40"
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      )}

      <GraphViewToggle view={view} onChange={setView} />
      {fabShown && <AddCardFab hidden={addHidden} onHiddenChange={setAddHidden} onAddToBacklog={addToBacklog} />}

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

      {drag && (
        <>
          {activeIndex > 0 && <EdgeHint side="left" lit={edge === -1} />}
          {activeIndex < columns.length - 1 && <EdgeHint side="right" lit={edge === 1} />}
        </>
      )}

      {drag && draggedCard && (
        <div
          ref={dragger.setGhost}
          aria-hidden="true"
          className="pointer-events-none fixed left-0 top-0 z-50 touch-none select-none will-change-transform"
          style={{ width: drag.width, height: drag.height }}
        >
          <CardFace card={draggedCard} locale={locale} className="h-full shadow-xl ring-1 ring-accent/40" />
        </div>
      )}
    </div>
  )
}

function EdgeHint({ side, lit }: { side: "left" | "right"; lit: boolean }) {
  const Icon = side === "left" ? ChevronLeft : ChevronRight
  return (
    <div
      aria-hidden="true"
      className={clsx(
        "pointer-events-none fixed inset-y-0 z-40 flex w-9 items-center justify-center transition-colors duration-150 motion-reduce:transition-none",
        side === "left" ? "left-0" : "right-0",
        lit ? "bg-accent/25 text-accent" : "bg-accent/5 text-ink-soft",
      )}
    >
      <Icon className="size-5" />
    </div>
  )
}

function MobileCard({
  card,
  locale,
  lifted,
  onOpen,
  onPointerDown,
}: {
  card: KanbanCard
  locale: string
  lifted: boolean
  onOpen: () => void
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void
}) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      data-card-id={card.id}
      onClick={onOpen}
      onPointerDown={onPointerDown}
      onContextMenu={(event) => event.preventDefault()}
      className={clsx(
        "flex min-h-16 w-full touch-pan-y select-none flex-col gap-2 rounded-xl border border-line bg-card px-4 py-4 text-left shadow-sm [-webkit-touch-callout:none] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:bg-line/40",
        lifted && "touch-none opacity-0",
      )}
    >
      <CardFaceContent card={card} locale={locale} />
    </button>
  )
}

/** The card as it looks while it is carried: the same content in a box that is not a button. */
function CardFace({ card, locale, className }: { card: KanbanCard; locale: string; className?: string }) {
  return (
    <div
      className={clsx(
        "flex min-h-16 w-full flex-col gap-2 overflow-hidden rounded-xl border border-line bg-card px-4 py-4 text-left",
        className,
      )}
    >
      <CardFaceContent card={card} locale={locale} />
    </div>
  )
}

function CardFaceContent({ card, locale }: { card: KanbanCard; locale: string }) {
  const { t } = useLanguage()
  const tags = card.hashtags ?? []
  return (
    <>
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
    </>
  )
}
