import { describe, expect, it } from "vitest"
import type { Note } from "@/lib/board-data"
import { defaultCards, type KanbanCard } from "@/lib/kanban-data"
import { TODAY_COLUMN_ID, TODAY_TAGS, hasTodayTag, todayTasks } from "@/lib/today"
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
  hashtags: ["today"],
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
const note = (patch: Partial<Note>): Note => ({ id: "n1", text: "Whiteboard task", hashtags: ["today"], ...patch }) as Note
const ids = (tasks: DailyTask[]) => tasks.map((task) => task.id)
const makeId = () => "new-card"

describe("the today tags", () => {
  it("are only #today, in any letter case, with or without the hash", () => {
    expect(TODAY_TAGS).toEqual(["today"])
    expect(hasTodayTag(["Today"])).toBe(true)
    expect(hasTodayTag(["#today"])).toBe(true)
    expect(hasTodayTag(["day"])).toBe(false)
    expect(hasTodayTag(["tomorrow", "days"])).toBe(false)
    expect(hasTodayTag(undefined)).toBe(false)
  })
})

describe("dailyTasks", () => {
  it("lists the open cards in the Today column, tagged or not", () => {
    const list = dailyTasks(
      [card({ id: "a", hashtags: [] }), card({ id: "b", hashtags: ["health"] }), card({ id: "c", hashtags: undefined })],
      columns,
      [],
      today,
    )
    expect(ids(list.open).sort()).toEqual(["a", "b", "c"])
    expect(list.done).toEqual([])
  })

  it("lists open tasks tagged #today in other columns, whatever the letter case", () => {
    const list = dailyTasks(
      [
        card({ id: "a", columnId: "backlog", hashtags: ["today"] }),
        card({ id: "b", columnId: "backlog", hashtags: ["TODAY"] }),
        card({ id: "c", columnId: "backlog", hashtags: ["Today", "health"] }),
      ],
      columns,
      [],
      today,
    )
    expect(ids(list.open).sort()).toEqual(["a", "b", "c"])
  })

  it("does not list a task outside the Today column that has no #today tag, even when #day or the due date says today", () => {
    const list = dailyTasks(
      [
        card({ id: "a", columnId: "backlog", due: today, hashtags: [] }),
        card({ id: "b", columnId: "backlog", due: today, hashtags: ["health"] }),
        card({ id: "c", columnId: "backlog", due: today, hashtags: undefined }),
        card({ id: "d", columnId: "backlog", hashtags: ["day"] }),
      ],
      columns,
      [],
      today,
    )
    expect(list).toEqual({ open: [], done: [] })
  })

  it("lists a task in the Today column whatever its date is", () => {
    const list = dailyTasks([card({ id: "a", due: "2026-12-30" }), card({ id: "b", due: "2026-11-01" })], columns, [], today)
    expect(ids(list.open).sort()).toEqual(["a", "b"])
  })

  it("lists tasks marked done today as done, and leaves out those done on other days", () => {
    const list = dailyTasks(
      [
        finished({ id: "a", doneAt: today }),
        finished({ id: "old", doneAt: "2026-11-26" }),
        finished({ id: "noDay" }),
        finished({ id: "untagged", doneAt: today, hashtags: ["health"] }),
      ],
      columns,
      [],
      today,
    )
    expect(ids(list.done)).toEqual(["a", "untagged"])
    expect(list.open).toEqual([])
  })

  it("includes tagged whiteboard cards, and never untagged ones", () => {
    const list = dailyTasks(
      [],
      columns,
      [note({ id: "n1", text: "Plan the trip", hashtags: ["Today"] }), note({ id: "n2", text: "Someday", hashtags: ["dream"] })],
      today,
    )
    expect(ids(list.open)).toEqual(["n1"])
    expect(list.open[0]).toMatchObject({ title: "Plan the trip", source: "note", ids: [], done: false })
  })

  it("counts a task kept on two boards once", () => {
    const list = dailyTasks(
      [card({ id: "a", title: "Call Mom" }), card({ id: "b", title: "Call Mom", boardId: "day" })],
      columns,
      [],
      today,
    )
    expect(list.open).toHaveLength(1)
    expect(list.open[0]!.ids).toEqual(["a", "b"])
  })

  it("counts a task kept on the Kanban and the whiteboard once, and the Kanban copy wins", () => {
    const list = dailyTasks([card({ id: "a", title: "Call Mom" })], columns, [note({ id: "n1", text: "call mom" })], today)
    expect(list.open).toHaveLength(1)
    expect(list.open[0]).toMatchObject({ id: "a", source: "task" })
  })

  it("lists a task once when only its whiteboard card carries the tag", () => {
    const list = dailyTasks([card({ id: "a", title: "Call Mom", columnId: "backlog", hashtags: [] })], columns, [note({ id: "n1", text: "Call Mom" })], today)
    expect(list.open).toHaveLength(1)
    expect(list.open[0]).toMatchObject({ id: "a", source: "task" })
  })

  it("leaves out cards that moved to Results", () => {
    const list = dailyTasks([finished({ id: "a", doneAt: today, inResults: true })], columns, [], today)
    expect(list).toEqual({ open: [], done: [] })
  })

  it("orders open tasks by start time, then title", () => {
    const list = dailyTasks(
      [
        card({ id: "late", title: "A", startTime: "15:00" }),
        card({ id: "none", title: "B" }),
        card({ id: "early", title: "C", startTime: "08:30" }),
      ],
      columns,
      [],
      today,
    )
    expect(ids(list.open)).toEqual(["early", "late", "none"])
  })
})

describe("toggleDaily", () => {
  it("moves a ticked task to Done today, and back when unticked", () => {
    const start = [card({ id: "a" })]
    const ticked = toggleDaily(start, columns, dailyTasks(start, columns, [], today).open[0]!, today, makeId)
    if (ticked.kind !== "changed") throw new Error("expected a change")
    expect(ticked.cards[0]).toMatchObject({ id: "a", columnId: doneColumn.id, doneAt: today })
    const afterTick = dailyTasks(ticked.cards, columns, [], today)
    expect(ids(afterTick.open)).toEqual([])
    expect(ids(afterTick.done)).toEqual(["a"])

    const unticked = toggleDaily(ticked.cards, columns, afterTick.done[0]!, today, makeId)
    if (unticked.kind !== "changed") throw new Error("expected a change")
    expect(unticked.cards[0]).toMatchObject({ id: "a", columnId: TODAY_COLUMN_ID, doneAt: undefined })
    const afterUntick = dailyTasks(unticked.cards, columns, [], today)
    expect(ids(afterUntick.open)).toEqual(["a"])
    expect(afterUntick.done).toEqual([])
  })

  it("keeps a ticked task in Done today even when the tag is on the other copy only", () => {
    const start = [card({ id: "a", title: "Call Mom" }), card({ id: "b", title: "Call Mom", boardId: "day", hashtags: [] })]
    const result = toggleDaily(start, columns, dailyTasks(start, columns, [], today).open[0]!, today, makeId)
    if (result.kind !== "changed") throw new Error("expected a change")
    expect(result.cards.every((item) => item.doneAt === today)).toBe(true)
    expect(dailyTasks(result.cards, columns, [], today).done).toHaveLength(1)
  })

  it("changes nothing but the column and finish day of the toggled card", () => {
    const other = card({ id: "other", columnId: "backlog", hashtags: ["health"], due: today })
    const target = card({ id: "a", hashtags: ["today", "health"] })
    const start = [other, target]
    const result = toggleDaily(start, columns, dailyTasks(start, columns, [], today).open[0]!, today, makeId)
    if (result.kind !== "changed") throw new Error("expected a change")
    expect(result.cards).toHaveLength(2)
    expect(result.cards.find((item) => item.id === "other")).toBe(other)
    expect(result.cards.find((item) => item.id === "a")).toEqual({ ...target, columnId: doneColumn.id, doneAt: today })
    expect(start[1]).toBe(target)
  })

  it("does not change anything for a whiteboard card, which has no Done column", () => {
    const start = [card({ id: "a", hashtags: [] })]
    const task = dailyTasks([], columns, [note({ id: "n1" })], today).open[0]!
    expect(toggleDaily(start, columns, task, today, makeId)).toEqual({ kind: "none" })
  })

  it("makes the next copy of a repeating task, as the Kanban does", () => {
    const start = [card({ id: "a", due: today, repeat: { mode: "forever", rhythm: "daily", times: 1, weekdays: [], monthDay: 0 } })]
    const result = toggleDaily(start, columns, dailyTasks(start, columns, [], today).open[0]!, today, makeId)
    if (result.kind !== "changed") throw new Error("expected a change")
    expect(result.cards).toHaveLength(2)
    expect(result.cards.find((item) => item.id === "new-card")?.due).toBe("2026-11-28")
  })

  it("refuses when the Done column is full and leaves the cards as they were", () => {
    const limited = {
      ...columns,
      all: columns.all.map((column) => (column.id === doneColumn.id ? { ...column, limit: 0 } : column)),
    }
    const start = [card({ id: "a" })]
    const result = toggleDaily(start, limited, dailyTasks(start, limited, [], today).open[0]!, today, makeId)
    expect(result.kind).toBe("full")
    expect(start[0]!.columnId).toBe(TODAY_COLUMN_ID)
  })
})

describe("the phone daily list", () => {
  it("returns the same tasks as the desktop list, open ones first", () => {
    const cards = [
      card({ id: "a", title: "Open one" }),
      finished({ id: "b", title: "Done one", doneAt: today }),
      card({ id: "c", title: "Due but untagged", columnId: "backlog", due: today, hashtags: [] }),
      card({ id: "d", title: "Open two", hashtags: [], startTime: "08:00" }),
      card({ id: "e", title: "Old day tag", columnId: "backlog", hashtags: ["day"] }),
    ]
    const notes = [note({ id: "n1", text: "Whiteboard task" })]
    const list = dailyTasks(cards, columns, notes, today)
    const phone = todayTasks(cards, columns, notes, today)
    expect(phone).toEqual([...list.open, ...list.done])
    expect(phone.map((task) => task.id)).toEqual(["d", "a", "n1", "b"])
    expect(phone.some((task) => task.title === "Due but untagged" || task.title === "Old day tag")).toBe(false)
  })
})
