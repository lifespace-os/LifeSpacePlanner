import { normalizeHashtag } from "@/lib/board-data"
import type { KanbanBoardId } from "@/lib/kanban-data"
import { collectTags } from "@/lib/tag-suggestions"
import type { WorkspaceDoc } from "@/lib/workspace"

export const CARD_TYPES = ["mission", "backlog", "day-task"] as const
export type CardType = (typeof CARD_TYPES)[number]

export type CardDto = {
  id: string
  type: CardType
  title: string
  content: string
  position: { x: number; y: number } | null
  hashtags: string[]
  /** Suggestions only. They are never written to the workspace. */
  suggested_hashtags: string[]
  boardId: KanbanBoardId | null
  columnId: string | null
}

export const SUGGESTED_HASHTAG_LIMIT = 8

const TAG_CHARS = "\\p{L}\\p{N}_-"

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function containsWord(text: string, word: string) {
  return new RegExp(`(?<![${TAG_CHARS}])${escapeRegExp(word)}(?![${TAG_CHARS}])`, "iu").test(text)
}

/**
 * Tags worth offering for one card: tags the workspace already uses that appear as a whole word in its text,
 * and explicit #words in its text. Never the card's own tags. Pure: nothing is stored.
 */
export function suggestHashtags(title: string, content: string, own: string[], workspaceTags: string[]): string[] {
  const text = `${title}\n${content}`
  const taken = new Set(own.map((tag) => tag.toLowerCase()))
  const found = new Map<string, string>()
  const offer = (tag: string) => {
    const key = tag.toLowerCase()
    if (tag && !taken.has(key) && !found.has(key)) found.set(key, tag)
  }

  for (const tag of workspaceTags) {
    if (containsWord(text, tag)) offer(tag)
  }
  for (const match of text.matchAll(new RegExp(`#([${TAG_CHARS}]+)`, "gu"))) {
    const explicit = normalizeHashtag(match[1])
    // Reuse the workspace's spelling when the tag already exists there.
    const existing = workspaceTags.find((tag) => tag.toLowerCase() === explicit.toLowerCase())
    offer(existing ?? explicit)
  }
  return [...found.values()].slice(0, SUGGESTED_HASHTAG_LIMIT)
}

/** Every live card in the workspace: whiteboard notes and kanban tasks. Trash and archive are left out. */
export function mapCards(doc: WorkspaceDoc): CardDto[] {
  const workspaceTags = collectTags(doc.notes, doc.kanban.cards)
  const cards: CardDto[] = []

  for (const note of doc.notes) {
    const title = typeof note.details?.title === "string" ? note.details.title : ""
    const hashtags = Array.isArray(note.hashtags) ? note.hashtags : []
    cards.push({
      id: note.id,
      type: "mission",
      title,
      content: note.text,
      position: { x: note.x, y: note.y },
      hashtags,
      suggested_hashtags: suggestHashtags(title, note.text, hashtags, workspaceTags),
      boardId: null,
      columnId: null,
    })
  }

  for (const card of doc.kanban.cards) {
    const hashtags = card.hashtags ?? []
    cards.push({
      id: card.id,
      type: card.boardId === "day" ? "day-task" : "backlog",
      title: card.title,
      content: "",
      position: null,
      hashtags,
      suggested_hashtags: suggestHashtags(card.title, "", hashtags, workspaceTags),
      boardId: card.boardId,
      columnId: card.columnId,
    })
  }

  return cards
}

/** The `type` query value. `null` for none given, `"invalid"` when it is not exactly one of the three types. */
export function parseTypeFilter(value: string | null): CardType | null | "invalid" {
  if (value === null) return null
  return (CARD_TYPES as readonly string[]).includes(value) ? (value as CardType) : "invalid"
}

export function filterCards(cards: CardDto[], type: CardType | null) {
  return type ? cards.filter((card) => card.type === type) : cards
}
