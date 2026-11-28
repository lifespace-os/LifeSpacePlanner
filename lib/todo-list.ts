import { matchColumn, resultKey, type KanbanBoardId, type KanbanCard, type KanbanColumn } from "@/lib/kanban-data"
import { planMove, type MovePlan } from "@/lib/kanban-move"
import { TODAY_COLUMN_ID } from "@/lib/today"

type ColumnsByBoard = Record<KanbanBoardId, KanbanColumn[]>

/** One task of the day. Copies of it on other boards are the same task and are toggled together. */
export type DailyTask = {
  /** The card the screen shows. */
  id: string
  /** Every card that is this task, across boards. */
  ids: string[]
  card: KanbanCard
  done: boolean
}

export type DailyList = { open: DailyTask[]; done: DailyTask[] }

function isInDone(card: KanbanCard, columnsByBoard: ColumnsByBoard) {
  return columnsByBoard[card.boardId]?.find((column) => column.id === card.columnId)?.kind === "done"
}

/**
 * The tasks of one day: those due that day, and those marked done that day.
 * Tasks due on any other day, and tasks with no date that were not finished that day, never appear.
 * A task kept on several boards counts once. Open tasks come in time order, then by title.
 */
export function dailyTasks(cards: KanbanCard[], columnsByBoard: ColumnsByBoard, today: string): DailyList {
  const groups = new Map<string, KanbanCard[]>()
  for (const card of cards) {
    if (card.inResults) continue
    const key = resultKey(card)
    groups.set(key, [...(groups.get(key) ?? []), card])
  }

  const open: DailyTask[] = []
  const done: DailyTask[] = []
  for (const copies of groups.values()) {
    const finished = copies.every((copy) => isInDone(copy, columnsByBoard))
    const dueToday = copies.some((copy) => copy.due === today)
    const doneToday = finished && copies.some((copy) => copy.doneAt === today)
    if (!dueToday && !doneToday) continue

    const card = copies.find((copy) => copy.due === today) ?? copies[0]!
    const task: DailyTask = { id: card.id, ids: copies.map((copy) => copy.id), card, done: finished }
    ;(finished ? done : open).push(task)
  }

  const time = (task: DailyTask) => task.card.startTime || "99:99"
  open.sort((a, b) => time(a).localeCompare(time(b)) || a.card.title.localeCompare(b.card.title))
  done.sort((a, b) => a.card.title.localeCompare(b.card.title))
  return { open, done }
}

export type ToggleResult =
  | { kind: "changed"; cards: KanbanCard[] }
  | { kind: "full"; plan: Extract<MovePlan, { kind: "full" }> }
  | { kind: "none" }

/** The column an unticked card returns to: today's column when it has room, otherwise the board's first open to-do column. */
function reopenColumn(columns: KanbanColumn[], cards: KanbanCard[], boardId: KanbanBoardId) {
  const today = columns.find((column) => column.id === TODAY_COLUMN_ID)
  const hasRoom =
    today &&
    (today.limit === undefined || cards.filter((card) => card.boardId === boardId && card.columnId === today.id).length < today.limit)
  return hasRoom ? today : matchColumn(columns, cards, boardId, "todo")
}

/**
 * Ticks an open task into Done, or unticks a finished one, on every board that holds a copy.
 * It uses the same move rules as the Kanban, so column limits, the finish day and repeating tasks behave the same.
 * Nothing but the column and finish day of the task's own cards changes. When any move is refused nothing is applied.
 */
export function toggleDaily(
  cards: KanbanCard[],
  columnsByBoard: ColumnsByBoard,
  task: DailyTask,
  today: string,
  makeId: () => string,
): ToggleResult {
  let next = cards
  let changed = false
  for (const id of task.ids) {
    const card = next.find((item) => item.id === id)
    if (!card) continue
    const columns = columnsByBoard[card.boardId] ?? []
    const inDone = isInDone(card, columnsByBoard)
    if (task.done !== inDone) continue
    const others = next.filter((item) => item.id !== id)
    const target = task.done
      ? reopenColumn(columns, others, card.boardId)
      : columns.find((column) => column.kind === "done")
    if (!target) continue
    const plan = planMove(next, columnsByBoard, { cardId: id, boardId: card.boardId, columnId: target.id, beforeId: null }, today, makeId)
    if (!plan) continue
    if (plan.kind === "full") return { kind: "full", plan }
    next = plan.cards
    changed = true
  }
  return changed ? { kind: "changed", cards: next } : { kind: "none" }
}
