import { boardLabel, columnLabel } from "@/lib/kanban-names"
import type { Translate } from "@/lib/i18n"
import type { KanbanBoardId, KanbanCard, KanbanColumn } from "@/lib/kanban-data"
import { finishedCard, nextCopy } from "@/lib/repeat"

export type MoveRequest = {
  cardId: string
  boardId: KanbanBoardId
  columnId: string
  /** The card the moved one goes in front of. Null puts it last in the list. */
  beforeId: string | null
}

export type MovePlan =
  | { kind: "full"; column: KanbanColumn; limit: number }
  | {
      kind: "moved"
      cards: KanbanCard[]
      card: KanbanCard
      fromBoardId: KanbanBoardId
      toBoardId: KanbanBoardId
      column: KanbanColumn
      sourceColumn: KanbanColumn | undefined
      /** A repeating task reached Done, so the next copy was made. */
      copied: boolean
    }

/**
 * The one set of rules for moving a card: the column limit, the finish day, and the next copy of a repeating task.
 * Returns null when the card or the column does not exist. Never changes the lists it is given.
 */
export function planMove(
  cards: KanbanCard[],
  columnsByBoard: Record<KanbanBoardId, KanbanColumn[]>,
  request: MoveRequest,
  today: string,
  makeId: () => string,
): MovePlan | null {
  const { cardId, boardId, columnId, beforeId } = request
  const card = cards.find((item) => item.id === cardId)
  const column = columnsByBoard[boardId].find((item) => item.id === columnId)
  if (!card || !column) return null

  const sameSpot = card.boardId === boardId && card.columnId === columnId
  const held = cards.filter(
    (item) => item.boardId === boardId && item.columnId === columnId && item.id !== cardId && !item.inResults,
  ).length
  if (column.limit !== undefined && !sameSpot && held >= column.limit) {
    return { kind: "full", column, limit: column.limit }
  }

  const sourceColumn = columnsByBoard[card.boardId].find((item) => item.id === card.columnId)
  const alreadyDone = sourceColumn?.kind === "done"
  const next = column.kind === "done" && !alreadyDone ? nextCopy(card, today, makeId()) : null

  const rest = cards.filter((item) => item.id !== cardId)
  const index = beforeId ? rest.findIndex((item) => item.id === beforeId) : -1
  const at = index < 0 ? rest.length : index
  const doneAt = column.kind === "done" ? (card.doneAt ?? today) : undefined
  const moved = { ...(next ? finishedCard(card) : card), boardId, columnId, doneAt }

  return {
    kind: "moved",
    cards: [...rest.slice(0, at), moved, ...rest.slice(at), ...(next ? [next] : [])],
    card,
    fromBoardId: card.boardId,
    toBoardId: boardId,
    column,
    sourceColumn,
    copied: next !== null,
  }
}

/** The sentence that tells the person what a move did, or why it did not happen. */
export function moveStatus(t: Translate, plan: MovePlan, cardTitle: string) {
  if (plan.kind === "full") {
    return t("kanban.full", { column: columnLabel(t, plan.column), limit: plan.limit })
  }
  const columnName = columnLabel(t, plan.column)
  const copyNote = plan.copied
    ? t("kanban.copyNote", { column: plan.sourceColumn ? columnLabel(t, plan.sourceColumn) : "" })
    : ""
  const sentence =
    plan.toBoardId === plan.fromBoardId
      ? t("kanban.movedSimple", { title: cardTitle, column: columnName })
      : t("kanban.movedCross", { title: cardTitle, column: columnName, board: boardLabel(t, plan.toBoardId) })
  return sentence + copyNote
}
