import { resultKey, type KanbanBoardId, type KanbanCard, type KanbanColumn } from "@/lib/kanban-data"

/** The column that holds the work planned for today. It exists on the All work, Week, and Day boards. */
export const TODAY_COLUMN_ID = "today"

export type TodayTask = {
  card: KanbanCard
  done: boolean
}

/**
 * The tasks for one day: every card in a "To do, today" column that has no date or is dated that day,
 * and every card that starts or ends that day.
 * A task kept on several boards counts once. Open tasks come first, in time order; finished ones follow.
 */
export function todayTasks(
  cards: KanbanCard[],
  columnsByBoard: Record<KanbanBoardId, KanbanColumn[]>,
  today: string,
): TodayTask[] {
  const byTask = new Map<string, TodayTask>()
  for (const card of cards) {
    if (card.inResults) continue
    const hasDate = Boolean(card.since || card.due)
    const dated = card.since === today || card.due === today
    // A card in the today column that is dated to another day is not today's work.
    const planned = card.columnId === TODAY_COLUMN_ID && (!hasDate || dated)
    if (!planned && !dated) continue

    const done = columnsByBoard[card.boardId]?.find((column) => column.id === card.columnId)?.kind === "done"
    const key = resultKey(card)
    const known = byTask.get(key)
    if (!known) {
      byTask.set(key, { card, done })
    } else if (planned && known.card.columnId !== TODAY_COLUMN_ID) {
      byTask.set(key, { card, done })
    }
  }

  const time = (task: TodayTask) => task.card.startTime || "99:99"
  return [...byTask.values()].sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1
    return time(a).localeCompare(time(b)) || a.card.title.localeCompare(b.card.title)
  })
}
