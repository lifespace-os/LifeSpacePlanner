import {
  CARD_COLORS,
  CARD_MIN_HEIGHT,
  CARD_WIDTH,
  isCustomColor,
  type CardColorId,
  type Note,
} from "@/lib/board-data"
import { mapCards, CARD_TYPES, type CardDto } from "@/lib/cards-api"
import { noteToTask } from "@/lib/card-search"
import { KANBAN_BOARDS, type KanbanBoardId, type KanbanCard, type KanbanColumn } from "@/lib/kanban-data"
import { planMove } from "@/lib/kanban-move"
import { createNote, createNotes, sanitizeNoteText } from "@/lib/notes"
import { todayIso } from "@/lib/repeat"
import { applyTags, buildVocabulary, canonicalTag, MAX_TAGS_PER_CARD } from "@/lib/tags"
import { liveCardIds, newId, type WorkspaceDoc } from "@/lib/workspace"

/**
 * The pure part of the machine write API. Every function takes a parsed document and returns a new one, or a refusal
 * with the status the route should send. Nothing here reads or writes a file, and no function changes the document
 * it is given. There is no hard delete: cards only change, move, or turn from a note into a task.
 */

export type WriteFailure = { ok: false; status: 400 | 404 | 422; error: string }
export type WriteSuccess = {
  ok: true
  doc: WorkspaceDoc
  /** False when the request asked for what is already stored. The route then writes nothing and keeps the revision. */
  changed: boolean
  status: 200 | 201
  card: CardDto
  /** The next copy of a repeating task that reached Done. */
  copied?: CardDto
}
export type WriteResult = WriteFailure | WriteSuccess

const COORDINATE_LIMIT = 1_000_000
const BOARD_IDS = KANBAN_BOARDS.map((board) => board.id)

function fail(status: WriteFailure["status"], error: string): WriteFailure {
  return { ok: false, status, error }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isBoardId(value: unknown): value is KanbanBoardId {
  return typeof value === "string" && (BOARD_IDS as string[]).includes(value)
}

function isColorId(value: unknown): value is CardColorId {
  return typeof value === "string" && (CARD_COLORS.some((color) => color.id === value) || isCustomColor(value))
}

function parsePosition(value: unknown): { x: number; y: number } | null {
  if (!isRecord(value)) return null
  const { x, y } = value
  if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) return null
  if (Math.abs(x) > COORDINATE_LIMIT || Math.abs(y) > COORDINATE_LIMIT) return null
  return { x, y }
}

function vocabularyOf(doc: WorkspaceDoc) {
  return buildVocabulary({
    notes: doc.notes,
    cards: doc.kanban.cards,
    sphereTags: [],
    happinessTags: [],
    groups: doc.board.groups,
  })
}

/** The list a person sent, as it is stored: normalized, spelled like the workspace spells it, no repeats, at most eight. */
function parseTagList(raw: unknown, doc: WorkspaceDoc): { ok: true; tags: string[] } | WriteFailure {
  if (!Array.isArray(raw) || raw.some((item) => typeof item !== "string")) return fail(400, "hashtags must be a list of strings.")
  const vocabulary = vocabularyOf(doc)
  const seen = new Set<string>()
  const tags: string[] = []
  for (const item of raw as string[]) {
    const tag = canonicalTag(item, vocabulary)
    const key = tag.toLowerCase()
    if (!tag || seen.has(key)) continue
    seen.add(key)
    tags.push(tag)
  }
  if (raw.length > 0 && tags.length === 0) return fail(400, "None of the hashtags is usable.")
  if (tags.length > MAX_TAGS_PER_CARD) return fail(400, `A card holds at most ${MAX_TAGS_PER_CARD} hashtags.`)
  return { ok: true, tags }
}

function freshId(prefix: string, doc: WorkspaceDoc) {
  const taken = liveCardIds(doc)
  let id = newId(prefix)
  while (taken.has(id)) id = newId(prefix)
  return id
}

function dtoOf(doc: WorkspaceDoc, id: string): CardDto | undefined {
  return mapCards(doc).find((card) => card.id === id)
}

function succeed(doc: WorkspaceDoc, id: string, status: 200 | 201, changed = true, copiedId?: string): WriteResult {
  const card = dtoOf(doc, id)
  if (!card) return fail(404, "card not found")
  const copied = copiedId ? dtoOf(doc, copiedId) : undefined
  return { ok: true, doc, changed, status, card, ...(copied ? { copied } : {}) }
}

type Live = { kind: "note"; note: Note } | { kind: "task"; card: KanbanCard }

/** Live data only. A card that sits in the trash or the archive is not found. */
function findLive(doc: WorkspaceDoc, id: string): Live | null {
  const note = doc.notes.find((item) => item.id === id)
  if (note) return { kind: "note", note }
  const card = doc.kanban.cards.find((item) => item.id === id)
  return card ? { kind: "task", card } : null
}

function columnOf(doc: WorkspaceDoc, boardId: KanbanBoardId, columnId: unknown): KanbanColumn | undefined {
  return typeof columnId === "string" ? doc.kanban.columnsByBoard[boardId]?.find((item) => item.id === columnId) : undefined
}

function isFull(doc: WorkspaceDoc, boardId: KanbanBoardId, column: KanbanColumn) {
  if (column.limit === undefined) return false
  const held = doc.kanban.cards.filter((item) => item.boardId === boardId && item.columnId === column.id && !item.inResults).length
  return held >= column.limit
}

function withNotes(doc: WorkspaceDoc, notes: Note[]): WorkspaceDoc {
  return { ...doc, notes }
}

function withCards(doc: WorkspaceDoc, cards: KanbanCard[]): WorkspaceDoc {
  return { ...doc, kanban: { ...doc.kanban, cards } }
}

function withTitle(note: Note, title: string): Note {
  const clean = sanitizeNoteText(title)
  const details = note.details
  if (clean) {
    return { ...note, details: { title: clean, since: details?.since ?? "", due: details?.due ?? "", owner: details?.owner ?? "" } }
  }
  if (details && (details.since || details.due || details.owner)) return { ...note, details: { ...details, title: "" } }
  return { ...note, details: null }
}

/** POST /api/workspace/cards */
export function createCard(doc: WorkspaceDoc, body: Record<string, unknown>, today = todayIso()): WriteResult {
  const type = body.type
  if (typeof type !== "string" || !(CARD_TYPES as readonly string[]).includes(type)) {
    return fail(400, "type must be mission, backlog or day-task.")
  }
  for (const key of ["title", "content", "color", "boardId", "columnId"] as const) {
    if (body[key] !== undefined && typeof body[key] !== "string") return fail(400, `${key} must be a string.`)
  }
  let position: { x: number; y: number } | null = null
  if (body.position !== undefined && body.position !== null) {
    position = parsePosition(body.position)
    if (!position) return fail(400, "position must be { x, y } with finite numbers.")
  }
  let hashtags: string[] = []
  if (body.hashtags !== undefined) {
    const parsed = parseTagList(body.hashtags, doc)
    if (!parsed.ok) return parsed
    hashtags = parsed.tags
  }
  const title = typeof body.title === "string" ? body.title : ""
  const content = typeof body.content === "string" ? body.content : ""

  if (type === "mission") {
    const text = sanitizeNoteText(content) || sanitizeNoteText(title)
    if (!text) return fail(400, "A whiteboard card needs words in content or title.")
    let color: CardColorId = "butter"
    if (body.color !== undefined) {
      if (!isColorId(body.color)) return fail(400, "color is not a card color.")
      color = body.color
    }
    const draft = { id: freshId("card", doc), text, color, hashtags }
    // The position is the top-left corner, the same one GET returns, so createNote is given the middle of the card.
    const created = position
      ? createNote(doc.notes, draft, { x: position.x + CARD_WIDTH / 2, y: position.y + CARD_MIN_HEIGHT / 2 })
      : (() => {
          const batch = createNotes(doc.notes, [draft])
          return { notes: batch.notes, note: batch.created[0] }
        })()
    const note = sanitizeNoteText(title) ? withTitle(created.note, title) : created.note
    const notes = created.notes.map((item) => (item.id === note.id ? note : item))
    return succeed(withNotes(doc, notes), note.id, 201)
  }

  const boardId = body.boardId ?? (type === "day-task" ? "day" : "all")
  if (!isBoardId(boardId)) return fail(400, "boardId is not a board.")
  if ((type === "day-task") !== (boardId === "day")) {
    return fail(400, "day-task belongs to the day board, and backlog to every other board.")
  }
  const column = columnOf(doc, boardId, body.columnId)
  if (!column) return fail(400, "columnId is required and must be a column of that board.")
  const name = sanitizeNoteText(title)
  if (!name) return fail(400, "title is required for a kanban card.")
  if (isFull(doc, boardId, column)) return fail(422, "That column is full.")

  const card: KanbanCard = {
    id: freshId("t", doc),
    boardId,
    columnId: column.id,
    title: name,
    labelId: null,
    since: "",
    startTime: "",
    due: "",
    endTime: "",
    owner: "",
    missionLink: false,
    secondLine: false,
    goalIds: [],
    inResults: false,
    hashtags,
    ...(column.kind === "done" ? { doneAt: today } : {}),
  }
  return succeed(withCards(doc, [...doc.kanban.cards, card]), card.id, 201)
}

const PATCH_KEYS = ["title", "content", "color", "hashtags", "position"]

/** PATCH /api/workspace/cards/{id}. Never changes id, type, boardId or columnId. */
export function updateCard(doc: WorkspaceDoc, id: string, fields: Record<string, unknown>): WriteResult {
  const live = findLive(doc, id)
  if (!live) return fail(404, "card not found")
  const keys = Object.keys(fields)
  const unknown = keys.filter((key) => !PATCH_KEYS.includes(key))
  if (unknown.length > 0) return fail(400, `These fields cannot be changed here: ${unknown.join(", ")}.`)
  if (keys.length === 0) return fail(400, "Nothing to update.")

  let tags: string[] | undefined
  if (fields.hashtags !== undefined) {
    const parsed = parseTagList(fields.hashtags, doc)
    if (!parsed.ok) return parsed
    tags = parsed.tags
  }
  if (fields.title !== undefined && typeof fields.title !== "string") return fail(400, "title must be a string.")

  if (live.kind === "task") {
    for (const key of ["content", "position", "color"]) {
      if (key in fields) return fail(400, `${key} is not stored on a kanban card.`)
    }
    let card = live.card
    if (typeof fields.title === "string") {
      const title = sanitizeNoteText(fields.title)
      if (!title) return fail(400, "title cannot be empty.")
      card = { ...card, title }
    }
    if (tags) card = { ...card, hashtags: tags }
    return succeed(withCards(doc, doc.kanban.cards.map((item) => (item.id === id ? card : item))), id, 200)
  }

  let note = live.note
  if (fields.content !== undefined) {
    if (typeof fields.content !== "string") return fail(400, "content must be a string.")
    const text = sanitizeNoteText(fields.content)
    if (!text) return fail(400, "content cannot be empty.")
    note = { ...note, text }
  }
  if (fields.color !== undefined) {
    if (!isColorId(fields.color)) return fail(400, "color is not a card color.")
    note = { ...note, color: fields.color }
  }
  if (fields.position !== undefined) {
    const position = parsePosition(fields.position)
    if (!position) return fail(400, "position must be { x, y } with finite numbers.")
    note = { ...note, x: Math.round(position.x), y: Math.round(position.y) }
  }
  if (typeof fields.title === "string") note = withTitle(note, fields.title)
  if (tags) note = { ...note, hashtags: tags }
  return succeed(withNotes(doc, doc.notes.map((item) => (item.id === id ? note : item))), id, 200)
}

function tagKeys(raw: unknown, doc: WorkspaceDoc): { canonical: string; keys: Set<string> } | null {
  if (typeof raw !== "string") return null
  const canonical = canonicalTag(raw, vocabularyOf(doc))
  const loose = raw.trim().replace(/^#+/, "").replace(/\s+/g, "-").toLowerCase()
  const keys = new Set([canonical.toLowerCase(), loose].filter(Boolean))
  return keys.size > 0 && canonical ? { canonical, keys } : null
}

/** POST /api/workspace/cards/{id}/tags */
export function addTag(doc: WorkspaceDoc, id: string, rawTag: unknown): WriteResult {
  const live = findLive(doc, id)
  if (!live) return fail(404, "card not found")
  const tag = tagKeys(rawTag, doc)
  if (!tag) return fail(400, "tag must be a non-empty string.")
  const current = live.kind === "note" ? live.note.hashtags : (live.card.hashtags ?? [])
  if (current.some((item) => tag.keys.has(item.toLowerCase()))) return succeed(doc, id, 200, false)
  if (current.length >= MAX_TAGS_PER_CARD) return fail(400, `A card holds at most ${MAX_TAGS_PER_CARD} hashtags.`)

  if (live.kind === "note") {
    const note = applyTags(live.note, [tag.canonical])
    return succeed(withNotes(doc, doc.notes.map((item) => (item.id === id ? note : item))), id, 200)
  }
  const card = { ...live.card, hashtags: [...current, tag.canonical] }
  return succeed(withCards(doc, doc.kanban.cards.map((item) => (item.id === id ? card : item))), id, 200)
}

/** DELETE /api/workspace/cards/{id}/tags */
export function removeTag(doc: WorkspaceDoc, id: string, rawTag: unknown): WriteResult {
  const live = findLive(doc, id)
  if (!live) return fail(404, "card not found")
  const tag = tagKeys(rawTag, doc)
  if (!tag) return fail(400, "tag must be a non-empty string.")
  const current = live.kind === "note" ? live.note.hashtags : (live.card.hashtags ?? [])
  const kept = current.filter((item) => !tag.keys.has(item.toLowerCase()))
  if (kept.length === current.length) return succeed(doc, id, 200, false)

  if (live.kind === "note") {
    const note = { ...live.note, hashtags: kept }
    return succeed(withNotes(doc, doc.notes.map((item) => (item.id === id ? note : item))), id, 200)
  }
  const card = { ...live.card, hashtags: kept }
  return succeed(withCards(doc, doc.kanban.cards.map((item) => (item.id === id ? card : item))), id, 200)
}

/**
 * POST /api/workspace/cards/{id}/to-kanban
 *
 * This is a move, not a copy, the same as `noteToTask`: the note leaves the whiteboard and a new task with a new `t-…` id
 * takes its place. The old id is not in the trash, so it is a 404 afterwards. Free lines are rewired to the task, and
 * the task keeps the marks the note had in `fromCard`.
 */
export function noteToKanban(doc: WorkspaceDoc, id: string, body: Record<string, unknown>, today = todayIso()): WriteResult {
  const live = findLive(doc, id)
  if (!live) return fail(404, "card not found")
  if (live.kind !== "note") return fail(400, "Only a whiteboard card can be turned into a task.")
  const { boardId, columnId } = body
  if (!isBoardId(boardId)) return fail(400, "boardId is required and must be a board.")
  const column = columnOf(doc, boardId, columnId)
  if (!column) return fail(400, "columnId is required and must be a column of that board.")
  if (isFull(doc, boardId, column)) return fail(422, "That column is full.")

  const change = noteToTask(doc.notes, doc.kanban.cards, id, doc.kanban.columnsByBoard[boardId], doc.rings)
  if (!change.ok) {
    switch (change.message.key) {
      case "search.msg.needText":
        return fail(422, "The card has no text, so it cannot become a task.")
      case "search.msg.hangs":
        return fail(422, "Other cards hang under this card on the goal map, so it cannot become a task.")
      default:
        return fail(422, "The card cannot become a task.")
    }
  }
  const taskId = change.ref.id
  const cards = change.cards.map((item) =>
    item.id === taskId
      ? { ...item, boardId, columnId: column.id, ...(column.kind === "done" ? { doneAt: today } : {}) }
      : item,
  )
  return succeed({ ...withNotes(doc, change.notes), kanban: { ...doc.kanban, cards } }, taskId, 201)
}

/** PATCH /api/workspace/kanban/{id}. The move rules are `planMove`: the column limit, the finish day, and the repeat copy. */
export function moveCard(doc: WorkspaceDoc, id: string, body: Record<string, unknown>, today = todayIso()): WriteResult {
  const live = findLive(doc, id)
  if (!live) return fail(404, "card not found")
  if (live.kind !== "task") return fail(400, "Only a kanban card can be moved.")
  const { boardId, columnId, beforeId } = body
  if (!isBoardId(boardId)) return fail(400, "boardId is required and must be a board.")
  if (!columnOf(doc, boardId, columnId)) return fail(400, "columnId is required and must be a column of that board.")
  if (beforeId !== undefined && beforeId !== null && typeof beforeId !== "string") {
    return fail(400, "beforeId must be a card id or null.")
  }

  const plan = planMove(
    doc.kanban.cards,
    doc.kanban.columnsByBoard,
    { cardId: id, boardId, columnId: columnId as string, beforeId: beforeId ?? null },
    today,
    () => newId("t"),
  )
  if (!plan) return fail(400, "The card or the column does not exist.")
  if (plan.kind === "full") return fail(422, "That column is full.")

  const before = new Set(doc.kanban.cards.map((item) => item.id))
  const copiedId = plan.copied ? plan.cards.find((item) => !before.has(item.id))?.id : undefined
  return succeed(withCards(doc, plan.cards), id, 200, true, copiedId)
}
