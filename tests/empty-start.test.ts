import { describe, expect, it } from "vitest"
import { defaultCards, type KanbanCard } from "@/lib/kanban-data"
import { TODAY_COLUMN_ID, todayTasks } from "@/lib/today"
import { demoWorkspace, emptyWorkspace, withEmptyBoard, withSampleStory } from "@/lib/workspace"

describe("empty start", () => {
  it("has no sample cards, notes or mission, but keeps the columns", () => {
    const doc = emptyWorkspace()
    const sampleIds = new Set(defaultCards().map((card) => card.id))
    expect(doc.kanban.cards).toHaveLength(0)
    expect(doc.kanban.cards.some((card) => sampleIds.has(card.id))).toBe(false)
    expect(doc.notes).toHaveLength(0)
    expect(doc.missionText).toBe("")
    expect(doc.kanban.columnsByBoard.all.some((column) => column.id === TODAY_COLUMN_ID)).toBe(true)
  })

  it("matches a cleared demo workspace", () => {
    expect(emptyWorkspace()).toEqual(withEmptyBoard(demoWorkspace()))
  })

  it("still lets the sample story be added on request", () => {
    const withStory = withSampleStory(emptyWorkspace())
    expect(withStory.kanban.cards.length).toBeGreaterThan(0)
    expect(withStory.notes.length).toBeGreaterThan(0)
  })
})

describe("todayTasks", () => {
  const columns = demoWorkspace().kanban.columnsByBoard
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
    ...patch,
  })
  const today = "2026-11-27"
  const ids = (cards: KanbanCard[]) => todayTasks(cards, columns, today).map((task) => task.card.id)

  it("keeps an undated card from the today column", () => {
    expect(ids([card({ id: "a" })])).toEqual(["a"])
  })

  it("keeps a card from the today column dated today", () => {
    expect(ids([card({ id: "a", due: today }), card({ id: "b", since: today, due: "2026-12-01" })])).toEqual(["a", "b"])
  })

  it("drops a card from the today column that is dated to another day", () => {
    expect(ids([card({ id: "a", due: "2026-12-05" }), card({ id: "b", since: "2026-11-01", due: "2026-11-20" })])).toEqual([])
  })

  it("still shows a card from another column that is dated today", () => {
    expect(ids([card({ id: "a", columnId: "backlog", due: today })])).toEqual(["a"])
  })
})
