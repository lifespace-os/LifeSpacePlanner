import { SECTOR_COLORS } from "@/lib/board-data"
import type { KanbanCard } from "@/lib/kanban-data"

export type GraphCard = Pick<KanbanCard, "id" | "title"> & { hashtags?: string[]; columnId?: string }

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
    if (!live) return card
    const columnId = live.columnId ?? card.columnId
    return {
      id: card.id,
      title: live.title || card.title,
      hashtags: live.hashtags ?? [],
      ...(columnId === undefined ? {} : { columnId }),
    }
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
    const { id, title, hashtags, columnId } = item as {
      id?: unknown
      title?: unknown
      hashtags?: unknown
      columnId?: unknown
    }
    if (typeof id !== "string" || !id) continue
    cards.push({
      id,
      title: typeof title === "string" ? title : "",
      hashtags: Array.isArray(hashtags) ? hashtags.filter((tag): tag is string => typeof tag === "string") : [],
      ...(typeof columnId === "string" && columnId ? { columnId } : {}),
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

/** The method's own service tags. Every other tag is a topic tag the person made up. */
export const KAIZEN_TAGS = ["want", "dreams", "must", "task", "safety", "investment", "ideas", "obligations", "goals"] as const

const KAIZEN_KEYS: ReadonlySet<string> = new Set(KAIZEN_TAGS.map((tag) => tagKey(tag)))

export function isKaizenTag(tag: string): boolean {
  return KAIZEN_KEYS.has(tagKey(tag))
}

/** "hub": every tag in use is a node and cards link to it. "direct": one line per pair of cards sharing a tag. */
export type GraphMode = "hub" | "direct"

export type LayerOptions = {
  kaizen: boolean
  auxiliary: boolean
  mode: GraphMode
  /** Chip filter: when not empty, only cards carrying one of these enabled tags are kept. */
  onlyTags?: ReadonlySet<string>
}

export type LayerNode = {
  id: string
  kind: "card" | "tag"
  /** The card title, or "#tag" for a hub. */
  title: string
  /** For a card, its tags of the enabled layers. For a hub, the single tag it stands for. */
  tags: string[]
  color: string | null
  /** For a card, its connections. For a hub, how many cards use the tag. */
  degree: number
  columnId: string | null
}

export type LayerGraph = {
  nodes: LayerNode[]
  links: GraphLink[]
}

const EMPTY_LAYER_GRAPH: LayerGraph = { nodes: [], links: [] }

export const HUB_PREFIX = "tag:"

export function layerEnabled(tag: string, layers: Pick<LayerOptions, "kaizen" | "auxiliary">): boolean {
  return isKaizenTag(tag) ? layers.kaizen : layers.auxiliary
}

/** Tags in use that belong to an enabled layer, for the filter chips. */
export function countLayerTags(cards: GraphCard[], layers: Pick<LayerOptions, "kaizen" | "auxiliary">): TagCount[] {
  return countTags(cards).filter((entry) => layerEnabled(entry.tag, layers))
}

/**
 * The graph of the enabled tag layers. Edges and hubs come only from tags of an enabled layer. A card with no
 * enabled tag still shows, unconnected. With both layers off there is nothing to draw.
 */
export function buildLayerGraph(cards: GraphCard[], options: LayerOptions): LayerGraph {
  const { kaizen, auxiliary, mode, onlyTags } = options
  if (!kaizen && !auxiliary) return EMPTY_LAYER_GRAPH

  const kept = cards
    .map((card) => {
      const all = uniqueTags(card.hashtags)
      return { card, all, tags: all.filter((tag) => layerEnabled(tag, options)) }
    })
    .filter(({ tags }) => !onlyTags || onlyTags.size === 0 || tags.some((tag) => onlyTags.has(tagKey(tag))))

  const holders = new Map<string, { tag: string; members: number[] }>()
  kept.forEach(({ tags }, index) => {
    for (const tag of tags) {
      const key = tagKey(tag)
      const entry = holders.get(key)
      if (entry) entry.members.push(index)
      else holders.set(key, { tag, members: [index] })
    }
  })

  const cardNode = ({ card, all, tags }: (typeof kept)[number], degree: number): LayerNode => {
    const first = tags[0] ?? all[0]
    return {
      id: card.id,
      kind: "card",
      title: card.title,
      tags,
      color: first ? tagColor(first) : null,
      degree,
      columnId: card.columnId ?? null,
    }
  }

  if (mode === "hub") {
    const hubs: LayerNode[] = [...holders.entries()].map(([key, entry]) => ({
      id: `${HUB_PREFIX}${key}`,
      kind: "tag",
      title: `#${entry.tag}`,
      tags: [entry.tag],
      color: tagColor(entry.tag),
      degree: entry.members.length,
      columnId: null,
    }))
    const links: GraphLink[] = []
    for (const [key, entry] of holders) {
      for (const index of entry.members) {
        links.push({ source: kept[index]!.card.id, target: `${HUB_PREFIX}${key}`, shared: 1 })
      }
    }
    return { nodes: [...kept.map((item) => cardNode(item, item.tags.length)), ...hubs], links }
  }

  const shared = new Map<string, number>()
  for (const { members } of holders.values()) {
    for (let a = 0; a < members.length; a++) {
      for (let b = a + 1; b < members.length; b++) {
        const pair = `${members[a]}|${members[b]}`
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
  return { nodes: kept.map((item, index) => cardNode(item, degree[index]!)), links }
}

export type ColumnLegendEntry = { id: string; name: string; color: string }

/** Every column of every board once, each with its own color, so a card can be colored by where it sits. */
export function columnLegend(columnsByBoard: Record<string, { id: string; name: string }[]>): ColumnLegendEntry[] {
  const seen = new Set<string>()
  const entries: ColumnLegendEntry[] = []
  for (const columns of Object.values(columnsByBoard)) {
    for (const column of columns) {
      if (seen.has(column.id)) continue
      seen.add(column.id)
      entries.push({ id: column.id, name: column.name, color: SECTOR_COLORS[entries.length % SECTOR_COLORS.length]! })
    }
  }
  return entries
}

/** Size of a node on the canvas, shared by the painter and the collision force so they never disagree. */
export const UNIFORM_RADIUS = 6
const HUB_CHAR_WIDTH = 3.3
const HUB_MAX_CHARS = 16

export function hubLabel(title: string): string {
  return truncateTitle(title, HUB_MAX_CHARS)
}

/** Half the width of a hub pill: wide enough for its label. */
export function hubHalfWidth(title: string): number {
  return 9 + hubLabel(title).length * HUB_CHAR_WIDTH
}

/** Half the height of a hub pill; busier tags are a little taller. */
export function hubHalfHeight(degree: number): number {
  return 9 + Math.min(5, Math.sqrt(degree) * 0.6)
}

export function drawRadius(node: Pick<LayerNode, "kind" | "degree" | "title">, sizeByDegree: boolean): number {
  if (node.kind === "tag") return Math.max(hubHalfHeight(node.degree), Math.min(56, hubHalfWidth(node.title)))
  return sizeByDegree ? nodeRadius(node.degree) : UNIFORM_RADIUS
}

/** Radius the collision force keeps clear: the drawn size plus air, and room for a hub's label. */
export function collideRadius(node: Pick<LayerNode, "kind" | "degree" | "title">, sizeByDegree: boolean): number {
  return drawRadius(node, sizeByDegree) + (node.kind === "tag" ? 14 : 7)
}

export const FADE_MS = 300

export type Positioned = { x?: number; y?: number; vx?: number; vy?: number; fx?: number; fy?: number }

export type LiveNode = LayerNode & Positioned & { appearedAt: number; leavingAt: number | null }

/** The graph library swaps the ids in a link for the node objects once it has laid them out. */
export type LiveLink = {
  key: string
  source: string | LiveNode
  target: string | LiveNode
  shared: number
  appearedAt: number
  leavingAt: number | null
}

export type LiveGraph = { nodes: LiveNode[]; links: LiveLink[] }

export type Reconciled = LiveGraph & {
  /** Something was added, removed or revived, so the layout should be nudged. */
  changed: boolean
  /** Something is still fading out and will need to be dropped later. */
  fading: boolean
}

const linkKey = (link: Pick<GraphLink, "source" | "target">) => `${link.source}\u2192${link.target}`

export const endId = (end: string | { id: string }): string => (typeof end === "string" ? end : end.id)

/**
 * Moves the live graph to the wanted one without starting over. Nodes that stay keep their position (and their
 * object, so the simulation keeps their motion); new nodes start at the average spot of the neighbours already
 * placed, or at the place they were left; nodes and links that go stay a moment longer, marked as leaving, so
 * they can fade out. Anything that has been leaving for a whole fade is dropped.
 */
export function reconcileGraph(
  previous: LiveGraph,
  wanted: LayerGraph,
  now: number,
  remembered: ReadonlyMap<string, { x: number; y: number }> = new Map(),
  random: () => number = Math.random,
): Reconciled {
  const before = new Map(previous.nodes.map((node) => [node.id, node]))
  const wantedIds = new Set(wanted.nodes.map((node) => node.id))
  let changed = false

  const nodes: LiveNode[] = []
  const fresh: LiveNode[] = []
  for (const node of wanted.nodes) {
    const existing = before.get(node.id)
    if (existing) {
      if (existing.leavingAt !== null) {
        existing.leavingAt = null
        existing.appearedAt = now
        changed = true
      }
      Object.assign(existing, node)
      nodes.push(existing)
      continue
    }
    changed = true
    const live: LiveNode = { ...node, appearedAt: now, leavingAt: null }
    const spot = remembered.get(node.id)
    if (spot) {
      live.x = spot.x
      live.y = spot.y
    } else fresh.push(live)
    live.vx = 0
    live.vy = 0
    nodes.push(live)
  }

  const neighbours = new Map<string, string[]>()
  for (const link of wanted.links) {
    if (!neighbours.has(link.source)) neighbours.set(link.source, [])
    if (!neighbours.has(link.target)) neighbours.set(link.target, [])
    neighbours.get(link.source)!.push(link.target)
    neighbours.get(link.target)!.push(link.source)
  }
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const placedNodes = nodes.filter((node) => node.x !== undefined && node.y !== undefined)
  const centroid =
    placedNodes.length > 0
      ? {
          x: placedNodes.reduce((sum, node) => sum + node.x!, 0) / placedNodes.length,
          y: placedNodes.reduce((sum, node) => sum + node.y!, 0) / placedNodes.length,
        }
      : null
  const jitter = () => (random() - 0.5) * 24
  fresh.forEach((node, index) => {
    const around = (neighbours.get(node.id) ?? [])
      .map((id) => byId.get(id))
      .filter((other): other is LiveNode => !!other && other !== node && other.x !== undefined && other.y !== undefined)
    if (around.length > 0) {
      node.x = around.reduce((sum, other) => sum + other.x!, 0) / around.length + jitter()
      node.y = around.reduce((sum, other) => sum + other.y!, 0) / around.length + jitter()
    } else if (centroid) {
      node.x = centroid.x + jitter() * 4
      node.y = centroid.y + jitter() * 4
    } else {
      const spot = initialSpot(index)
      node.x = spot.x
      node.y = spot.y
    }
  })

  let fading = false
  for (const node of previous.nodes) {
    if (wantedIds.has(node.id)) continue
    const since = node.leavingAt ?? now
    if (node.leavingAt === null) {
      node.leavingAt = now
      changed = true
    }
    if (now - since >= FADE_MS) {
      changed = true
      continue
    }
    node.fx = undefined
    node.fy = undefined
    nodes.push(node)
    fading = true
  }
  const outIds = new Set(nodes.map((node) => node.id))

  const beforeLinks = new Map(previous.links.map((link) => [link.key, link]))
  const wantedKeys = new Set<string>()
  const links: LiveLink[] = []
  for (const link of wanted.links) {
    const key = linkKey(link)
    wantedKeys.add(key)
    const existing = beforeLinks.get(key)
    if (existing) {
      if (existing.leavingAt !== null) {
        existing.leavingAt = null
        existing.appearedAt = now
        changed = true
      }
      existing.shared = link.shared
      existing.source = link.source
      existing.target = link.target
      links.push(existing)
    } else {
      changed = true
      links.push({ key, source: link.source, target: link.target, shared: link.shared, appearedAt: now, leavingAt: null })
    }
  }
  for (const link of previous.links) {
    if (wantedKeys.has(link.key)) continue
    const since = link.leavingAt ?? now
    if (link.leavingAt === null) {
      link.leavingAt = now
      changed = true
    }
    const source = endId(link.source)
    const target = endId(link.target)
    if (now - since >= FADE_MS || !outIds.has(source) || !outIds.has(target)) {
      changed = true
      continue
    }
    link.source = source
    link.target = target
    links.push(link)
    fading = true
  }

  return { nodes, links, changed, fading }
}

/** 0 to 1 for something fading in, or 1 to 0 for something fading out. */
export function fadeOf(item: { appearedAt: number; leavingAt: number | null }, now: number): number {
  if (item.leavingAt !== null) return Math.max(0, 1 - (now - item.leavingAt) / FADE_MS)
  return Math.min(1, Math.max(0, (now - item.appearedAt) / FADE_MS))
}
