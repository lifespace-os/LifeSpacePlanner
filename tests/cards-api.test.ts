import { mkdir, mkdtemp, readFile, rm, writeFile } from "fs/promises"
import { tmpdir } from "os"
import path from "path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import type { Note } from "@/lib/board-data"
import { filterCards, mapCards, parseTypeFilter, suggestHashtags } from "@/lib/cards-api"
import { checkCardsApiAccess } from "@/lib/cards-api-auth"
import { handleCardsRequest } from "@/lib/cards-api-handler"
import { defaultCards, type KanbanCard } from "@/lib/kanban-data"
import { createNote } from "@/lib/notes"
import { emptyWorkspace, type WorkspaceDoc } from "@/lib/workspace"

const KEY = "test-key-not-a-real-secret"
const USER = "108234567890123456789"
const ENV = { CARDS_API_KEY: KEY, CARDS_API_USER_ID: USER }

function headers(key?: string) {
  return new Headers(key === undefined ? {} : { "x-api-key": key })
}

function request(key?: string, query = "") {
  return new Request(`http://localhost/api/workspace/cards${query}`, { headers: headers(key) })
}

function kanbanCard(patch: Partial<KanbanCard>): KanbanCard {
  return { ...defaultCards()[0], ...patch }
}

function sampleDoc(): WorkspaceDoc {
  const base = emptyWorkspace()
  const first = createNote([], { id: "n1", text: "Write the #garden plan", color: "butter", hashtags: ["home"] }, { x: 400, y: 300 })
  const second = createNote(first.notes, { id: "n2", text: "Buy seeds for home", color: "sky" }, { x: 800, y: 300 })
  const titled: Note = { ...second.note, details: { title: "Seeds", since: "", due: "", owner: "" } }
  const { hashtags: _ignored, ...dayWithoutTags } = kanbanCard({ id: "d1", boardId: "day", columnId: "today", title: "Water the garden" })
  return {
    ...base,
    notes: [first.note, titled],
    kanban: {
      ...base.kanban,
      cards: [
        dayWithoutTags as KanbanCard,
        kanbanCard({ id: "b1", boardId: "week", columnId: "todo", title: "Call home", hashtags: ["family"] }),
        kanbanCard({ id: "b2", boardId: "all", columnId: "backlog", title: "Plan year", hashtags: [] }),
      ],
    },
    trash: [],
    archive: [],
  }
}

describe("cards api access", () => {
  it("is 401 when X-API-Key is missing", () => {
    const result = checkCardsApiAccess(headers(), ENV)
    expect(result).toEqual({ ok: false, status: 401, body: { error: "unauthorized" } })
  })

  it("is 401 when the key is wrong, whatever its length", () => {
    expect(checkCardsApiAccess(headers("nope"), ENV)).toMatchObject({ ok: false, status: 401 })
    expect(checkCardsApiAccess(headers(KEY.replace("t", "x")), ENV)).toMatchObject({ ok: false, status: 401 })
    expect(checkCardsApiAccess(headers(`${KEY}extra`), ENV)).toMatchObject({ ok: false, status: 401 })
  })

  it("is 401 when CARDS_API_KEY is unset or empty, even if a header is sent", () => {
    const body = { error: "unauthorized" }
    expect(checkCardsApiAccess(headers(KEY), { CARDS_API_USER_ID: USER })).toEqual({ ok: false, status: 401, body })
    expect(checkCardsApiAccess(headers(""), { CARDS_API_KEY: "", CARDS_API_USER_ID: USER })).toEqual({ ok: false, status: 401, body })
    expect(checkCardsApiAccess(headers(KEY), { CARDS_API_KEY: "   ", CARDS_API_USER_ID: USER })).toEqual({ ok: false, status: 401, body })
  })

  it("is 503 with a valid key but no usable user id", () => {
    const body = { error: "cards api is not configured" }
    expect(checkCardsApiAccess(headers(KEY), { CARDS_API_KEY: KEY })).toEqual({ ok: false, status: 503, body })
    expect(checkCardsApiAccess(headers(KEY), { CARDS_API_KEY: KEY, CARDS_API_USER_ID: "  " })).toEqual({ ok: false, status: 503, body })
    expect(checkCardsApiAccess(headers(KEY), { CARDS_API_KEY: KEY, CARDS_API_USER_ID: "../.." })).toEqual({ ok: false, status: 503, body })
  })

  it("returns the sanitized user id for a valid key", () => {
    expect(checkCardsApiAccess(headers(KEY), ENV)).toEqual({ ok: true, userId: USER })
  })
})

describe("cards mapping", () => {
  const cards = mapCards(sampleDoc())
  const byId = (id: string) => cards.find((card) => card.id === id)!

  it("maps a whiteboard note to a mission card with its position", () => {
    const note = byId("n1")
    expect(note.type).toBe("mission")
    expect(note.title).toBe("")
    expect(note.content).toBe("Write the #garden plan")
    expect(note.position).toEqual({ x: expect.any(Number), y: expect.any(Number) })
    expect(note.hashtags).toEqual(["home"])
    expect(note.boardId).toBeNull()
    expect(note.columnId).toBeNull()
  })

  it("takes the title from the note details", () => {
    expect(byId("n2").title).toBe("Seeds")
  })

  it("maps a day-board kanban card to a day-task with no position, and a missing hashtags list to []", () => {
    const day = byId("d1")
    expect(day).toMatchObject({ type: "day-task", position: null, content: "", hashtags: [], boardId: "day", columnId: "today" })
  })

  it("maps any other board to backlog, even in a done column", () => {
    expect(byId("b1")).toMatchObject({ type: "backlog", boardId: "week", columnId: "todo", title: "Call home" })
    expect(byId("b2").type).toBe("backlog")
    const base = emptyWorkspace()
    const dayInBacklog = mapCards({
      ...base,
      kanban: { ...base.kanban, cards: [kanbanCard({ id: "x", boardId: "day", columnId: "backlog" })] },
    })
    expect(dayInBacklog[0].type).toBe("day-task")
  })

  it("leaves out the trash and the archive", () => {
    const doc = sampleDoc()
    const withTrash = { ...doc, trash: [{ kind: "note", note: doc.notes[0] }] } as unknown as WorkspaceDoc
    expect(mapCards(withTrash)).toHaveLength(cards.length)
  })

  it("filters by type and rejects an unknown type", () => {
    expect(filterCards(cards, "mission").map((card) => card.id)).toEqual(["n1", "n2"])
    expect(filterCards(cards, "day-task").map((card) => card.id)).toEqual(["d1"])
    expect(filterCards(cards, "backlog")).toHaveLength(2)
    expect(filterCards(cards, null)).toHaveLength(cards.length)
    expect(parseTypeFilter(null)).toBeNull()
    expect(parseTypeFilter("mission")).toBe("mission")
    expect(parseTypeFilter("Mission")).toBe("invalid")
    expect(parseTypeFilter("")).toBe("invalid")
  })
})

describe("suggested hashtags", () => {
  const workspaceTags = ["family", "home", "Work"]

  it("offers workspace tags that appear as whole words, and explicit #words", () => {
    expect(suggestHashtags("Call home", "about the #garden", [], workspaceTags)).toEqual(["home", "garden"])
  })

  it("matches whole words only and ignores case", () => {
    expect(suggestHashtags("Homeless shelter", "", [], workspaceTags)).toEqual([])
    expect(suggestHashtags("WORK late", "", [], workspaceTags)).toEqual(["Work"])
  })

  it("never repeats the card's own tags, in any case", () => {
    expect(suggestHashtags("Call home", "#Home #garden", ["HOME"], workspaceTags)).toEqual(["garden"])
  })

  it("keeps the workspace spelling for an explicit tag, offers it once, and caps the list", () => {
    expect(suggestHashtags("#work #WORK", "", [], workspaceTags)).toEqual(["Work"])
    const many = Array.from({ length: 12 }, (_, index) => `#tag${index}`).join(" ")
    expect(suggestHashtags(many, "", [], [])).toHaveLength(8)
  })

  it("is present on every card and does not change the stored tags", () => {
    const doc = sampleDoc()
    const before = JSON.stringify(doc)
    const cards = mapCards(doc)
    expect(cards.every((card) => Array.isArray(card.suggested_hashtags))).toBe(true)
    expect(cards.find((card) => card.id === "n1")!.suggested_hashtags).toEqual(["garden"])
    expect(cards.find((card) => card.id === "n2")!.suggested_hashtags).toEqual(["home"])
    expect(JSON.stringify(doc)).toBe(before)
  })
})

describe("cards api handler", () => {
  let base: string
  let workspaceFile: string

  beforeEach(async () => {
    base = await mkdtemp(path.join(tmpdir(), "cards-api-"))
    workspaceFile = path.join(base, "users", USER, "workspace.json")
  })

  afterEach(async () => {
    await rm(base, { recursive: true, force: true })
  })

  async function store(doc: WorkspaceDoc) {
    await mkdir(path.dirname(workspaceFile), { recursive: true })
    await writeFile(workspaceFile, JSON.stringify(doc, null, 2))
  }

  it("answers 401 without a key and marks every answer no-store", async () => {
    const response = await handleCardsRequest(request(), ENV, base)
    expect(response.status).toBe(401)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(await response.json()).toEqual({ error: "unauthorized" })
  })

  it("answers 503 and reads nothing when the user id is not configured", async () => {
    await store(sampleDoc())
    const response = await handleCardsRequest(request(KEY), { CARDS_API_KEY: KEY }, base)
    expect(response.status).toBe(503)
    expect(response.headers.get("cache-control")).toBe("no-store")
  })

  it("answers 400 for a bad type", async () => {
    const response = await handleCardsRequest(request(KEY, "?type=nope"), ENV, base)
    expect(response.status).toBe(400)
    expect(response.headers.get("cache-control")).toBe("no-store")
  })

  it("returns the cards and leaves the file untouched", async () => {
    await store(sampleDoc())
    const before = await readFile(workspaceFile, "utf8")
    const response = await handleCardsRequest(request(KEY), ENV, base)
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("no-store")
    const { cards } = (await response.json()) as { cards: { id: string }[] }
    expect(cards.map((card) => card.id)).toEqual(["n1", "n2", "d1", "b1", "b2"])
    expect(await readFile(workspaceFile, "utf8")).toBe(before)

    const filtered = await handleCardsRequest(request(KEY, "?type=day-task"), ENV, base)
    expect(((await filtered.json()) as { cards: unknown[] }).cards).toHaveLength(1)
  })

  it("returns no cards for a missing file and creates nothing", async () => {
    const response = await handleCardsRequest(request(KEY), ENV, base)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ cards: [] })
    await expect(readFile(workspaceFile, "utf8")).rejects.toMatchObject({ code: "ENOENT" })
    await expect(readFile(path.join(base, "workspace.json"), "utf8")).rejects.toMatchObject({ code: "ENOENT" })
  })

  it("answers 422 for a file that is not a workspace", async () => {
    await mkdir(path.dirname(workspaceFile), { recursive: true })
    await writeFile(workspaceFile, "{ not json")
    const response = await handleCardsRequest(request(KEY), ENV, base)
    expect(response.status).toBe(422)
    expect(response.headers.get("cache-control")).toBe("no-store")
  })
})
