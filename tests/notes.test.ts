import { describe, expect, it } from "vitest"
import { CARD_MIN_HEIGHT, CARD_WIDTH, type Note } from "@/lib/board-data"
import { createNote, createNotes, sanitizeNoteText } from "@/lib/notes"

function note(partial: Partial<Note> & { id: string }): Note {
  return {
    text: "x",
    color: "butter",
    hashtags: [],
    x: 0,
    y: 0,
    rotation: 0,
    z: 1,
    mission: null,
    labels: {},
    task: null,
    ...partial,
  } as Note
}

describe("sanitizeNoteText", () => {
  it("trims and collapses whitespace", () => {
    expect(sanitizeNoteText("  a \n\n b\t c  ")).toBe("a b c")
  })

  it("cuts to 280 characters", () => {
    expect(sanitizeNoteText("a".repeat(500))).toHaveLength(280)
  })

  it("returns an empty string for blank input", () => {
    expect(sanitizeNoteText(" \n\t ")).toBe("")
  })
})

describe("createNote", () => {
  it("places the card on top, with today's defaults, without changing the input", () => {
    const existing = [note({ id: "a", z: 3 })]
    const snapshot = JSON.stringify(existing)
    const result = createNote(existing, { id: "new", text: " hello ", color: "butter", rotation: 2 }, { x: 500, y: 400 })
    expect(JSON.stringify(existing)).toBe(snapshot)
    expect(result.notes).toHaveLength(2)
    expect(result.note).toMatchObject({
      id: "new",
      text: "hello",
      z: 4,
      mission: null,
      labels: {},
      task: null,
      rotation: 2,
      x: Math.round(500 - CARD_WIDTH / 2),
      y: Math.round(400 - CARD_MIN_HEIGHT / 2),
    })
  })

  it("makes a fresh id when none is given", () => {
    const { note: made } = createNote([], { text: "a", color: "butter" }, { x: 0, y: 0 })
    expect(made.id).toMatch(/^card/)
  })
})

describe("createNotes", () => {
  const drafts = [1, 2, 3, 4, 5].map((n) => ({ id: `n${n}`, text: `card ${n}`, color: "butter" as const }))

  it("drops drafts with no words and does not mutate the input", () => {
    const existing = [note({ id: "a" })]
    const snapshot = JSON.stringify(existing)
    const result = createNotes(existing, [{ text: "  ", color: "butter" }, drafts[0]])
    expect(JSON.stringify(existing)).toBe(snapshot)
    expect(result.created.map((c) => c.id)).toEqual(["n1"])
    expect(result.notes).toHaveLength(2)
  })

  it("returns the same cards when every draft is empty", () => {
    const existing = [note({ id: "a" })]
    const result = createNotes(existing, [{ text: "", color: "butter" }])
    expect(result.created).toEqual([])
    expect(result.notes).toEqual(existing)
  })

  it("lays cards on a grid that never overlaps an existing card or another new one", () => {
    const existing = [note({ id: "a", x: 0, y: 0 }), note({ id: "b", x: 220, y: 0, z: 2 })]
    const { notes, created } = createNotes(existing, drafts, { columns: 3 })
    expect(created).toHaveLength(5)
    for (let i = 0; i < notes.length; i++) {
      for (let j = i + 1; j < notes.length; j++) {
        const p = notes[i]
        const q = notes[j]
        const apart =
          p.x + CARD_WIDTH <= q.x || q.x + CARD_WIDTH <= p.x || p.y + CARD_MIN_HEIGHT <= q.y || q.y + CARD_MIN_HEIGHT <= p.y
        expect(apart).toBe(true)
      }
    }
  })

  it("gives each new card a higher z than every earlier card", () => {
    const { created } = createNotes([note({ id: "a", z: 7 })], drafts.slice(0, 2))
    expect(created.map((c) => c.z)).toEqual([8, 9])
  })
})
