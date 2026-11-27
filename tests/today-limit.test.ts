import { mkdir, mkdtemp, readFile, rm, writeFile } from "fs/promises"
import { tmpdir } from "os"
import path from "path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import type { Note } from "@/lib/board-data"
import { handleMoveCard, handleToKanban } from "@/lib/cards-api-write-handler"
import { planMove } from "@/lib/kanban-move"
import {
  defaultCards,
  normalizeColumnLimits,
  parseLimitInput,
  TODAY_LIMIT,
  type KanbanCard,
  type KanbanColumn,
} from "@/lib/kanban-data"
import { createNote } from "@/lib/notes"
import { emptyWorkspace, parseWorkspace, type WorkspaceDoc } from "@/lib/workspace"

const WRITE_KEY = "write-key-not-a-real-secret"
const USER = "108234567890123456789"
const ENV = { CARDS_API_WRITE_KEY: WRITE_KEY, CARDS_API_USER_ID: USER }

function request(method: string, body: unknown, revision: number) {
  return new Request("http://localhost/api/workspace/cards", {
    method,
    headers: { "content-type": "application/json", "x-api-key": WRITE_KEY, "if-match": String(revision) },
    body: JSON.stringify(body),
  })
}

function task(id: string, columnId = "today", boardId: KanbanCard["boardId"] = "day"): KanbanCard {
  return { ...defaultCards()[0], id, boardId, columnId, title: `Task ${id}` }
}

function tasks(count: number, columnId = "today") {
  return Array.from({ length: count }, (_, index) => task(`f${index}`, columnId))
}

function todayColumn(doc: WorkspaceDoc, boardId: KanbanCard["boardId"] = "day"): KanbanColumn {
  const column = doc.kanban.columnsByBoard[boardId].find((item) => item.id === "today")
  if (!column) throw new Error("no today column")
  return column
}

function withLimit(doc: WorkspaceDoc, limit: number): WorkspaceDoc {
  const day = doc.kanban.columnsByBoard.day.map((column) => (column.id === "today" ? { ...column, limit } : column))
  return { ...doc, kanban: { ...doc.kanban, columnsByBoard: { ...doc.kanban.columnsByBoard, day } } }
}

function docWith(limit: number, cards: KanbanCard[], notes: Note[] = []): WorkspaceDoc {
  const base = withLimit(emptyWorkspace(), limit)
  return { ...base, revision: 3, notes, kanban: { ...base.kanban, cards } }
}

describe("default limit", () => {
  it("is 4 on a new board", () => {
    expect(TODAY_LIMIT).toBe(4)
    expect(todayColumn(emptyWorkspace()).limit).toBe(4)
  })
})

describe("limit input", () => {
  it("accepts whole numbers from 1 to 99", () => {
    expect(parseLimitInput("1")).toBe(1)
    expect(parseLimitInput("10")).toBe(10)
    expect(parseLimitInput(" 99 ")).toBe(99)
  })

  it("rejects 0, negatives, decimals, empty input, and out-of-range or non-numeric text", () => {
    for (const text of ["0", "-1", "2.5", "2,5", "", "   ", "100", "abc", "1e1", "+3", "007x"]) {
      expect(parseLimitInput(text), text).toBeNull()
    }
  })
})

describe("loading a document", () => {
  const reload = (doc: WorkspaceDoc) => {
    const parsed = parseWorkspace(JSON.parse(JSON.stringify(doc)))
    if (!parsed.ok) throw new Error(parsed.reason)
    return parsed.doc
  }

  it("keeps a good limit", () => {
    expect(todayColumn(reload(withLimit(emptyWorkspace(), 10))).limit).toBe(10)
  })

  it("falls back to 4 when the limit is not an integer from 1 to 99, and does not crash", () => {
    for (const bad of [0, -1, 2.5, 100, "5", null, Number.NaN]) {
      const doc = withLimit(emptyWorkspace(), bad as unknown as number)
      expect(todayColumn(reload(doc)).limit, String(bad)).toBe(4)
    }
  })

  it("fixes a bad limit on every board and leaves columns without a limit alone", () => {
    const doc = emptyWorkspace()
    const week = doc.kanban.columnsByBoard.week.map((column) => (column.limit !== undefined ? { ...column, limit: 0 } : column))
    const reloaded = reload({ ...doc, kanban: { ...doc.kanban, columnsByBoard: { ...doc.kanban.columnsByBoard, week } } })
    expect(todayColumn(reloaded, "week").limit).toBe(4)
    const year = reloaded.kanban.columnsByBoard.year
    expect(year.every((column) => column.limit === undefined)).toBe(true)
    expect(reloaded.kanban.columnsByBoard.day.find((column) => column.id === "done")?.limit).toBeUndefined()
  })

  it("returns the same object when nothing needs fixing", () => {
    const { columnsByBoard } = emptyWorkspace().kanban
    expect(normalizeColumnLimits(columnsByBoard)).toBe(columnsByBoard)
  })
})

describe("moves against the saved limit", () => {
  const makeId = () => "copy"
  const move = (cards: KanbanCard[], columns: KanbanColumn[], cardId: string, columnId = "today", beforeId: string | null = null) =>
    planMove(cards, { ...emptyWorkspace().kanban.columnsByBoard, day: columns }, { cardId, boardId: "day", columnId, beforeId }, "2026-11-27", makeId)

  const columns = (limit: number) => withLimit(emptyWorkspace(), limit).kanban.columnsByBoard.day

  it("lets 10 tasks in with a limit of 10 and refuses the 11th", () => {
    const column = columns(10)
    let cards: KanbanCard[] = [task("extra", "backlog")]
    for (let index = 0; index < 10; index += 1) {
      cards = [...cards, task(`t${index}`, "backlog")]
      const plan = move(cards, column, `t${index}`)
      expect(plan?.kind).toBe("moved")
      if (plan?.kind === "moved") cards = plan.cards
    }
    expect(cards.filter((card) => card.columnId === "today")).toHaveLength(10)
    const eleventh = move(cards, column, "extra")
    expect(eleventh).toMatchObject({ kind: "full", limit: 10 })
  })

  it("the old limit of 4 no longer applies once the limit is 10", () => {
    const plan = move([...tasks(4), task("x", "backlog")], columns(10), "x")
    expect(plan?.kind).toBe("moved")
    expect(move([...tasks(4), task("x", "backlog")], columns(4), "x")?.kind).toBe("full")
  })

  it("lowering the limit below the count keeps every task, refuses new ones, and still lets the column reorder", () => {
    const cards = [...tasks(6), task("x", "backlog")]
    const lowered = columns(4)
    expect(cards.filter((card) => card.columnId === "today")).toHaveLength(6)
    expect(move(cards, lowered, "x")?.kind).toBe("full")
    const reorder = move(cards, lowered, "f0", "today", "f3")
    expect(reorder?.kind).toBe("moved")
    if (reorder?.kind === "moved") expect(reorder.cards).toHaveLength(7)
  })
})

describe("write API against the saved limit", () => {
  let base: string
  let workspaceFile: string

  beforeEach(async () => {
    base = await mkdtemp(path.join(tmpdir(), "today-limit-"))
    workspaceFile = path.join(base, "users", USER, "workspace.json")
  })

  afterEach(async () => {
    await rm(base, { recursive: true, force: true })
  })

  async function store(doc: WorkspaceDoc) {
    await mkdir(path.dirname(workspaceFile), { recursive: true })
    await writeFile(workspaceFile, JSON.stringify(doc, null, 2))
  }

  async function stored(): Promise<WorkspaceDoc> {
    const parsed = parseWorkspace(JSON.parse(await readFile(workspaceFile, "utf8")))
    if (!parsed.ok) throw new Error(parsed.reason)
    return parsed.doc
  }

  const note = () => createNote([], { id: "n1", text: "Plan the garden", color: "butter" }, { x: 400, y: 300 }).note

  it("move: a limit of 10 lets the 10th in and answers 422 for the 11th, and writes nothing", async () => {
    await store(docWith(10, [...tasks(9), task("k1", "backlog"), task("k2", "backlog")]))
    const tenth = await handleMoveCard(request("PATCH", { boardId: "day", columnId: "today" }, 3), "k1", ENV, base)
    expect(tenth.status).toBe(200)
    const before = await readFile(workspaceFile, "utf8")
    const eleventh = await handleMoveCard(request("PATCH", { boardId: "day", columnId: "today" }, 4), "k2", ENV, base)
    expect(eleventh.status).toBe(422)
    expect(await readFile(workspaceFile, "utf8")).toBe(before)
  })

  it("to-kanban: a limit of 10 lets the 10th in and answers 422 for the 11th", async () => {
    await store(docWith(10, tasks(9), [note()]))
    const tenth = await handleToKanban(request("POST", { boardId: "day", columnId: "today" }, 3), "n1", ENV, base)
    expect(tenth.status).toBe(201)
    expect((await stored()).kanban.cards.filter((card) => card.columnId === "today")).toHaveLength(10)

    const second = createNote([], { id: "n2", text: "Buy seeds", color: "sky" }, { x: 800, y: 300 }).note
    const doc = await stored()
    await store({ ...doc, notes: [second] })
    const eleventh = await handleToKanban(request("POST", { boardId: "day", columnId: "today" }, doc.revision), "n2", ENV, base)
    expect(eleventh.status).toBe(422)
    expect((await stored()).notes.map((item) => item.id)).toEqual(["n2"])
  })

  it("a lowered limit refuses new tasks but keeps the ones already there", async () => {
    await store(docWith(2, [...tasks(5), task("k1", "backlog")]))
    expect((await handleMoveCard(request("PATCH", { boardId: "day", columnId: "today" }, 3), "k1", ENV, base)).status).toBe(422)
    const doc = await stored()
    expect(doc.kanban.cards.filter((card) => card.columnId === "today")).toHaveLength(5)
    expect(doc.revision).toBe(3)
  })

  it("a stored bad limit falls back to 4 for the write API too", async () => {
    await store(docWith(0, [...tasks(4), task("k1", "backlog")]))
    expect((await handleMoveCard(request("PATCH", { boardId: "day", columnId: "today" }, 3), "k1", ENV, base)).status).toBe(422)
  })
})
