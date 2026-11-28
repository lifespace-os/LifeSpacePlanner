import { SECTOR_COLORS } from "@/lib/board-data"
import type { KanbanCard } from "@/lib/kanban-data"

export type GraphCard = Pick<KanbanCard, "id" | "title"> & { hashtags?: string[] }

export type GraphNode = {
  id: string
  title: string
  /** Tags as written, once each, ignoring case. */
  tags: string[]
  /** Color of the first hashtag, or null for a card without one. */
  color: string | null
  /** How many other cards share at least one tag with this one. */
  degree: number
}

export type GraphLink = {
  source: string
  target: string
  /** How many hashtags the two cards share. Never below 1. */
  shared: number
}

export type TagGraph = {
  nodes: GraphNode[]
  links: GraphLink[]
}

export type TagCount = { tag: string; count: number; color: string }

/** One lower-case key per tag, so "Health" and "health" are the same hub. */
export function tagKey(tag: string): string {
  return tag.trim().replace(/^#+/, "").toLowerCase()
}

function uniqueTags(tags: string[] | undefined): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const tag of tags ?? []) {
    const key = tagKey(tag)
    if (!key || seen.has(key)) continue
    seen.add(key)
    result.push(tag.trim().replace(/^#+/, ""))
  }
  return result
}

/** The same tag always gets the same soft paper color, taken from the palette the whiteboard uses for spheres. */
export function tagColor(tag: string): string {
  const key = tagKey(tag)
  let hash = 0
  for (let index = 0; index < key.length; index++) hash = (hash * 31 + key.charCodeAt(index)) >>> 0
  return SECTOR_COLORS[hash % SECTOR_COLORS.length]!
}

/**
 * The current tags of each card, taken from what the workspace API returned. A card the server does not know
 * yet (made a moment ago, not saved) keeps its own tags.
 */
export function overlayServerTags(local: GraphCard[], server: GraphCard[] | null | undefined): GraphCard[] {
  if (!server) return local
  const byId = new Map(server.map((card) => [card.id, card]))
  return local.map((card) => {
    const live = byId.get(card.id)
    return live ? { id: card.id, title: live.title || card.title, hashtags: live.hashtags ?? [] } : card
  })
}

/**
 * The cards of a GET /api/workspace answer, with the hashtags the server holds right now. Only the fields the
 * graph needs are kept, and anything that is not a card with an id is skipped.
 */
export function cardsFromWorkspace(response: unknown): GraphCard[] {
  const doc = (response as { doc?: { kanban?: { cards?: unknown } } | null } | null)?.doc
  const raw = doc?.kanban?.cards
  if (!Array.isArray(raw)) return []
  const cards: GraphCard[] = []
  for (const item of raw) {
    if (!item || typeof item !== "object") continue
    const { id, title, hashtags } = item as { id?: unknown; title?: unknown; hashtags?: unknown }
    if (typeof id !== "string" || !id) continue
    cards.push({
      id,
      title: typeof title === "string" ? title : "",
      hashtags: Array.isArray(hashtags) ? hashtags.filter((tag): tag is string => typeof tag === "string") : [],
    })
  }
  return cards
}

/** A first spot for a node, on a spiral around the origin, so every node is drawn on the very first frame. */
export function initialSpot(index: number): { x: number; y: number } {
  const radius = 14 * Math.sqrt(index + 0.5)
  const angle = index * 2.399963229728653
  return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) }
}

/** Every tag in use with its count and color, most used first. */
export function countTags(cards: GraphCard[]): TagCount[] {
  const counts = new Map<string, { tag: string; count: number }>()
  for (const card of cards) {
    for (const tag of uniqueTags(card.hashtags)) {
      const key = tagKey(tag)
      const entry = counts.get(key)
      if (entry) entry.count += 1
      else counts.set(key, { tag, count: 1 })
    }
  }
  return [...counts.values()]
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
    .map((entry) => ({ ...entry, color: tagColor(entry.tag) }))
}

/**
 * Cards as nodes; two cards are joined when they share at least one hashtag, and the link grows with how many
 * they share. With `onlyTags` set, only cards that carry one of those tags are kept.
 */
export function buildTagGraph(cards: GraphCard[], onlyTags?: ReadonlySet<string>): TagGraph {
  const kept = cards
    .map((card) => ({ card, tags: uniqueTags(card.hashtags) }))
    .filter(({ tags }) => !onlyTags || onlyTags.size === 0 || tags.some((tag) => onlyTags.has(tagKey(tag))))

  const holders = new Map<string, number[]>()
  kept.forEach(({ tags }, index) => {
    for (const tag of tags) {
      const key = tagKey(tag)
      const list = holders.get(key)
      if (list) list.push(index)
      else holders.set(key, [index])
    }
  })

  const shared = new Map<string, number>()
  for (const list of holders.values()) {
    for (let a = 0; a < list.length; a++) {
      for (let b = a + 1; b < list.length; b++) {
        const pair = `${list[a]}|${list[b]}`
        shared.set(pair, (shared.get(pair) ?? 0) + 1)
      }
    }
  }

  const degree = new Array<number>(kept.length).fill(0)
  const links: GraphLink[] = []
  for (const [pair, count] of shared) {
    const [first, second] = pair.split("|").map(Number) as [number, number]
    degree[first]! += 1
    degree[second]! += 1
    links.push({ source: kept[first]!.card.id, target: kept[second]!.card.id, shared: count })
  }

  const nodes = kept.map(({ card, tags }, index): GraphNode => ({
    id: card.id,
    title: card.title,
    tags,
    color: tags[0] ? tagColor(tags[0]) : null,
    degree: degree[index]!,
  }))
  return { nodes, links }
}

/** Radius on the canvas: grows slowly with the number of links, so a hub is bigger but never huge. */
export function nodeRadius(degree: number): number {
  return 4 + Math.min(10, Math.sqrt(degree) * 1.4)
}

/** Link width on the canvas: one shared tag is a thin line, each extra one adds a little. */
export function linkWidth(shared: number): number {
  return 0.6 + Math.min(5, (shared - 1) * 1.1)
}

export function truncateTitle(title: string, max = 24): string {
  const clean = title.trim()
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}\u2026` : clean
}
