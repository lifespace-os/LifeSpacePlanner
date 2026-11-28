import { SECTOR_COLORS, sectorTag, type Sector } from "@/lib/board-data"
import type { MessageKey } from "@/lib/i18n"
import type { KanbanCard } from "@/lib/kanban-data"
import {
  GRAPH_FILTERS,
  KAIZEN_TAG_GROUPS,
  LIFE_SPHERES,
  LIFE_SPHERE_TOPIC_MAP,
  groupsOfTag,
  isKaizenTag,
  isServiceTag,
  tagKey,
  type GraphFilterId,
  type KaizenGroupId,
} from "@/lib/tag-model"

export {
  GRAPH_FILTERS,
  KAIZEN_GROUP_IDS,
  KAIZEN_TAGS,
  KAIZEN_TAG_GROUPS,
  LIFE_SPHERES,
  LIFE_SPHERE_TOPIC_MAP,
  SERVICE_TAGS,
  groupsOfTag,
  isAuxiliaryTag,
  isKaizenTag,
  isServiceTag,
  tagKey,
} from "@/lib/tag-model"
export type { GraphFilterId, KaizenGroupId, KaizenTagGroup } from "@/lib/tag-model"

/** Where a graph card lives: a whiteboard card ("note") or a Kanban task. */
export type GraphCardSource = "note" | "task"

export type GraphCard = Pick<KanbanCard, "id" | "title"> & {
  hashtags?: string[]
  columnId?: string
  source?: GraphCardSource
}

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
  /** How many hashtags the two cards share. Never below 1. For a line between clusters: the average over the card pairs it stands for. */
  shared: number
  /** Direct mode with clusters: the total shared count behind a line, used to rank lines when zoomed out. */
  weight?: number
  /** Direct mode with clusters: how many card pairs a line between clusters stands for. */
  pairs?: number
  /** Direct mode with clusters: 0 for the strongest line up to just under 1 for the weakest. */
  rank?: number
}

export type TagGraph = {
  nodes: GraphNode[]
  links: GraphLink[]
}

export type TagCount = { tag: string; count: number; color: string }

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

const NOTE_TITLE_MAX = 120

/** The name of a whiteboard card: the title saved in its task window, else the first line of its text. */
function noteTitle(text: unknown, details: unknown): string {
  const saved = (details as { title?: unknown } | null | undefined)?.title
  if (typeof saved === "string" && saved.trim()) return saved.trim().slice(0, NOTE_TITLE_MAX)
  if (typeof text !== "string") return ""
  const line = text.split("\n").find((candidate) => candidate.trim())
  return (line ?? "").trim().slice(0, NOTE_TITLE_MAX)
}

function stringTags(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((tag): tag is string => typeof tag === "string") : []
}

/**
 * Every card of a GET /api/workspace answer, with the hashtags the server holds right now: the whiteboard cards
 * (`doc.notes`) and the Kanban tasks (`doc.kanban.cards`). Only the fields the graph needs are kept, anything that
 * is not a card with an id is skipped, and an id that appears twice is kept once.
 */
export function cardsFromWorkspace(response: unknown): GraphCard[] {
  const doc = (response as { doc?: { notes?: unknown; kanban?: { cards?: unknown } } | null } | null)?.doc
  const cards: GraphCard[] = []
  const seen = new Set<string>()

  const notes: unknown = doc?.notes
  if (Array.isArray(notes)) {
    for (const item of notes) {
      if (!item || typeof item !== "object") continue
      const { id, text, details, hashtags } = item as { id?: unknown; text?: unknown; details?: unknown; hashtags?: unknown }
      if (typeof id !== "string" || !id || seen.has(id)) continue
      seen.add(id)
      cards.push({ id, title: noteTitle(text, details), hashtags: stringTags(hashtags), source: "note" })
    }
  }

  const tasks: unknown = doc?.kanban?.cards
  if (Array.isArray(tasks)) {
    for (const item of tasks) {
      if (!item || typeof item !== "object") continue
      const { id, title, hashtags, columnId } = item as {
        id?: unknown
        title?: unknown
        hashtags?: unknown
        columnId?: unknown
      }
      if (typeof id !== "string" || !id || seen.has(id)) continue
      seen.add(id)
      cards.push({
        id,
        title: typeof title === "string" ? title : "",
        hashtags: stringTags(hashtags),
        source: "task",
        ...(typeof columnId === "string" && columnId ? { columnId } : {}),
      })
    }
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

/** A life sphere as the graph shows it: a color, and a name (or, for the built-in ones, a translated label). */
export type SphereRef = { id: string; name: string; color: string; labelKey?: MessageKey }

/** The seven fallback spheres, each with one fixed color of the sector palette. */
const FALLBACK_SPHERES: ReadonlyMap<string, SphereRef> = new Map(
  LIFE_SPHERES.map(({ label, labelKey }, index): [string, SphereRef] => [
    label,
    { id: `topic:${label}`, name: label, color: SECTOR_COLORS[index]!, labelKey },
  ]),
)

/** A Kaizen-marked card that fits no sphere. Warm taupe, apart from the sector palette and from the gray of unmarked cards. */
export const OTHER_SPHERE: SphereRef = { id: "other", name: "Other", color: "#b89f7a", labelKey: "graph.sphere.other" }

const sectorRef = (sector: Sector): SphereRef => ({ id: `sector:${sector.id}`, name: sector.name, color: sector.color })

/**
 * The sphere of a card that carries Kaizen markup. An active sector wins when the card has its tag (the tag a card
 * gets when dropped on that sphere); next comes the topic map, where a sector of the same name keeps its own color;
 * a card that fits neither is "Other".
 */
export function cardSphere(tags: readonly string[], sectors: readonly Sector[] = []): SphereRef {
  return matchSphere(tags, sectors) ?? OTHER_SPHERE
}

/** The sphere a card's tags point at, or null when they point at none. */
export function matchSphere(tags: readonly string[], sectors: readonly Sector[] = []): SphereRef | null {
  const keys = tags.map(tagKey)
  const wanted = new Set(keys.flatMap((key) => [key, sectorTag(key)]))
  for (const sector of sectors) {
    const tag = sectorTag(sector.name)
    if (tag && wanted.has(tag)) return sectorRef(sector)
  }
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(LIFE_SPHERE_TOPIC_MAP, key)) continue
    const label = LIFE_SPHERE_TOPIC_MAP[key]!
    const same = sectors.find((sector) => sector.name.trim().toLowerCase() === label.toLowerCase())
    if (same) return sectorRef(same)
    const fallback = FALLBACK_SPHERES.get(label)
    if (fallback) return fallback
  }
  return null
}

/** The active life spheres of a GET /api/workspace answer: doc.board.sectorLists[doc.board.sphereSetId]. */
export function sectorsFromWorkspace(response: unknown): Sector[] {
  const board = (response as { doc?: { board?: { sectorLists?: unknown; sphereSetId?: unknown } | null } | null } | null)?.doc
    ?.board
  const lists = board?.sectorLists
  const setId = board?.sphereSetId
  if (!lists || typeof lists !== "object" || typeof setId !== "string") return []
  const raw = (lists as Record<string, unknown>)[setId]
  if (!Array.isArray(raw)) return []
  const sectors: Sector[] = []
  for (const item of raw) {
    if (!item || typeof item !== "object") continue
    const { id, name, color } = item as { id?: unknown; name?: unknown; color?: unknown }
    if (typeof id !== "string" || !id || typeof name !== "string") continue
    sectors.push({
      id,
      name,
      color: (typeof color === "string" && color.startsWith("#") ? color : SECTOR_COLORS[sectors.length % SECTOR_COLORS.length]) as Sector["color"],
    })
  }
  return sectors
}

export type SphereLegendEntry = SphereRef & { count: number }

/** The spheres present among the cards, with how many cards each holds, and how many carry no Kaizen markup. */
export function sphereLegend(nodes: readonly { kind: "card" | "tag" | "cluster"; kaizen: boolean; sphere: SphereRef | null }[]): {
  entries: SphereLegendEntry[]
  noKaizen: number
} {
  const counts = new Map<string, SphereLegendEntry>()
  let noKaizen = 0
  for (const node of nodes) {
    if (node.kind !== "card") continue
    if (!node.kaizen || !node.sphere) {
      noKaizen += 1
      continue
    }
    const entry = counts.get(node.sphere.id)
    if (entry) entry.count += 1
    else counts.set(node.sphere.id, { ...node.sphere, count: 1 })
  }
  const entries = [...counts.values()].sort(
    (a, b) => Number(a.id === OTHER_SPHERE.id) - Number(b.id === OTHER_SPHERE.id) || b.count - a.count || a.name.localeCompare(b.name),
  )
  return { entries, noKaizen }
}

/** "hub": every tag in use is a node and cards link to it. "direct": one line per pair of cards sharing a tag. */
export type GraphMode = "hub" | "direct"

export type LayerOptions = {
  kaizen: boolean
  auxiliary: boolean
  mode: GraphMode
  /** Show the high-frequency base tags (want, must, need, task). Off when left out. */
  service?: boolean
  /** Which Kaizen groups are on. A group left out is on. */
  groups?: Partial<Record<KaizenGroupId, boolean>>
  /** Default filters: when not empty, a card is kept if it passes any of them. */
  filters?: ReadonlySet<GraphFilterId>
  /** The active life spheres, for telling which sphere a card belongs to. */
  sectors?: readonly Sector[]
}

/** What a cluster node stands for: an automatic cluster, or a custom group the user made. */
export type ClusterInfo = {
  /** "auto:<first card id>" or "custom:<group id>". */
  id: string
  custom: boolean
  /** The custom group's id; null for an automatic cluster. */
  groupId: string | null
  /** The custom group's own name; null for an automatic cluster. */
  name: string | null
}

export type LayerNode = {
  id: string
  /** "cluster" is a collapsed bubble of cards (direct mode only). */
  kind: "card" | "tag" | "cluster"
  /** The card title, "#tag" for a hub, or the "#a #b · 14" label of a cluster. */
  title: string
  /** For a card, its tags of the enabled layers. For a hub, the single tag it stands for. */
  tags: string[]
  color: string | null
  /** For a card, its connections. For a hub, how many cards use the tag. For a cluster, how many cards it holds. */
  degree: number
  /** For a card shown inside an expanded cluster, that cluster's id; otherwise null. */
  clusterId?: string | null
  /** Set on a cluster node only. */
  cluster?: ClusterInfo
  columnId: string | null
  /** Whether a card is a whiteboard card or a Kanban task. Absent on a hub. */
  source?: GraphCardSource
  /** The card carries at least one Kaizen tag, whether or not that layer is shown. Always false for a hub. */
  kaizen: boolean
  /** The life sphere of a Kaizen-marked card. Null for an unmarked card and for a hub. */
  sphere: SphereRef | null
}

export type LayerGraph = {
  nodes: LayerNode[]
  links: GraphLink[]
}

const EMPTY_LAYER_GRAPH: LayerGraph = { nodes: [], links: [] }

export const HUB_PREFIX = "tag:"

type Visibility = Pick<LayerOptions, "kaizen" | "auxiliary" | "service" | "groups">

/**
 * Whether a tag takes part in the graph. A Kaizen tag needs the Kaizen layer and is visible while at least one of
 * its groups is on, service tag or not: want, must, need and task follow their group like any other tag. The
 * service switch only matters for a service tag whose groups are all off: it keeps that tag in. Any other tag
 * needs the auxiliary layer.
 */
export function tagVisible(tag: string, options: Visibility): boolean {
  const groups = groupsOfTag(tag)
  if (groups.length === 0) return options.auxiliary
  if (!options.kaizen) return false
  if (groups.some((id) => options.groups?.[id] !== false)) return true
  return options.service === true && isServiceTag(tag)
}

/** The color of a tag's hub: its first enabled group's color for a Kaizen tag, its own paper color otherwise. */
export function displayColor(tag: string, groups?: LayerOptions["groups"]): string {
  const ids = groupsOfTag(tag)
  const group = KAIZEN_TAG_GROUPS.find((candidate) => ids.includes(candidate.id) && groups?.[candidate.id] !== false)
  return group ? group.color : tagColor(tag)
}

/** Whether a card with these tags passes one default filter. */
export function matchesFilter(id: GraphFilterId, tags: readonly string[], sectors: readonly Sector[] = []): boolean {
  if (id === "spheres") return matchSphere(tags, sectors) !== null
  const filter = GRAPH_FILTERS.find((candidate) => candidate.id === id)
  if (!filter) return false
  const wanted = new Set(filter.tags.map(tagKey))
  return tags.some((tag) => wanted.has(tagKey(tag)))
}

/** Per filter, how many cards pass it. */
export function countFilters(cards: GraphCard[], sectors: readonly Sector[] = []): Record<GraphFilterId, number> {
  const counts: Record<GraphFilterId, number> = { project: 0, mission: 0, ikigai: 0, spheres: 0 }
  for (const card of cards) {
    const tags = uniqueTags(card.hashtags)
    for (const { id } of GRAPH_FILTERS) if (matchesFilter(id, tags, sectors)) counts[id] += 1
  }
  return counts
}

/**
 * The graph of the enabled tags. Edges and hubs come only from visible tags (enabled layer, enabled group, service
 * tags if asked for). A card left with no visible tag is not drawn. With both layers off there is nothing to draw.
 */
export function buildLayerGraph(cards: GraphCard[], options: LayerOptions): LayerGraph {
  const seen = new Set<string>()
  const unique = cards.filter((card) => {
    if (!card || typeof card.id !== "string" || seen.has(card.id)) return false
    seen.add(card.id)
    return true
  })
  const graph = buildRawLayerGraph(unique, options)
  return withoutDangling(graph.nodes, graph.links)
}

type EndRef = string | { id: string } | null | undefined

const endName = (end: EndRef): string => (end == null ? "" : typeof end === "string" ? end : end.id)

/**
 * Nodes and links that always belong together: a node id appears once, and a link stays only while both of its
 * ends are in the node list. The graph library throws on a link to a node it was not given, so everything handed to
 * it goes through here.
 */
export function withoutDangling<N extends { id: string }, L extends { source: EndRef; target: EndRef }>(
  nodes: readonly N[],
  links: readonly L[],
): { nodes: N[]; links: L[] } {
  const ids = new Set<string>()
  const keptNodes: N[] = []
  for (const node of nodes) {
    if (!node || typeof node.id !== "string" || ids.has(node.id)) continue
    ids.add(node.id)
    keptNodes.push(node)
  }
  const keptLinks = links.filter((link) => {
    if (!link) return false
    const from = endName(link.source)
    const to = endName(link.target)
    return from !== to && ids.has(from) && ids.has(to)
  })
  return { nodes: keptNodes, links: keptLinks }
}

function buildRawLayerGraph(cards: GraphCard[], options: LayerOptions): LayerGraph {
  const { kaizen, auxiliary, mode, filters, groups, sectors = [] } = options
  if (!kaizen && !auxiliary) return EMPTY_LAYER_GRAPH

  const kept = cards
    .map((card) => {
      const all = uniqueTags(card.hashtags)
      const marked = all.some(isKaizenTag)
      return {
        card,
        all,
        tags: all.filter((tag) => tagVisible(tag, options)),
        marked,
        sphere: marked ? cardSphere(all, sectors) : null,
      }
    })
    .filter(({ tags }) => tags.length > 0)
    .filter(({ all }) => !filters || filters.size === 0 || [...filters].some((id) => matchesFilter(id, all, sectors)))

  const holders = new Map<string, { tag: string; members: number[] }>()
  kept.forEach(({ tags }, index) => {
    for (const tag of tags) {
      const key = tagKey(tag)
      const entry = holders.get(key)
      if (entry) entry.members.push(index)
      else holders.set(key, { tag, members: [index] })
    }
  })

  const cardNode = ({ card, tags, marked, sphere }: (typeof kept)[number], degree: number): LayerNode => {
    return {
      id: card.id,
      kind: "card",
      title: typeof card.title === "string" ? card.title : "",
      tags,
      color: displayColor(tags[0]!, groups),
      degree,
      columnId: card.columnId ?? null,
      source: card.source ?? "task",
      kaizen: marked,
      sphere,
      clusterId: null,
    }
  }

  if (mode === "hub") {
    const hubs: LayerNode[] = [...holders.entries()].map(([key, entry]) => ({
      id: `${HUB_PREFIX}${key}`,
      kind: "tag",
      title: `#${entry.tag}`,
      tags: [entry.tag],
      color: displayColor(entry.tag, groups),
      degree: entry.members.length,
      columnId: null,
      kaizen: false,
      sphere: null,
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

/** Radius of a collapsed cluster bubble: grows with the square root of its card count, so 85 cards are about 3x a 9-card one. */
export function clusterRadius(count: number): number {
  return Math.min(70, 20 + 5.5 * Math.sqrt(Math.max(1, count)))
}

export function drawRadius(node: Pick<LayerNode, "kind" | "degree" | "title">, sizeByDegree: boolean): number {
  if (node.kind === "cluster") return clusterRadius(node.degree)
  if (node.kind === "tag") return Math.max(hubHalfHeight(node.degree), Math.min(56, hubHalfWidth(node.title)))
  return sizeByDegree ? nodeRadius(node.degree) : UNIFORM_RADIUS
}

/** Radius the collision force keeps clear: the drawn size plus air, and room for a hub's label. */
export function collideRadius(node: Pick<LayerNode, "kind" | "degree" | "title">, sizeByDegree: boolean): number {
  return drawRadius(node, sizeByDegree) + (node.kind === "tag" ? 14 : node.kind === "cluster" ? 12 : 7)
}

export const FADE_MS = 300

export type Positioned = { x?: number; y?: number; vx?: number; vy?: number; fx?: number; fy?: number }

/** "hover" is the node (or link end) the pointer is on; "neighbour" is what is joined to it. */
export type HighlightRole = "hover" | "neighbour"

/** How far an item is lit, 0 to 1, eased towards `hlTo` while the canvas draws. */
export type Highlight = { hl?: number; hlTo?: number; hlRole?: HighlightRole }

export type LiveNode = LayerNode & Positioned & Highlight & { appearedAt: number; leavingAt: number | null }

/** The graph library swaps the ids in a link for the node objects once it has laid them out. */
export type LiveLink = {
  key: string
  source: string | LiveNode
  target: string | LiveNode
  shared: number
  weight?: number
  pairs?: number
  rank?: number
  /** How visible the line is at the current zoom, 0 to 1, eased towards `lodTo`. Absent means fully visible. */
  lod?: number
  lodTo?: number
  appearedAt: number
  leavingAt: number | null
} & Highlight

export type LiveGraph = { nodes: LiveNode[]; links: LiveLink[] }

/**
 * For each node, the nodes it is joined to and the links that touch it, worked out once per graph so that a hover
 * reads only the hovered node's own links instead of scanning all of them.
 */
export function buildAdjacency<L extends { source: string | { id: string }; target: string | { id: string } }>(
  links: readonly L[],
): { neighbours: Map<string, Set<string>>; incident: Map<string, L[]> } {
  const neighbours = new Map<string, Set<string>>()
  const incident = new Map<string, L[]>()
  const touch = (from: string, to: string, link: L) => {
    let set = neighbours.get(from)
    if (!set) neighbours.set(from, (set = new Set()))
    set.add(to)
    let list = incident.get(from)
    if (!list) incident.set(from, (list = []))
    list.push(link)
  }
  for (const link of links) {
    const source = typeof link.source === "string" ? link.source : link.source.id
    const target = typeof link.target === "string" ? link.target : link.target.id
    touch(source, target, link)
    touch(target, source, link)
  }
  return { neighbours, incident }
}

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
  // The ends of every link are the node objects themselves, never ids. d3's link force resolves ids against the
  // node list when the data changes and throws "node not found" for one that is gone, and a link whose end is
  // turned back into a string after the force has taken it breaks the next tick ("Cannot create property 'vx'
  // on string"). With objects there is nothing to look up, and a link without both of its ends is simply left out.
  const liveById = new Map(nodes.map((node) => [node.id, node]))

  const beforeLinks = new Map(previous.links.map((link) => [link.key, link]))
  const wantedKeys = new Set<string>()
  const links: LiveLink[] = []
  for (const link of wanted.links) {
    const source = liveById.get(link.source)
    const target = liveById.get(link.target)
    if (!source || !target) continue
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
      existing.weight = link.weight
      existing.pairs = link.pairs
      existing.rank = link.rank
      existing.source = source
      existing.target = target
      links.push(existing)
    } else {
      changed = true
      links.push({
        key,
        source,
        target,
        shared: link.shared,
        weight: link.weight,
        pairs: link.pairs,
        rank: link.rank,
        appearedAt: now,
        leavingAt: null,
      })
    }
  }
  for (const link of previous.links) {
    if (wantedKeys.has(link.key)) continue
    const since = link.leavingAt ?? now
    if (link.leavingAt === null) {
      link.leavingAt = now
      changed = true
    }
    const source = liveById.get(endId(link.source))
    const target = liveById.get(endId(link.target))
    if (now - since >= FADE_MS || !source || !target) {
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
