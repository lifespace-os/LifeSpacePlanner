import { describe, expect, it } from "vitest"
import { defaultCards, type KanbanCard } from "@/lib/kanban-data"
import { TODAY_COLUMN_ID } from "@/lib/today"
import { dailyTasks, toggleDaily, type DailyTask } from "@/lib/todo-list"
import { demoWorkspace } from "@/lib/workspace"

const columns = demoWorkspace().kanban.columnsByBoard
const doneColumn = columns.all.find((column) => column.kind === "done")!
const today = "2026-11-27"
const base = defaultCards()[0]

const card = (patch: Partial<KanbanCard>): KanbanCard => ({
  ...base,
  id: patch.id ?? "c1",
  title: patch.title ?? `Task ${patch.id ?? "c1"}`,
  boardId: "all",
  columnId: TODAY_COLUMN_ID,
  since: "",
  due: "",
  startTime: "",
  endTime: "",
  inResults: false,
  doneAt: undefined,
  repeat: undefined,
  occurrence: undefined,
  ...patch,
})

const finished = (patch: Partial<KanbanCard>) => card({ columnId: doneColumn.id, ...patch })
const ids = (tasks: DailyTask[]) => tasks.map((task) => task.id)
const makeId = () => "new-card"

describe("dailyTasks", () => {
  it("lists tasks due today as open and tasks done today as done", () => {
    const list = dailyTasks([card({ id: "a", due: today }), finished({ id: "b", due: "2026-11-20", doneAt: today })], columns, today)
    expect(ids(list.open)).toEqual(["a"])
    expect(ids(list.done)).toEqual(["b"])
  })

  it("keeps a task due today that is already in Done in the done section", () => {
    const list = dailyTasks([finished({ id: "a", due: today, doneAt: today })], columns, today)
    expect(ids(list.done)).toEqual(["a"])
    expect(list.open).toEqual([])
  })

  it("never shows tasks due on other days, undated tasks or tasks done on other days", () => {
    const list = dailyTasks(
      [
        card({ id: "yesterday", due: "2026-11-26" }),
        card({ id: "tomorrow", due: "2026-11-28" }),
        card({ id: "undated" }),
        card({ id: "range", since: "2026-11-25", due: "2026-11-30" }),
        finished({ id: "old", due: "2026-11-20", doneAt: "2026-11-26" }),
        finished({ id: "noDay", due: "2026-11-20" }),
      ],
      columns,
      today,
    )
    expect(list).toEqual({ open: [], done: [] })
  })

  it("leaves out cards that moved to Results", () => {
    const list = dailyTasks([finished({ id: "a", due: today, doneAt: today, inResults: true })], columns, today)
    expect(list).toEqual({ open: [], done: [] })
  })

  it("counts a task kept on two boards once", () => {
    const list = dailyTasks(
      [card({ id: "a", title: "Call Mom", due: today }), card({ id: "b", title: "Call Mom", due: today, boardId: "day" })],
      columns,
      today,
    )
    expect(list.open).toHaveLength(1)
    expect(list.open[0]!.ids).toEqual(["a", "b"])
  })

  it("orders open tasks by start time, then title", () => {
    const list = dailyTasks(
      [
        card({ id: "late", title: "A", due: today, startTime: "15:00" }),
        card({ id: "none", title: "B", due: today }),
        card({ id: "early", title: "C", due: today, startTime: "08:30" }),
      ],
      columns,
      today,
    )
    expect(ids(list.open)).toEqual(["early", "late", "none"])
  })
})

describe("toggleDaily", () => {
  it("moves a ticked task to Done today, and back when unticked", () => {
    const start = [card({ id: "a", due: today })]
    const ticked = toggleDaily(start, columns, dailyTasks(start, columns, today).open[0]!, today, makeId)
    if (ticked.kind !== "changed") throw new Error("expected a change")
    expect(ticked.cards[0]).toMatchObject({ id: "a", columnId: doneColumn.id, doneAt: today })
    const afterTick = dailyTasks(ticked.cards, columns, today)
    expect(ids(afterTick.open)).toEqual([])
    expect(ids(afterTick.done)).toEqual(["a"])

    const unticked = toggleDaily(ticked.cards, columns, afterTick.done[0]!, today, makeId)
    if (unticked.kind !== "changed") throw new Error("expected a change")
    expect(unticked.cards[0]).toMatchObject({ id: "a", columnId: TODAY_COLUMN_ID, doneAt: undefined })
    const afterUntick = dailyTasks(unticked.cards, columns, today)
    expect(ids(afterUntick.open)).toEqual(["a"])
    expect(afterUntick.done).toEqual([])
  })

  it("changes nothing but the column and finish day of the toggled card", () => {
    const other = card({ id: "other", due: "2026-12-01" })
    const target = card({ id: "a", due: today, hashtags: ["health"] })
    const start = [other, target]
    const result = toggleDaily(start, columns, dailyTasks(start, columns, today).open[0]!, today, makeId)
    if (result.kind !== "changed") throw new Error("expected a change")
    expect(result.cards).toHaveLength(2)
    expect(result.cards.find((item) => item.id === "other")).toBe(other)
    expect(result.cards.find((item) => item.id === "a")).toEqual({ ...target, columnId: doneColumn.id, doneAt: today })
    expect(start[1]).toBe(target)
  })

  it("ticks every copy of a task kept on several boards", () => {
    const start = [card({ id: "a", title: "Call Mom", due: today }), card({ id: "b", title: "Call Mom", due: today, boardId: "day" })]
    const result = toggleDaily(start, columns, dailyTasks(start, columns, today).open[0]!, today, makeId)
    if (result.kind !== "changed") throw new Error("expected a change")
    expect(result.cards.every((item) => item.doneAt === today)).toBe(true)
    expect(dailyTasks(result.cards, columns, today).done).toHaveLength(1)
  })

  it("makes the next copy of a repeating task, as the Kanban does", () => {
    const start = [card({ id: "a", due: today, repeat: { mode: "forever", rhythm: "daily", times: 1, weekdays: [], monthDay: 0 } })]
    const result = toggleDaily(start, columns, dailyTasks(start, columns, today).open[0]!, today, makeId)
    if (result.kind !== "changed") throw new Error("expected a change")
    expect(result.cards).toHaveLength(2)
    expect(result.cards.find((item) => item.id === "new-card")?.due).toBe("2026-11-28")
    expect(ids(dailyTasks(result.cards, columns, today).open)).toEqual([])
  })

  it("refuses when the Done column is full and leaves the cards as they were", () => {
    const limited = {
      ...columns,
      all: columns.all.map((column) => (column.id === doneColumn.id ? { ...column, limit: 0 } : column)),
    }
    const start = [card({ id: "a", due: today })]
    const result = toggleDaily(start, limited, dailyTasks(start, limited, today).open[0]!, today, makeId)
    expect(result.kind).toBe("full")
    expect(start[0]!.columnId).toBe(TODAY_COLUMN_ID)
  })
})
