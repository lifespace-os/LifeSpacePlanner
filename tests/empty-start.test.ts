import { describe, expect, it } from "vitest"
import { defaultCards } from "@/lib/kanban-data"
import { TODAY_COLUMN_ID } from "@/lib/today"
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
