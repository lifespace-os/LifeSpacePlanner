import { mkdir, mkdtemp, readFile, rm, writeFile } from "fs/promises"
import { tmpdir } from "os"
import path from "path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import * as cardsRoute from "@/app/api/workspace/cards/route"
import * as cardRoute from "@/app/api/workspace/cards/[id]/route"
import type { Note } from "@/lib/board-data"
import { mapCards } from "@/lib/cards-api"
import { checkCardsApiAccess, checkCardsWriteAccess } from "@/lib/cards-api-auth"
import { handleCardsRequest } from "@/lib/cards-api-handler"
import {
  handleAddTag,
  handleCreateCard,
  handleMoveCard,
  handleRemoveTag,
  handleToKanban,
  handleUpdateCard,
  parseExpectedRevision,
} from "@/lib/cards-api-write-handler"
import { updateCard } from "@/lib/cards-api-write"
import { defaultCards, TODAY_LIMIT, type KanbanCard } from "@/lib/kanban-data"
import { createNote } from "@/lib/notes"
import { emptyWorkspace, parseWorkspace, type WorkspaceDoc } from "@/lib/workspace"

const READ_KEY = "read-key-not-a-real-secret"
const WRITE_KEY = "write-key-not-a-real-secret"
const USER = "108234567890123456789"
const ENV = { CARDS_API_KEY: READ_KEY, CARDS_API_WRITE_KEY: WRITE_KEY, CARDS_API_USER_ID: USER }
const URL_BASE = "http://localhost/api/workspace"

type Options = { key?: string | null; ifMatch?: string }

function call(method: string, body: unknown, options: Options = {}) {
  const headers = new Headers({ "content-type": "application/json" })
  const key = options.key === undefined ? WRITE_KEY : options.key
  if (key !== null) headers.set("x-api-key", key)
  if (options.ifMatch !== undefined) headers.set("if-match", options.ifMatch)
  return new Request(`${URL_BASE}/cards`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
}

function kanbanCard(patch: Partial<KanbanCard>): KanbanCard {
  return { ...defaultCards()[0], ...patch }
}

function fixture(): WorkspaceDoc {
  const base = emptyWorkspace()
  const first = createNote([], { id: "n1", text: "Plan the garden", color: "butter", hashtags: ["Garden"] }, { x: 400, y: 300 })
  const second = createNote(first.notes, { id: "n2", text: "Buy seeds", color: "sky" }, { x: 800, y: 300 })
  const child: Note = { ...createNote(second.notes, { id: "n3", text: "Pick roses", color: "rose" }, { x: 800, y: 600 }).note, parentIds: ["n2"] }
  return {
    ...base,
    revision: 3,
    notes: [first.note, second.note, child],
    kanban: {
      ...base.kanban,
      cards: [
        kanbanCard({ id: "k1", boardId: "day", columnId: "backlog", title: "Water the plants" }),
        kanbanCard({ id: "k2", boardId: "day", columnId: "backlog", title: "Call home", hashtags: ["family"] }),
        kanbanCard({ id: "k3", boardId: "week", columnId: "todo", title: "Fix the fence" }),
      ],
    },
  }
}

describe("write key", () => {
  it("accepts the write key only on write routes, and the read key only on the read route", () => {
    const withWrite = new Headers({ "x-api-key": WRITE_KEY })
    const withRead = new Headers({ "x-api-key": READ_KEY })
    expect(checkCardsWriteAccess(withWrite, ENV)).toEqual({ ok: true, userId: USER })
    expect(checkCardsWriteAccess(withRead, ENV)).toMatchObject({ ok: false, status: 401 })
    expect(checkCardsApiAccess(withWrite, ENV)).toMatchObject({ ok: false, status: 401 })
    expect(checkCardsApiAccess(withRead, ENV)).toEqual({ ok: true, userId: USER })
  })
})

describe("revision header and field", () => {
  const headers = (value?: string) => new Headers(value === undefined ? {} : { "if-match": value })

  it("reads plain and quoted If-Match, and expectedRevision", () => {
    expect(parseExpectedRevision(headers("5"), {})).toEqual({ ok: true, revision: 5 })
    expect(parseExpectedRevision(headers('"5"'), {})).toEqual({ ok: true, revision: 5 })
    expect(parseExpectedRevision(headers(), { expectedRevision: 0 })).toEqual({ ok: true, revision: 0 })
    expect(parseExpectedRevision(headers("2"), { expectedRevision: 2 })).toEqual({ ok: true, revision: 2 })
  })

  it("refuses a missing, malformed or disagreeing revision", () => {
    expect(parseExpectedRevision(headers(), {})).toMatchObject({ ok: false })
    expect(parseExpectedRevision(headers("abc"), {})).toMatchObject({ ok: false })
    expect(parseExpectedRevision(headers(), { expectedRevision: 1.5 })).toMatchObject({ ok: false })
    expect(parseExpectedRevision(headers(), { expectedRevision: "3" })).toMatchObject({ ok: false })
    expect(parseExpectedRevision(headers("2"), { expectedRevision: 3 })).toMatchObject({ ok: false })
  })
})

describe("cards write api", () => {
  let base: string
  let workspaceFile: string

  beforeEach(async () => {
    base = await mkdtemp(path.join(tmpdir(), "cards-write-api-"))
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

  const create = (body: unknown, options?: Options, env: Record<string, string | undefined> = ENV) =>
    handleCreateCard(call("POST", body, options), env, base)
  const update = (id: string, body: unknown, options?: Options) => handleUpdateCard(call("PATCH", body, options), id, ENV, base)
  const addTag = (id: string, body: unknown, options?: Options) => handleAddTag(call("POST", body, options), id, ENV, base)
  const removeTag = (id: string, body: unknown, options?: Options) => handleRemoveTag(call("DELETE", body, options), id, ENV, base)
  const toKanban = (id: string, body: unknown, options?: Options) => handleToKanban(call("POST", body, options), id, ENV, base)
  const move = (id: string, body: unknown, options?: Options) => handleMoveCard(call("PATCH", body, options), id, ENV, base)

  describe("access", () => {
    it("answers 401 without a key, with a wrong key, and with the read key", async () => {
      await store(fixture())
      const before = await readFile(workspaceFile, "utf8")
      for (const key of [null, "", "wrong", READ_KEY]) {
        const response = await create({ type: "mission", content: "x", expectedRevision: 3 }, { key })
        expect(response.status).toBe(401)
        expect(response.headers.get("cache-control")).toBe("no-store")
        expect(await response.json()).toEqual({ error: "unauthorized" })
      }
      expect(await readFile(workspaceFile, "utf8")).toBe(before)
    })

    it("answers 401 when the write key is not configured, whatever header is sent", async () => {
      const env = { CARDS_API_KEY: READ_KEY, CARDS_API_USER_ID: USER }
      for (const key of [WRITE_KEY, READ_KEY, ""]) {
        const response = await create({ type: "mission", content: "x", expectedRevision: 0 }, { key }, env)
        expect(response.status).toBe(401)
      }
      await expect(readFile(workspaceFile, "utf8")).rejects.toMatchObject({ code: "ENOENT" })
    })

    it("answers 503 and creates nothing when the user id is not usable", async () => {
      for (const id of [undefined, "", "   ", "../.."]) {
        const env = { CARDS_API_WRITE_KEY: WRITE_KEY, CARDS_API_USER_ID: id }
        const response = await create({ type: "mission", content: "x", expectedRevision: 0 }, undefined, env)
        expect(response.status).toBe(503)
        expect(response.headers.get("cache-control")).toBe("no-store")
        expect(await response.json()).toEqual({ error: "cards api is not configured" })
      }
      await expect(readFile(workspaceFile, "utf8")).rejects.toMatchObject({ code: "ENOENT" })
      await expect(readFile(path.join(base, "workspace.json"), "utf8")).rejects.toMatchObject({ code: "ENOENT" })
    })

    it("keeps GET on the read key: the write key is 401, the read key is 200", async () => {
      await store(fixture())
      const get = (key: string) =>
        handleCardsRequest(new Request(`${URL_BASE}/cards`, { headers: { "x-api-key": key } }), ENV, base)
      expect((await get(WRITE_KEY)).status).toBe(401)
      expect((await get(READ_KEY)).status).toBe(200)
    })
  })

  describe("create", () => {
    it("starts from an empty workspace when the file is missing, not from the sample story", async () => {
      const response = await create({ type: "mission", content: "A first thought", expectedRevision: 0 })
      expect(response.status).toBe(201)
      expect(response.headers.get("cache-control")).toBe("no-store")
      const body = (await response.json()) as { revision: number; card: { id: string; type: string; content: string } }
      expect(body.revision).toBe(1)
      expect(body.card).toMatchObject({ type: "mission", content: "A first thought" })

      const doc = await stored()
      expect(doc.revision).toBe(1)
      expect(doc.notes.map((note) => note.text)).toEqual(["A first thought"])
      expect(doc.kanban.cards).toEqual([])
      expect(mapCards(doc).find((card) => card.id === body.card.id)).toEqual(body.card)
      await expect(readFile(path.join(base, "workspace.json"), "utf8")).rejects.toMatchObject({ code: "ENOENT" })
    })

    it("creates a day-task in the day board, in the shape GET returns", async () => {
      const response = await create({ type: "day-task", title: "Water the plants", columnId: "today", hashtags: ["#home"] }, { ifMatch: "0" })
      expect(response.status).toBe(201)
      const { card } = (await response.json()) as { card: { id: string } }
      const doc = await stored()
      expect(card).toEqual(mapCards(doc).find((item) => item.id === (card as { id: string }).id))
      expect(card).toMatchObject({ type: "day-task", title: "Water the plants", boardId: "day", columnId: "today", position: null, hashtags: ["home"], content: "" })
      expect(doc.kanban.cards[0]).toMatchObject({ goalIds: [], inResults: false, missionLink: false, secondLine: false, since: "", due: "", owner: "" })
    })

    it("creates a backlog card on the all board by default", async () => {
      const response = await create({ type: "backlog", title: "Someday", columnId: "backlog", expectedRevision: 0 })
      expect(response.status).toBe(201)
      expect(((await response.json()) as { card: unknown }).card).toMatchObject({ type: "backlog", boardId: "all", columnId: "backlog" })
    })

    it("keeps a whiteboard position as given and a title in the details", async () => {
      const response = await create({ type: "mission", title: "Seeds", content: "Buy tomato seeds", color: "#a8d5c9", position: { x: 120.4, y: 80 }, expectedRevision: 0 })
      const { card } = (await response.json()) as { card: unknown }
      expect(card).toMatchObject({ title: "Seeds", content: "Buy tomato seeds", position: { x: 120, y: 80 } })
      expect((await stored()).notes[0]).toMatchObject({ color: "#a8d5c9", details: { title: "Seeds" } })
    })

    it("places a note with no position without overlap, and uses the title when there is no content", async () => {
      await store(fixture())
      const response = await create({ type: "mission", title: "Only a title", expectedRevision: 3 })
      expect(response.status).toBe(201)
      const doc = await stored()
      const note = doc.notes[doc.notes.length - 1]
      expect(note.text).toBe("Only a title")
      expect(doc.notes.filter((item) => item.x === note.x && item.y === note.y)).toHaveLength(1)
    })

    it("answers 400 for bad input and writes nothing", async () => {
      await store(fixture())
      const before = await readFile(workspaceFile, "utf8")
      const bad = [
        { type: "mission", content: "   ", expectedRevision: 3 },
        { type: "mission", content: "x", color: "purple", expectedRevision: 3 },
        { type: "nonsense", content: "x", expectedRevision: 3 },
        { type: "mission", content: "x", position: { x: "1", y: 2 }, expectedRevision: 3 },
        { type: "day-task", title: "x", boardId: "week", columnId: "today", expectedRevision: 3 },
        { type: "backlog", title: "x", boardId: "day", columnId: "today", expectedRevision: 3 },
        { type: "day-task", title: "x", columnId: "nope", expectedRevision: 3 },
        { type: "day-task", title: "", columnId: "today", expectedRevision: 3 },
        { type: "day-task", title: "x", expectedRevision: 3 },
        { type: "mission", content: "x", hashtags: ["a", "b", "c", "d", "e", "f", "g", "h", "i"], expectedRevision: 3 },
      ]
      for (const body of bad) expect((await create(body)).status, JSON.stringify(body)).toBe(400)
      expect(await readFile(workspaceFile, "utf8")).toBe(before)
    })

    it("answers 422 when the column is full", async () => {
      const doc = fixture()
      const full = Array.from({ length: TODAY_LIMIT }, (_, index) => kanbanCard({ id: `f${index}`, boardId: "day", columnId: "today", title: `Task ${index}` }))
      await store({ ...doc, kanban: { ...doc.kanban, cards: full } })
      const response = await create({ type: "day-task", title: "One too many", columnId: "today", expectedRevision: 3 })
      expect(response.status).toBe(422)
    })

    it("answers 400 for a body that is too large or not JSON", async () => {
      const big = await create({ type: "mission", content: "x", pad: "a".repeat(20 * 1024), expectedRevision: 0 })
      expect(big.status).toBe(400)
      const broken = await handleCreateCard(
        new Request(`${URL_BASE}/cards`, { method: "POST", headers: { "x-api-key": WRITE_KEY, "if-match": "0" }, body: "{ nope" }),
        ENV,
        base,
      )
      expect(broken.status).toBe(400)
      await expect(readFile(workspaceFile, "utf8")).rejects.toMatchObject({ code: "ENOENT" })
    })
  })

  describe("revision", () => {
    it("answers 400 without a revision", async () => {
      await store(fixture())
      const response = await create({ type: "mission", content: "x" })
      expect(response.status).toBe(400)
      expect(response.headers.get("cache-control")).toBe("no-store")
    })

    it("answers 409 with the current revision when the number is stale, for both ways of sending it", async () => {
      await store(fixture())
      const before = await readFile(workspaceFile, "utf8")
      for (const options of [{ ifMatch: "2" }, { ifMatch: '"9"' }]) {
        const response = await create({ type: "mission", content: "x" }, options)
        expect(response.status).toBe(409)
        expect(await response.json()).toEqual({ error: "The workspace changed somewhere else.", revision: 3 })
      }
      expect((await create({ type: "mission", content: "x", expectedRevision: 0 })).status).toBe(409)
      expect(await readFile(workspaceFile, "utf8")).toBe(before)
    })

    it("answers 409 for a stale number on a missing file, which counts as revision 0", async () => {
      const response = await create({ type: "mission", content: "x", expectedRevision: 4 })
      expect(response.status).toBe(409)
      expect(((await response.json()) as { revision: number }).revision).toBe(0)
    })

    it("adds one to the revision on success, and a second write with the old number is 409", async () => {
      await store(fixture())
      const first = await create({ type: "mission", content: "one", expectedRevision: 3 })
      expect(((await first.json()) as { revision: number }).revision).toBe(4)
      expect((await stored()).revision).toBe(4)
      const second = await create({ type: "mission", content: "two", expectedRevision: 3 })
      expect(second.status).toBe(409)
      expect(((await second.json()) as { revision: number }).revision).toBe(4)
      const third = await create({ type: "mission", content: "two" }, { ifMatch: "4" })
      expect(((await third.json()) as { revision: number }).revision).toBe(5)
    })

    it("answers 422 for a file that is not a workspace and leaves it alone", async () => {
      await mkdir(path.dirname(workspaceFile), { recursive: true })
      await writeFile(workspaceFile, "{ not json")
      const response = await create({ type: "mission", content: "x", expectedRevision: 0 })
      expect(response.status).toBe(422)
      expect(await readFile(workspaceFile, "utf8")).toBe("{ not json")
    })
  })

  describe("update", () => {
    it("updates a note: content, title, color, position and tags", async () => {
      await store(fixture())
      const response = await update("n2", {
        content: "Buy more seeds",
        title: "Seeds",
        color: "rose",
        position: { x: 10.6, y: 20.2 },
        hashtags: ["#garden", "herbs", "HERBS"],
        expectedRevision: 3,
      })
      expect(response.status).toBe(200)
      const body = (await response.json()) as { revision: number; card: unknown }
      expect(body.revision).toBe(4)
      expect(body.card).toMatchObject({ title: "Seeds", content: "Buy more seeds", position: { x: 11, y: 20 }, hashtags: ["Garden", "herbs"] })
      expect((await stored()).notes.find((note) => note.id === "n2")).toMatchObject({ color: "rose", x: 11, y: 20 })
    })

    it("clears a note title and clears tags with an empty list", async () => {
      await store(fixture())
      await update("n1", { title: "Temp", expectedRevision: 3 })
      const response = await update("n1", { title: "", hashtags: [], expectedRevision: 4 })
      expect(((await response.json()) as { card: unknown }).card).toMatchObject({ title: "", hashtags: [] })
    })

    it("updates a kanban card title and tags", async () => {
      await store(fixture())
      const response = await update("k2", { title: "Call mum", hashtags: ["family", "phone"], expectedRevision: 3 })
      expect(((await response.json()) as { card: unknown }).card).toMatchObject({ type: "day-task", title: "Call mum", hashtags: ["family", "phone"] })
    })

    it("answers 400 for fields a kanban card does not store, for unknown fields, and for empty values", async () => {
      await store(fixture())
      const cases: [string, Record<string, unknown>][] = [
        ["k1", { position: { x: 1, y: 2 } }],
        ["k1", { content: "x" }],
        ["k1", { color: "sky" }],
        ["k1", { title: "  " }],
        ["n1", { boardId: "day" }],
        ["n1", { id: "other" }],
        ["n1", { type: "backlog" }],
        ["n1", { content: "" }],
        ["n1", { color: "nope" }],
        ["n1", { position: { x: Infinity, y: 1 } }],
        ["n1", { hashtags: ["#", "  "] }],
        ["n1", {}],
      ]
      for (const [id, fields] of cases) {
        expect((await update(id, { ...fields, expectedRevision: 3 })).status, JSON.stringify(fields)).toBe(400)
      }
      expect((await stored()).revision).toBe(3)
    })

    it("answers 404 for an unknown id and for a card that is only in the trash or the archive", async () => {
      await store(fixture())
      expect((await update("nope", { title: "x", expectedRevision: 3 })).status).toBe(404)
      const doc = fixture()
      const hidden = { ...doc, trash: [{ kind: "note", note: doc.notes[0], at: 0 }], archive: [{ ...doc.kanban.cards[0], id: "gone" }] } as unknown as WorkspaceDoc
      const withoutLive: WorkspaceDoc = { ...hidden, notes: [], kanban: { ...hidden.kanban, cards: [] } }
      expect(updateCard(withoutLive, "n1", { title: "x" })).toMatchObject({ ok: false, status: 404 })
      expect(updateCard(withoutLive, "gone", { title: "x" })).toMatchObject({ ok: false, status: 404 })
    })

    it("does not change the document it is given", () => {
      const doc = fixture()
      const before = JSON.stringify(doc)
      updateCard(doc, "n1", { content: "changed", hashtags: ["x"] })
      expect(JSON.stringify(doc)).toBe(before)
    })
  })

  describe("tags", () => {
    it("adds a tag in the workspace spelling, once", async () => {
      await store(fixture())
      const first = await addTag("n2", { tag: "#garden" }, { ifMatch: "3" })
      expect(first.status).toBe(200)
      const body = (await first.json()) as { revision: number; card: { hashtags: string[] } }
      expect(body).toMatchObject({ revision: 4, card: { hashtags: ["Garden"] } })

      const again = await addTag("n2", { tag: "GARDEN" }, { ifMatch: "4" })
      expect(again.status).toBe(200)
      expect(((await again.json()) as { revision: number }).revision).toBe(4)
      expect((await stored()).revision).toBe(4)
    })

    it("adds a tag to a kanban card", async () => {
      await store(fixture())
      const response = await addTag("k2", { tag: "#Family" }, { ifMatch: "3" })
      expect(response.status).toBe(200)
      expect((await stored()).revision).toBe(3)
      const added = await addTag("k2", { tag: "phone" }, { ifMatch: "3" })
      expect(((await added.json()) as { card: { hashtags: string[] } }).card.hashtags).toEqual(["family", "phone"])
    })

    it("answers 400 for an empty tag, and at the limit of eight tags", async () => {
      const doc = fixture()
      const eight = ["a", "b", "c", "d", "e", "f", "g", "h"]
      await store({ ...doc, notes: doc.notes.map((note) => (note.id === "n2" ? { ...note, hashtags: eight } : note)) })
      expect((await addTag("n2", { tag: "#" }, { ifMatch: "3" })).status).toBe(400)
      expect((await addTag("n2", { tag: 5 }, { ifMatch: "3" })).status).toBe(400)
      expect((await addTag("n2", { tag: "ninth" }, { ifMatch: "3" })).status).toBe(400)
      expect((await addTag("n2", { tag: "A" }, { ifMatch: "3" })).status).toBe(200)
      expect((await stored()).revision).toBe(3)
    })

    it("removes a tag ignoring case, and a no-op remove keeps the revision and the file", async () => {
      await store(fixture())
      const removed = await removeTag("n1", { tag: "#garden" }, { ifMatch: "3" })
      expect(((await removed.json()) as { revision: number; card: { hashtags: string[] } })).toMatchObject({ revision: 4, card: { hashtags: [] } })

      const before = await readFile(workspaceFile, "utf8")
      const noop = await removeTag("n1", { tag: "garden" }, { ifMatch: "4" })
      expect(noop.status).toBe(200)
      expect(((await noop.json()) as { revision: number }).revision).toBe(4)
      expect(await readFile(workspaceFile, "utf8")).toBe(before)
    })

    it("answers 404 for an unknown card", async () => {
      await store(fixture())
      expect((await addTag("nope", { tag: "x" }, { ifMatch: "3" })).status).toBe(404)
      expect((await removeTag("nope", { tag: "x" }, { ifMatch: "3" })).status).toBe(404)
    })
  })

  describe("to-kanban", () => {
    it("moves the note out of the whiteboard and adds a new task with fromCard", async () => {
      await store(fixture())
      const response = await toKanban("n1", { boardId: "day", columnId: "today" }, { ifMatch: "3" })
      expect(response.status).toBe(201)
      const body = (await response.json()) as { revision: number; card: { id: string; type: string } }
      expect(body.revision).toBe(4)
      expect(body.card).toMatchObject({ type: "day-task", title: "Plan the garden", boardId: "day", columnId: "today", hashtags: ["Garden"], position: null })
      expect(body.card.id).not.toBe("n1")

      const doc = await stored()
      expect(doc.notes.some((note) => note.id === "n1")).toBe(false)
      expect((doc.trash ?? []).some((item) => JSON.stringify(item).includes('"n1"'))).toBe(false)
      const task = doc.kanban.cards.find((card) => card.id === body.card.id)
      expect(task?.fromCard).toBeDefined()

      expect((await update("n1", { title: "x" }, { ifMatch: "4" })).status).toBe(404)
    })

    it("answers 422 when the column is full, when the note has no text, and when a child hangs under it", async () => {
      const doc = fixture()
      const full = Array.from({ length: TODAY_LIMIT }, (_, index) => kanbanCard({ id: `f${index}`, boardId: "day", columnId: "today", title: `Task ${index}` }))
      const empty: Note = { ...doc.notes[0], id: "n4", text: "" }
      await store({ ...doc, notes: [...doc.notes, empty], kanban: { ...doc.kanban, cards: full } })
      expect((await toKanban("n1", { boardId: "day", columnId: "today" }, { ifMatch: "3" })).status).toBe(422)
      expect((await toKanban("n4", { boardId: "day", columnId: "backlog" }, { ifMatch: "3" })).status).toBe(422)
      expect((await toKanban("n2", { boardId: "day", columnId: "backlog" }, { ifMatch: "3" })).status).toBe(422)
      expect((await stored()).revision).toBe(3)
    })

    it("answers 400 for a kanban id or a missing board or column, and 404 for an unknown id", async () => {
      await store(fixture())
      expect((await toKanban("k1", { boardId: "day", columnId: "today" }, { ifMatch: "3" })).status).toBe(400)
      expect((await toKanban("n1", { columnId: "today" }, { ifMatch: "3" })).status).toBe(400)
      expect((await toKanban("n1", { boardId: "day", columnId: "nope" }, { ifMatch: "3" })).status).toBe(400)
      expect((await toKanban("nope", { boardId: "day", columnId: "today" }, { ifMatch: "3" })).status).toBe(404)
    })
  })

  describe("move", () => {
    it("moves a card to another column", async () => {
      await store(fixture())
      const response = await move("k1", { boardId: "day", columnId: "today" }, { ifMatch: "3" })
      expect(response.status).toBe(200)
      const body = (await response.json()) as { revision: number; card: unknown }
      expect(body).toMatchObject({ revision: 4, card: { id: "k1", boardId: "day", columnId: "today" } })
      expect((await stored()).kanban.cards.find((card) => card.id === "k1")?.columnId).toBe("today")
    })

    it("puts a card in front of beforeId, and last when beforeId is null", async () => {
      await store(fixture())
      await move("k2", { boardId: "day", columnId: "backlog", beforeId: "k1" }, { ifMatch: "3" })
      expect((await stored()).kanban.cards.map((card) => card.id)).toEqual(["k2", "k1", "k3"])
      await move("k2", { boardId: "day", columnId: "backlog", beforeId: null }, { ifMatch: "4" })
      const order = (await stored()).kanban.cards.map((card) => card.id)
      expect(order.indexOf("k1")).toBeLessThan(order.indexOf("k2"))
    })

    it("answers 422 when today is at its limit, and writes nothing", async () => {
      const doc = fixture()
      const full = Array.from({ length: TODAY_LIMIT }, (_, index) => kanbanCard({ id: `f${index}`, boardId: "day", columnId: "today", title: `Task ${index}` }))
      await store({ ...doc, kanban: { ...doc.kanban, cards: [...doc.kanban.cards, ...full] } })
      const before = await readFile(workspaceFile, "utf8")
      const response = await move("k1", { boardId: "day", columnId: "today" }, { ifMatch: "3" })
      expect(response.status).toBe(422)
      expect(await readFile(workspaceFile, "utf8")).toBe(before)
    })

    it("answers 400 for a note id or a bad board or column, and 404 for an unknown id", async () => {
      await store(fixture())
      expect((await move("n1", { boardId: "day", columnId: "today" }, { ifMatch: "3" })).status).toBe(400)
      expect((await move("k1", { boardId: "nope", columnId: "today" }, { ifMatch: "3" })).status).toBe(400)
      expect((await move("k1", { boardId: "day", columnId: "nope" }, { ifMatch: "3" })).status).toBe(400)
      expect((await move("k1", { boardId: "day", columnId: "today", beforeId: 5 }, { ifMatch: "3" })).status).toBe(400)
      expect((await move("nope", { boardId: "day", columnId: "today" }, { ifMatch: "3" })).status).toBe(404)
    })
  })

  describe("routes", () => {
    it("has no hard-delete route for a card, and no other methods on the list", () => {
      expect("DELETE" in cardRoute).toBe(false)
      expect("PUT" in cardRoute).toBe(false)
      expect("DELETE" in cardsRoute).toBe(false)
      expect("PUT" in cardsRoute).toBe(false)
      expect(typeof cardsRoute.GET).toBe("function")
      expect(typeof cardsRoute.POST).toBe("function")
      expect(typeof cardRoute.PATCH).toBe("function")
    })
  })
})
