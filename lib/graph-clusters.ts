import {
  clusterRadius,
  displayColor,
  tagKey,
  type ClusterInfo,
  type GraphLink,
  type LayerGraph,
  type LayerNode,
  type LayerOptions,
} from "@/lib/tag-graph"

/**
 * Direct mode groups cards into clusters. A "cluster" is a bubble of cards found automatically (Louvain on the
 * shared-tag graph) or a "custom group" the user made from a set of tags. Neither is a Kaizen subgroup: those are
 * the fixed tag sets (Kaizen planning, Ikigai, Mission markers) of the "Kaizen tags" layer.
 */

/** A community smaller than this stays as plain card nodes. */
export const MIN_AUTO_CLUSTER = 3
/** Fixed, so the same cards always fall into the same clusters. */
export const CLUSTER_SEED = 20240611
export const CLUSTER_PREFIX = "cluster:"
export const MIN_SHARED_RANGE = { min: 1, max: 6, fallback: 3 } as const

/** A user-made, named tag set. `tags` are tag keys (see tagKey), never "#"-prefixed. */
export type CustomGroup = { id: string; name: string; color: string; tags: string[] }

export type Cluster = {
  /** "auto:<first member id>" or "custom:<group id>". Stable while the same cards stay together. */
  id: string
  custom: boolean
  groupId: string | null
  name: string | null
  /** What the bubble says: "#health #sport · 14", or the custom group's name and count. */
  label: string
  color: string
  /** Card ids, sorted. */
  members: string[]
}

export type ClusterPlan = {
  clusters: Cluster[]
  byId: Map<string, Cluster>
  /** Card id to the id of the cluster it belongs to. A card in no cluster is absent. */
  clusterOf: Map<string, string>
  /** How many visible cards each custom group holds, by group id. */
  customCounts: Map<string, number>
}

export const EMPTY_PLAN: ClusterPlan = { clusters: [], byId: new Map(), clusterOf: new Map(), customCounts: new Map() }

export const clusterNodeId = (clusterId: string) => `${CLUSTER_PREFIX}${clusterId}`

export const clampMinShared = (value: unknown): number => {
  const number = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : MIN_SHARED_RANGE.fallback
  return Math.min(MIN_SHARED_RANGE.max, Math.max(MIN_SHARED_RANGE.min, number))
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function shuffled(size: number, random: () => number): number[] {
  const order = Array.from({ length: size }, (_, index) => index)
  for (let index = size - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1))
    ;[order[index], order[other]] = [order[other]!, order[index]!]
  }
  return order
}

function localMoving(
  adjacency: Map<number, number>[],
  loops: number[],
  size: number,
  random: () => number,
): { community: number[]; improved: boolean } {
  const degree = adjacency.map((neighbours, index) => {
    let sum = 2 * loops[index]!
    for (const weight of neighbours.values()) sum += weight
    return sum
  })
  const twiceTotal = degree.reduce((sum, value) => sum + value, 0)
  const community = Array.from({ length: size }, (_, index) => index)
  if (twiceTotal === 0) return { community, improved: false }

  const total = degree.slice()
  const order = shuffled(size, random)
  let improved = false
  for (let pass = 0; pass < 50; pass++) {
    let moved = false
    for (const node of order) {
      const own = community[node]!
      const toCommunity = new Map<number, number>()
      for (const [other, weight] of adjacency[node]!) {
        const target = community[other]!
        toCommunity.set(target, (toCommunity.get(target) ?? 0) + weight)
      }
      total[own]! -= degree[node]!
      let best = own
      let bestGain = (toCommunity.get(own) ?? 0) - (total[own]! * degree[node]!) / twiceTotal
      for (const [target, weight] of toCommunity) {
        if (target === own) continue
        const gain = weight - (total[target]! * degree[node]!) / twiceTotal
        if (gain > bestGain + 1e-12) {
          best = target
          bestGain = gain
        }
      }
      total[best]! += degree[node]!
      if (best !== own) {
        community[node] = best
        moved = true
        improved = true
      }
    }
    if (!moved) break
  }
  return { community, improved }
}

/**
 * Louvain community detection on a weighted, undirected graph. The same ids and edges always give the same
 * answer: nodes are taken in sorted order and the visiting order comes from a fixed seed. Communities are numbered
 * by their first node in sorted id order.
 */
export function louvain(
  ids: readonly string[],
  edges: readonly { a: string; b: string; w: number }[],
  seed: number = CLUSTER_SEED,
): Map<string, number> {
  const sorted = [...new Set(ids)].sort()
  const index = new Map(sorted.map((id, position) => [id, position]))
  const count = sorted.length
  let adjacency: Map<number, number>[] = Array.from({ length: count }, () => new Map())
  let loops: number[] = new Array<number>(count).fill(0)
  for (const { a, b, w } of edges) {
    const first = index.get(a)
    const second = index.get(b)
    if (first === undefined || second === undefined || first === second || !(w > 0)) continue
    adjacency[first]!.set(second, (adjacency[first]!.get(second) ?? 0) + w)
    adjacency[second]!.set(first, (adjacency[second]!.get(first) ?? 0) + w)
  }

  const random = mulberry32(seed)
  let membership = sorted.map((_, position) => position)
  let size = count
  for (let level = 0; level < 20 && size > 1; level++) {
    const { community, improved } = localMoving(adjacency, loops, size, random)
    if (!improved) break
    const renumber = new Map<number, number>()
    for (let node = 0; node < size; node++) {
      if (!renumber.has(community[node]!)) renumber.set(community[node]!, renumber.size)
    }
    membership = membership.map((node) => renumber.get(community[node]!)!)
    const nextSize = renumber.size
    const nextAdjacency: Map<number, number>[] = Array.from({ length: nextSize }, () => new Map())
    const nextLoops = new Array<number>(nextSize).fill(0)
    for (let node = 0; node < size; node++) {
      const from = renumber.get(community[node]!)!
      nextLoops[from]! += loops[node]!
      for (const [other, weight] of adjacency[node]!) {
        const to = renumber.get(community[other]!)!
        if (from === to) {
          if (node < other) nextLoops[from]! += weight
        } else nextAdjacency[from]!.set(to, (nextAdjacency[from]!.get(to) ?? 0) + weight)
      }
    }
    adjacency = nextAdjacency
    loops = nextLoops
    size = nextSize
  }

  const result = new Map<string, number>()
  const order = new Map<number, number>()
  sorted.forEach((id, position) => {
    const raw = membership[position]!
    if (!order.has(raw)) order.set(raw, order.size)
    result.set(id, order.get(raw)!)
  })
  return result
}

/** The custom group a card goes to: the one with the most of the card's tags; a tie goes to the group listed first. */
export function customGroupOf(tags: readonly string[], groups: readonly CustomGroup[]): CustomGroup | null {
  if (groups.length === 0 || tags.length === 0) return null
  const keys = new Set(tags.map(tagKey))
  let best: CustomGroup | null = null
  let bestCount = 0
  for (const group of groups) {
    let matches = 0
    for (const tag of new Set(group.tags.map(tagKey))) if (keys.has(tag)) matches += 1
    if (matches > bestCount) {
      best = group
      bestCount = matches
    }
  }
  return best
}

type TagTally = { tag: string; key: string; count: number }

function tallyTags(members: readonly LayerNode[]): TagTally[] {
  const tally = new Map<string, TagTally>()
  for (const member of members) {
    for (const tag of member.tags) {
      const key = tagKey(tag)
      const entry = tally.get(key)
      if (entry) entry.count += 1
      else tally.set(key, { tag, key, count: 1 })
    }
  }
  return [...tally.values()].sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
}

/** "#health #sport · 14": its most common shared tags (up to three), then how many cards. */
function autoLabel(top: readonly TagTally[], count: number): string {
  const shared = top.filter((entry) => entry.count >= 2).slice(0, 3)
  const shown = shared.length > 0 ? shared : top.slice(0, 1)
  const tags = shown.map((entry) => `#${entry.tag}`).join(" ")
  return tags ? `${tags} \u00b7 ${count}` : String(count)
}

/**
 * Splits the cards of a direct-mode graph into custom groups and automatic clusters. Custom groups come first:
 * every card with at least one of a group's tags goes to the group that matches most of its tags. Louvain then
 * runs on the remaining cards only, over every pair that shares at least one tag, weighted by the shared count.
 * A community of fewer than MIN_AUTO_CLUSTER cards is left as plain cards.
 */
export function planClusters(
  graph: LayerGraph,
  custom: readonly CustomGroup[] = [],
  groups?: LayerOptions["groups"],
): ClusterPlan {
  const cards = graph.nodes.filter((node) => node.kind === "card")
  if (cards.length === 0) return EMPTY_PLAN

  const clusters: Cluster[] = []
  const clusterOf = new Map<string, string>()
  const customCounts = new Map<string, number>(custom.map((group) => [group.id, 0]))

  const membersOfGroup = new Map<string, LayerNode[]>()
  const rest: LayerNode[] = []
  for (const card of cards) {
    const group = customGroupOf(card.tags, custom)
    if (!group) {
      rest.push(card)
      continue
    }
    const list = membersOfGroup.get(group.id)
    if (list) list.push(card)
    else membersOfGroup.set(group.id, [card])
  }
  for (const group of custom) {
    const members = membersOfGroup.get(group.id)
    customCounts.set(group.id, members?.length ?? 0)
    if (!members || members.length === 0) continue
    const id = `custom:${group.id}`
    const ids = members.map((member) => member.id).sort()
    for (const member of ids) clusterOf.set(member, id)
    clusters.push({
      id,
      custom: true,
      groupId: group.id,
      name: group.name,
      label: `${group.name} \u00b7 ${ids.length}`,
      color: group.color,
      members: ids,
    })
  }

  const restIds = new Set(rest.map((card) => card.id))
  const edges = graph.links
    .filter((link) => restIds.has(link.source) && restIds.has(link.target))
    .map((link) => ({ a: link.source, b: link.target, w: link.shared }))
  const community = louvain([...restIds], edges)
  const byCommunity = new Map<number, LayerNode[]>()
  for (const card of rest) {
    const key = community.get(card.id)
    if (key === undefined) continue
    const list = byCommunity.get(key)
    if (list) list.push(card)
    else byCommunity.set(key, [card])
  }
  const automatic: Cluster[] = []
  for (const members of byCommunity.values()) {
    if (members.length < MIN_AUTO_CLUSTER) continue
    const ids = members.map((member) => member.id).sort()
    const top = tallyTags(members)
    const dominant = top[0]
    automatic.push({
      id: `auto:${ids[0]}`,
      custom: false,
      groupId: null,
      name: null,
      label: autoLabel(top, ids.length),
      color: dominant ? displayColor(dominant.tag, groups) : "#b89f7a",
      members: ids,
    })
  }
  automatic.sort((a, b) => b.members.length - a.members.length || a.id.localeCompare(b.id))
  for (const cluster of automatic) {
    for (const member of cluster.members) clusterOf.set(member, cluster.id)
    clusters.push(cluster)
  }
  return { clusters, byId: new Map(clusters.map((cluster) => [cluster.id, cluster])), clusterOf, customCounts }
}

export type ClusterView = {
  graph: LayerGraph
  /** Card pairs sharing at least the threshold, and every card pair that shares anything. */
  connections: { shown: number; total: number }
}

const infoOf = (cluster: Cluster): ClusterInfo => ({
  id: cluster.id,
  custom: cluster.custom,
  groupId: cluster.groupId,
  name: cluster.name,
})

/**
 * What the canvas draws in direct mode. A collapsed cluster is one bubble; an expanded one is its cards (each
 * tagged with its cluster, so the halo and the layout know them). A line between two cards is kept only when they
 * share at least `minShared` tags. A line that touches a bubble is aggregated: one per pair of ends, kept when at
 * least one card pair behind it passes the threshold, with the average shared count of those pairs as its width.
 * The threshold only hides lines; it never changes who belongs to a cluster.
 */
export function buildClusterView(
  base: LayerGraph,
  plan: ClusterPlan,
  expanded: ReadonlySet<string>,
  minShared: number,
): ClusterView {
  const threshold = clampMinShared(minShared)
  const collapsed = (clusterId: string | undefined) => (clusterId !== undefined && !expanded.has(clusterId) ? clusterId : null)

  const nodes: LayerNode[] = []
  for (const node of base.nodes) {
    if (node.kind !== "card") {
      nodes.push(node)
      continue
    }
    const clusterId = plan.clusterOf.get(node.id)
    if (collapsed(clusterId)) continue
    nodes.push({ ...node, clusterId: clusterId ?? null })
  }
  for (const cluster of plan.clusters) {
    if (!collapsed(cluster.id)) continue
    nodes.push({
      id: clusterNodeId(cluster.id),
      kind: "cluster",
      title: cluster.label,
      tags: [],
      color: cluster.color,
      degree: cluster.members.length,
      clusterId: null,
      cluster: infoOf(cluster),
      columnId: null,
      kaizen: false,
      sphere: null,
    })
  }

  const endOf = (cardId: string): string => {
    const clusterId = collapsed(plan.clusterOf.get(cardId))
    return clusterId ? clusterNodeId(clusterId) : cardId
  }
  const direct: GraphLink[] = []
  const grouped = new Map<string, { source: string; target: string; total: number; pairs: number }>()
  let shown = 0
  for (const link of base.links) {
    if (link.shared < threshold) continue
    shown += 1
    const source = endOf(link.source)
    const target = endOf(link.target)
    if (source === target) continue
    if (!source.startsWith(CLUSTER_PREFIX) && !target.startsWith(CLUSTER_PREFIX)) {
      direct.push({ source, target, shared: link.shared, weight: link.shared, pairs: 1 })
      continue
    }
    const [from, to] = source < target ? [source, target] : [target, source]
    const key = `${from}|${to}`
    const entry = grouped.get(key)
    if (entry) {
      entry.total += link.shared
      entry.pairs += 1
    } else grouped.set(key, { source: from, target: to, total: link.shared, pairs: 1 })
  }
  const links: GraphLink[] = [
    ...direct,
    ...[...grouped.values()].map(
      (entry): GraphLink => ({
        source: entry.source,
        target: entry.target,
        shared: entry.total / entry.pairs,
        weight: entry.total,
        pairs: entry.pairs,
      }),
    ),
  ]
  return { graph: { nodes, links: rankLinks(links) }, connections: { shown, total: base.links.length } }
}

/** Gives each line its place by strength: 0 for the strongest, up to just under 1. Equal lines share a place. */
export function rankLinks(links: GraphLink[]): GraphLink[] {
  const weights = links.map((link) => link.weight ?? link.shared).sort((a, b) => b - a)
  const first = new Map<number, number>()
  weights.forEach((weight, position) => {
    if (!first.has(weight)) first.set(weight, position)
  })
  return links.map((link) => ({ ...link, rank: (first.get(link.weight ?? link.shared) ?? 0) / Math.max(1, links.length) }))
}

/** Fewer lines than this are all drawn at any zoom: there is nothing to thin out. */
export const LOD_MIN_LINKS = 30
export const LOD_ZOOM_LOW = 0.8
export const LOD_ZOOM_FULL = 2
export const LOD_TOP_SHARE = 0.1

/** Share of the lines, strongest first, drawn at this zoom: the top 10% up to 0.8, everything from 2 on. */
export function lodShare(zoom: number): number {
  if (zoom <= LOD_ZOOM_LOW) return LOD_TOP_SHARE
  if (zoom >= LOD_ZOOM_FULL) return 1
  return LOD_TOP_SHARE + ((1 - LOD_TOP_SHARE) * (zoom - LOD_ZOOM_LOW)) / (LOD_ZOOM_FULL - LOD_ZOOM_LOW)
}

/** 1 when a line is drawn at this zoom, 0 when it is faded out. */
export function lodTarget(rank: number | undefined, zoom: number, linkCount: number): 0 | 1 {
  if (linkCount <= LOD_MIN_LINKS || rank === undefined) return 1
  return rank < lodShare(zoom) ? 1 : 0
}

export type HaloNode = {
  id: string
  x?: number
  y?: number
  vx?: number
  vy?: number
  fx?: number | null
  fy?: number | null
  clusterId?: string | null
  leavingAt?: number | null
}

export type Halo = { id: string; x: number; y: number; r: number; members: HaloNode[] }

export const HALO_PAD = 16
export const HALO_GAP = 10
export const NODE_GAP = 6

/** Where a cluster's cards like to sit: a disc whose area grows with the card count. */
export const preferredSpread = (count: number): number => 20 + 15 * Math.sqrt(count)

const pinned = (node: HaloNode) => node.fx != null || node.fy != null
const live = (node: HaloNode) => node.x !== undefined && node.y !== undefined && node.leavingAt == null

/**
 * A d3 force that gives every expanded cluster a halo and treats it as a hard boundary. The halo is the circle
 * around the cluster's cards (their mean position, the farthest card plus its radius plus padding). Each tick the
 * cards are drawn together, every node that is not a member is pushed out to the halo radius plus its own radius
 * plus a gap, and two halos that touch are moved apart. `project()` repeats the push and can be called after the
 * simulation has moved the nodes, which makes the boundary exact.
 */
export function createHaloForce(radiusOf: (node: HaloNode) => number) {
  let nodes: HaloNode[] = []
  const halos = new Map<string, Halo>()

  function measure() {
    const groups = new Map<string, HaloNode[]>()
    for (const node of nodes) {
      if (!node.clusterId || !live(node)) continue
      const list = groups.get(node.clusterId)
      if (list) list.push(node)
      else groups.set(node.clusterId, [node])
    }
    for (const id of [...halos.keys()]) if (!groups.has(id)) halos.delete(id)
    for (const [id, members] of groups) {
      let x = 0
      let y = 0
      for (const member of members) {
        x += member.x!
        y += member.y!
      }
      x /= members.length
      y /= members.length
      let needed = 0
      for (const member of members) needed = Math.max(needed, Math.hypot(member.x! - x, member.y! - y) + radiusOf(member))
      needed += HALO_PAD
      const previous = halos.get(id)
      const r = previous ? Math.max(needed, previous.r + (needed - previous.r) * 0.12) : needed
      halos.set(id, { id, x, y, r, members })
    }
  }

  function shift(members: readonly HaloNode[], dx: number, dy: number) {
    for (const member of members) {
      if (pinned(member)) continue
      member.x! += dx
      member.y! += dy
    }
  }

  function project(passes = 10) {
    for (let pass = 0; pass < passes; pass++) {
      measure()
      let changed = false
      const list = [...halos.values()]
      for (let first = 0; first < list.length; first++) {
        for (let second = first + 1; second < list.length; second++) {
          const a = list[first]!
          const b = list[second]!
          let dx = b.x - a.x
          let dy = b.y - a.y
          let distance = Math.hypot(dx, dy)
          const wanted = a.r + b.r + HALO_GAP
          if (distance >= wanted - 1e-6) continue
          if (distance < 1e-6) {
            dx = 1
            dy = 0
            distance = 1
          }
          const push = (wanted - distance) / 2 + 0.01
          shift(a.members, (-dx / distance) * push, (-dy / distance) * push)
          shift(b.members, (dx / distance) * push, (dy / distance) * push)
          changed = true
          a.x -= (dx / distance) * push
          a.y -= (dy / distance) * push
          b.x += (dx / distance) * push
          b.y += (dy / distance) * push
        }
      }
      for (const halo of list) {
        for (const node of nodes) {
          if (node.clusterId === halo.id || !live(node) || pinned(node)) continue
          const wanted = halo.r + radiusOf(node) + NODE_GAP
          let dx = node.x! - halo.x
          let dy = node.y! - halo.y
          let distance = Math.hypot(dx, dy)
          if (distance >= wanted - 1e-6) continue
          if (distance < 1e-6) {
            const angle = (hash(node.id) % 360) * (Math.PI / 180)
            dx = Math.cos(angle)
            dy = Math.sin(angle)
            distance = 1
          }
          const ux = dx / distance
          const uy = dy / distance
          node.x = halo.x + ux * (wanted + 0.01)
          node.y = halo.y + uy * (wanted + 0.01)
          const inward = (node.vx ?? 0) * ux + (node.vy ?? 0) * uy
          if (inward < 0) {
            node.vx = (node.vx ?? 0) - inward * ux
            node.vy = (node.vy ?? 0) - inward * uy
          }
          changed = true
        }
      }
      if (!changed) break
    }
    measure()
  }

  function force(alpha: number) {
    measure()
    for (const halo of halos.values()) {
      const count = halo.members.length
      const spread = preferredSpread(count)
      for (const member of halo.members) {
        if (pinned(member)) continue
        const dx = member.x! - halo.x
        const dy = member.y! - halo.y
        const distance = Math.hypot(dx, dy) || 1
        const excess = Math.max(0, distance - spread)
        const pull = (0.02 + (excess / distance) * 0.35) * alpha
        member.vx = (member.vx ?? 0) - dx * pull
        member.vy = (member.vy ?? 0) - dy * pull
      }
    }
    project(4)
  }

  force.initialize = (given: HaloNode[]) => {
    nodes = given
  }
  force.project = project
  force.measure = () => {
    measure()
    return halos
  }
  force.halos = () => halos
  return force
}

function hash(text: string): number {
  let value = 0
  for (let index = 0; index < text.length; index++) value = (value * 31 + text.charCodeAt(index)) >>> 0
  return value
}

/** Bubble radius, re-exported so the painter and the layout agree. */
export { clusterRadius }
