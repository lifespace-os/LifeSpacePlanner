import type { KanbanBoardId, KanbanCard, KanbanColumn } from "@/lib/kanban-data"

export const QUICK_TITLE_MAX = 280

export type QuickAddPlan =
  | { kind: "added"; cards: KanbanCard[]; card: KanbanCard }
  | { kind: "full"; limit: number }
  | { kind: "none" }

/**
 * Plans a hand-made task in one column: the same shape as POST /api/workspace/cards makes.
 * A column at its saved limit refuses it, like a drop does. Nothing is written here.
 */
export function planQuickAdd(
  cards: KanbanCard[],
  columnsByBoard: Record<KanbanBoardId, KanbanColumn[]>,
  boardId: KanbanBoardId,
  columnId: string,
  rawTitle: string,
  today: string,
  id: string,
): QuickAddPlan {
  const title = rawTitle.trim().slice(0, QUICK_TITLE_MAX)
  const column = columnsByBoard[boardId]?.find((item) => item.id === columnId)
  if (!title || !column) return { kind: "none" }
  const inColumn = cards.filter((card) => card.boardId === boardId && card.columnId === columnId && !card.inResults).length
  if (column.limit !== undefined && inColumn >= column.limit) return { kind: "full", limit: column.limit }
  const card: KanbanCard = {
    id,
    boardId,
    columnId,
    title,
    labelId: null,
    since: "",
    startTime: "",
    due: "",
    endTime: "",
    owner: "",
    missionLink: false,
    secondLine: false,
    goalIds: [],
    inResults: false,
    ...(column.kind === "done" ? { doneAt: today } : {}),
  }
  return { kind: "added", cards: [...cards, card], card }
}
