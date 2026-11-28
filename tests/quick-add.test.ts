import { describe, expect, it } from "vitest"
import { defaultColumns, TODAY_LIMIT, type KanbanCard } from "@/lib/kanban-data"
import { planQuickAdd } from "@/lib/quick-add"

const columns = defaultColumns()
const TODAY = "2026-11-28"

function task(id: string, columnId: string): KanbanCard {
  const plan = planQuickAdd([], columns, "day", columnId, id, TODAY, id)
  if (plan.kind !== "added") throw new Error("fixture")
  return plan.card
}

describe("planQuickAdd", () => {
  it("makes a day task in the Backlog column with the same fields a hand-made task has", () => {
    const plan = planQuickAdd([], columns, "day", "backlog", "  Call the bank  ", TODAY, "t-1")
    expect(plan.kind).toBe("added")
    if (plan.kind !== "added") return
    expect(plan.card).toMatchObject({
      id: "t-1",
      boardId: "day",
      columnId: "backlog",
      title: "Call the bank",
      goalIds: [],
      inResults: false,
      missionLink: false,
      secondLine: false,
    })
    expect(plan.cards).toHaveLength(1)
  })

  it("appends and leaves the existing cards untouched", () => {
    const first = task("a", "backlog")
    const plan = planQuickAdd([first], columns, "day", "backlog", "Second", TODAY, "b")
    if (plan.kind !== "added") throw new Error("expected added")
    expect(plan.cards.map((card) => card.id)).toEqual(["a", "b"])
    expect(plan.cards[0]).toBe(first)
  })

  it("ignores an empty title and an unknown column", () => {
    expect(planQuickAdd([], columns, "day", "backlog", "   ", TODAY, "x").kind).toBe("none")
    expect(planQuickAdd([], columns, "day", "nope", "Title", TODAY, "x").kind).toBe("none")
  })

  it("refuses a column that is at its saved limit", () => {
    const today = Array.from({ length: TODAY_LIMIT }, (_, index) => task(`t${index}`, "today"))
    const plan = planQuickAdd(today, columns, "day", "today", "One more", TODAY, "x")
    expect(plan).toEqual({ kind: "full", limit: TODAY_LIMIT })
  })

  it("does not count cards of other columns or boards toward the limit", () => {
    const elsewhere = Array.from({ length: TODAY_LIMIT }, (_, index) => task(`b${index}`, "backlog"))
    expect(planQuickAdd(elsewhere, columns, "day", "today", "Fits", TODAY, "x").kind).toBe("added")
  })
})
