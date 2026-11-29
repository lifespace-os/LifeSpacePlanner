import type { Note } from "@/lib/board-data"
import { resultKey, type KanbanBoardId, type KanbanCard, type KanbanColumn } from "@/lib/kanban-data"

/** The column that holds the work planned for today. It exists on the All work, Week, and Day boards. */
export const TODAY_COLUMN_ID = "today"

/** Besides the Today column, a task belongs to today's list when it carries one of these hashtags, in any letter case. */
export const TODAY_TAGS = ["today"] as const

export function hasTodayTag(hashtags: readonly string[] | undefined) {
  return (hashtags ?? []).some((tag) => (TODAY_TAGS as readonly string[]).includes(tag.replace(/^#/, "").toLowerCase()))
}

type ColumnsByBoard = Record<KanbanBoardId, KanbanColumn[]>

/**
 * One task of the day, as the phone and the desktop list show it. Copies of it on other boards are the same task and
 * are toggled together. A task that exists only as a whiteboard card has no ids: it has no Done column to move to.
 */
export type TodayTask = {
  /** The id of the card shown. */
  id: string
  /** Every Kanban card that is this task, across boards. Empty for a whiteboard card. */
  ids: string[]
  title: string
  startTime: string
  endTime: string
  hashtags: string[]
  done: boolean
  source: "task" | "note"
}

export type TodayList = { open: TodayTask[]; done: TodayTask[] }

function isInDone(card: KanbanCard, columnsByBoard: ColumnsByBoard) {
  return columnsByBoard[card.boardId]?.find((column) => column.id === card.columnId)?.kind === "done"
}

/**
 * The tasks of one day: the open Kanban cards in the Today column, plus any open task tagged #today, and the Kanban
 * tasks marked done that day (a ticked task leaves the Today column, so it is kept by its finish day). Whiteboard
 * cards count when tagged #today. The same task in several places counts once, and a due date alone never puts a task
 * here. Open tasks come in time order, then by title; a card in Results never shows.
 */
export function todayList(cards: KanbanCard[], columnsByBoard: ColumnsByBoard, notes: Note[], today: string): TodayList {
  const groups = new Map<string, { cards: KanbanCard[]; notes: Note[] }>()
  const group = (key: string) => {
    const known = groups.get(key)
    if (known) return known
    const created = { cards: [] as KanbanCard[], notes: [] as Note[] }
    groups.set(key, created)
    return created
  }
  for (const card of cards) {
    if (!card.inResults) group(resultKey(card)).cards.push(card)
  }
  for (const note of notes) {
    const key = note.text.trim().toLowerCase()
    if (key) group(key).notes.push(note)
  }

  const open: TodayTask[] = []
  const done: TodayTask[] = []
  for (const { cards: copies, notes: onWhiteboard } of groups.values()) {
    const plannedCard = copies.find((copy) => copy.columnId === TODAY_COLUMN_ID || hasTodayTag(copy.hashtags))
    const taggedNote = onWhiteboard.find((note) => hasTodayTag(note.hashtags))
    const doneToday = copies.length > 0 && copies.every((copy) => isInDone(copy, columnsByBoard)) && copies.some((copy) => copy.doneAt === today)
    if (!plannedCard && !taggedNote && !doneToday) continue

    if (copies.length === 0) {
      const note = taggedNote!
      open.push({
        id: note.id,
        ids: [],
        title: note.text.trim(),
        startTime: "",
        endTime: "",
        hashtags: note.hashtags,
        done: false,
        source: "note",
      })
      continue
    }

    const finished = copies.every((copy) => isInDone(copy, columnsByBoard))
    if (finished && !copies.some((copy) => copy.doneAt === today)) continue
    const card = plannedCard ?? copies[0]!
    const task: TodayTask = {
      id: card.id,
      ids: copies.map((copy) => copy.id),
      title: card.title,
      startTime: card.startTime,
      endTime: card.endTime,
      hashtags: card.hashtags ?? taggedNote?.hashtags ?? [],
      done: finished,
      source: "task",
    }
    ;(finished ? done : open).push(task)
  }

  const time = (task: TodayTask) => task.startTime || "99:99"
  open.sort((a, b) => time(a).localeCompare(time(b)) || a.title.localeCompare(b.title))
  done.sort((a, b) => a.title.localeCompare(b.title))
  return { open, done }
}

/** The same tasks as the list, open ones first and finished ones after, for the phone. */
export function todayTasks(cards: KanbanCard[], columnsByBoard: ColumnsByBoard, notes: Note[], today: string): TodayTask[] {
  const { open, done } = todayList(cards, columnsByBoard, notes, today)
  return [...open, ...done]
}
