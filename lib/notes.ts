import { CARD_MIN_HEIGHT, CARD_WIDTH, cardWidthOf, type CardColorId, type Note } from "@/lib/board-data"
import { newId } from "@/lib/workspace"

export const NOTE_TEXT_MAX = 280

/** What a new card needs to be written. Anything left out takes the same default a card made by hand has. */
export type NoteDraft = {
  /** Pass an id to know it before the card exists. Absent means a fresh one. */
  id?: string
  text: string
  color: CardColorId
  hashtags?: string[]
  /** Pass the tilt in, so the same call always gives the same card. Absent means no tilt. */
  rotation?: number
}

/** Where the middle of a new card goes, in world units. */
export type NotePosition = { x: number; y: number }

/** Trims, joins every run of whitespace into one space, and cuts the words to 280 characters. */
export function sanitizeNoteText(raw: string): string {
  const joined = raw.replace(/\s+/g, " ").trim()
  if (joined.length <= NOTE_TEXT_MAX) return joined
  return Array.from(joined).slice(0, NOTE_TEXT_MAX).join("").trim()
}

function maxZ(notes: Note[]) {
  return notes.reduce((max, note) => Math.max(max, note.z), 0)
}

function buildNote(draft: NoteDraft, left: number, top: number, z: number): Note {
  return {
    id: draft.id ?? newId("card"),
    text: sanitizeNoteText(draft.text),
    color: draft.color,
    hashtags: [...(draft.hashtags ?? [])],
    x: Math.round(left),
    y: Math.round(top),
    rotation: draft.rotation ?? 0,
    z,
    mission: null,
    labels: {},
    task: null,
  }
}

/**
 * One new card centred on `position`, on top of every other card. The list given in is not changed:
 * the new list and the new card come back.
 */
export function createNote(
  notes: Note[],
  draft: NoteDraft,
  position: NotePosition,
): { notes: Note[]; note: Note } {
  const note = buildNote(draft, position.x - CARD_WIDTH / 2, position.y - CARD_MIN_HEIGHT / 2, maxZ(notes) + 1)
  return { notes: [...notes, note], note }
}

export type CreateNotesOptions = {
  /** Top-left corner of the first grid cell. Absent means the top-left of the existing cards. */
  origin?: NotePosition
  /** Cards in a row. */
  columns?: number
  gap?: number
}

type Box = { left: number; top: number; right: number; bottom: number }

function boxOf(note: Note): Box {
  const height = typeof note.height === "number" && Number.isFinite(note.height) ? Math.max(note.height, CARD_MIN_HEIGHT) : CARD_MIN_HEIGHT
  return { left: note.x, top: note.y, right: note.x + cardWidthOf(note), bottom: note.y + height }
}

function overlaps(a: Box, b: Box) {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
}

/**
 * A batch of new cards laid out on a grid that never sits on an existing card. A draft with no words is
 * left out. The list given in is not changed.
 */
export function createNotes(
  notes: Note[],
  drafts: NoteDraft[],
  options: CreateNotesOptions = {},
): { notes: Note[]; created: Note[] } {
  const words = drafts.filter((draft) => sanitizeNoteText(draft.text) !== "")
  if (words.length === 0) return { notes: [...notes], created: [] }

  const columns = Math.max(1, Math.floor(options.columns ?? 4))
  const gap = options.gap ?? 24
  const cellWidth = CARD_WIDTH + gap
  const cellHeight = CARD_MIN_HEIGHT + gap
  const origin = options.origin ?? {
    x: notes.length > 0 ? Math.min(...notes.map((note) => note.x)) : 0,
    y: notes.length > 0 ? Math.min(...notes.map((note) => note.y)) : 0,
  }

  const taken: Box[] = notes.map(boxOf)
  const lowest = taken.reduce((max, box) => Math.max(max, box.bottom), origin.y)
  let z = maxZ(notes)
  let cell = 0
  const created: Note[] = []

  for (const draft of words) {
    let left = origin.x
    let top = lowest + gap
    // Every cell blocked by an existing card is skipped, so a free cell turns up within a bounded number of steps.
    for (let tries = 0; tries < taken.length * 4 + words.length + columns; tries++, cell++) {
      const candidateLeft = origin.x + (cell % columns) * cellWidth
      const candidateTop = origin.y + Math.floor(cell / columns) * cellHeight
      const box: Box = { left: candidateLeft, top: candidateTop, right: candidateLeft + CARD_WIDTH, bottom: candidateTop + CARD_MIN_HEIGHT }
      if (!taken.some((other) => overlaps(box, other))) {
        left = candidateLeft
        top = candidateTop
        cell++
        break
      }
    }
    z += 1
    const note = buildNote(draft, left, top, z)
    taken.push(boxOf(note))
    created.push(note)
  }

  return { notes: [...notes, ...created], created }
}
