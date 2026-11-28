import { describe, expect, it } from "vitest"
import {
  FADE_MS,
  KAIZEN_TAGS,
  buildLayerGraph,
  collideRadius,
  columnLegend,
  fadeOf,
  groupsOfTag,
  isKaizenTag,
  reconcileGraph,
  withoutDangling,
  type GraphCard,
  type LiveGraph,
} from "@/lib/tag-graph"

import {
  HALO_GAP,
  NODE_GAP,
  buildClusterView,
  clusterNodeId,
  createHaloForce,
  customGroupOf,
  planClusters,
  type CustomGroup,
  type HaloNode,
} from "@/lib/graph-clusters"
import {
  DEFAULT_SETTINGS,
  effectiveGroups,
  removeCustomGroup,
  sanitizeSettings,
  subgroupsLocked,
  upsertCustomGroup,
} from "@/lib/graph-settings-model"

const card = (id: string, hashtags: string[], columnId?: string): GraphCard => ({
  id,
  title: `Card ${id}`,
  hashtags,
  ...(columnId ? { columnId } : {}),
})

const cards: GraphCard[] = [
  card("a", ["Must", "разработка"], "today"),
  card("b", ["must", "разработка"], "week"),
  card("c", ["goals"], "week"),
  card("d", ["ai"]),
  card("e", []),
]

const on = { kaizen: true, auxiliary: false, service: true } as const

describe("KAIZEN_TAGS", () => {
  it("matches case-insensitively and ignores a leading #", () => {
    expect(isKaizenTag("Must")).toBe(true)
    expect(isKaizenTag("#GOALS")).toBe(true)
    expect(isKaizenTag("Flow")).toBe(true)
    expect(isKaizenTag("разработка")).toBe(false)
  })

  it("is the union of the groups, once per tag", () => {
    expect(new Set(KAIZEN_TAGS).size).toBe(KAIZEN_TAGS.length)
    expect(KAIZEN_TAGS).toEqual(expect.arrayContaining(["need", "work", "mission", "good-at", "project-goal"]))
  })

  it("lets a tag sit in several groups", () => {
    expect(groupsOfTag("Need")).toEqual(["planning", "ikigai"])
    expect(groupsOfTag("work")).toEqual(["planning", "ikigai"])
    expect(groupsOfTag("разработка")).toEqual([])
  })
})

describe("service tags and groups", () => {
  const off = { kaizen: true, auxiliary: false, service: false } as const

  it("shows a service tag that sits in an enabled group, with default settings", () => {
    const graph = buildLayerGraph(cards, { kaizen: true, auxiliary: false, mode: "hub" })
    expect(graph.nodes.filter((node) => node.kind === "tag").map((node) => node.id).sort()).toEqual(["tag:goals", "tag:must"])
  })

  it("hides a service tag whose groups are all off, until the service switch is on", () => {
    const planningOff = { groups: { planning: false } } as const
    expect(buildLayerGraph(cards, { ...off, ...planningOff, mode: "direct" }).nodes).toEqual([])
    expect(buildLayerGraph(cards, { ...on, ...planningOff, mode: "direct" }).nodes.map((node) => node.id)).toEqual(["a", "b"])
  })

  it("keeps a tag shared by two groups while one of them is on", () => {
    const shared = [card("x", ["need"]), card("y", ["need"])]
    expect(buildLayerGraph(shared, { ...off, mode: "direct", groups: { planning: false } }).links).toHaveLength(1)
    expect(buildLayerGraph(shared, { ...off, mode: "direct", groups: { planning: false, ikigai: false } }).links).toEqual([])
  })
})

describe("tag matching with default settings", () => {
  const defaults = { kaizen: true, auxiliary: false, mode: "hub" } as const
  const sample = [
    card("w", ["#Want"]),
    card("d", ["Dreams", "health"]),
    card("m", [" must "]),
    card("dash", ["Life_Goal"]),
    card("lat", ["wаnt"]),
    card("plain", ["ai"]),
  ]

  it("shows every card that has a tag from an enabled group, and a hub for each tag", () => {
    const graph = buildLayerGraph(sample, defaults)
    expect(graph.nodes.filter((node) => node.kind === "card").map((node) => node.id)).toEqual(["w", "d", "m", "dash", "lat"])
    const hubs = graph.nodes.filter((node) => node.kind === "tag").map((node) => node.id)
    expect(hubs).toEqual(expect.arrayContaining(["tag:want", "tag:dreams", "tag:health", "tag:must", "tag:life-goal"]))
  })

  it("reads a Latin word typed with a Cyrillic lookalike as the same tag", () => {
    const graph = buildLayerGraph(sample, defaults)
    expect(graph.nodes.find((node) => node.id === "tag:want")!.degree).toBe(2)
  })

  it("treats dash, underscore and space as the same separator", () => {
    expect(isKaizenTag("life goal")).toBe(true)
    expect(isKaizenTag("LIFE_GOAL")).toBe(true)
  })

  it("never leaves a link to a node that was filtered out", () => {
    const options = [
      { ...defaults, filters: new Set(["mission"] as const) },
      { ...defaults, groups: { planning: false } },
      { ...defaults, mode: "direct" as const, filters: new Set(["project"] as const) },
      { ...defaults, auxiliary: true, groups: { planning: false, ikigai: false, mission: false } },
    ]
    for (const option of options) {
      const graph = buildLayerGraph(sample, option)
      const ids = new Set(graph.nodes.map((node) => node.id))
      for (const link of graph.links) {
        expect(ids.has(link.source as string)).toBe(true)
        expect(ids.has(link.target as string)).toBe(true)
      }
    }
  })

  it("drops links to missing nodes and repeated nodes", () => {
    const result = withoutDangling(
      [{ id: "a" }, { id: "a" }, { id: "b" }],
      [
        { source: "a", target: "b" },
        { source: "a", target: "gone" },
        { source: { id: "b" }, target: "b" },
      ],
    )
    expect(result.nodes).toHaveLength(2)
    expect(result.links).toEqual([{ source: "a", target: "b" }])
  })
})

describe("default filters", () => {
  const filterCards = [card("p", ["project-goal"]), card("m", ["mission", "work"]), card("o", ["goals"])]

  it("keeps a card that matches any selected filter", () => {
    const graph = buildLayerGraph(filterCards, { ...on, mode: "direct", filters: new Set(["project", "mission"]) })
    expect(graph.nodes.map((node) => node.id)).toEqual(["p", "m"])
  })

  it("shows every card when no filter is selected", () => {
    const graph = buildLayerGraph(filterCards, { ...on, mode: "direct", filters: new Set() })
    expect(graph.nodes).toHaveLength(3)
  })
})

describe("buildLayerGraph in hub mode", () => {
  it("joins cards to tag hubs only, never card to card", () => {
    const graph = buildLayerGraph(cards, { ...on, mode: "hub" })
    const hubIds = new Set(graph.nodes.filter((node) => node.kind === "tag").map((node) => node.id))
    expect(hubIds).toEqual(new Set(["tag:must", "tag:goals"]))
    expect(graph.links).toHaveLength(3)
    for (const link of graph.links) {
      expect(hubIds.has(link.target)).toBe(true)
      expect(hubIds.has(link.source)).toBe(false)
    }
  })

  it("labels hubs with the tag and counts the cards that use it", () => {
    const graph = buildLayerGraph(cards, { ...on, mode: "hub" })
    const must = graph.nodes.find((node) => node.id === "tag:must")!
    expect(must.title).toBe("#Must")
    expect(must.degree).toBe(2)
  })

  it("drops cards that have no visible tag", () => {
    const graph = buildLayerGraph(cards, { ...on, mode: "hub" })
    const ids = graph.nodes.filter((node) => node.kind === "card").map((node) => node.id)
    expect(ids).toEqual(["a", "b", "c"])
  })

  it("brings a card back when the layer that carries its tag is on", () => {
    const graph = buildLayerGraph(cards, { ...on, auxiliary: true, mode: "hub" })
    expect(graph.nodes.filter((node) => node.kind === "card").map((node) => node.id)).toEqual(["a", "b", "c", "d"])
  })

  it("adds topic hubs and links when the auxiliary layer is on", () => {
    const graph = buildLayerGraph(cards, { ...on, auxiliary: true, mode: "hub" })
    expect(graph.nodes.filter((node) => node.kind === "tag")).toHaveLength(4)
    expect(graph.links).toHaveLength(6)
  })
})

describe("buildLayerGraph in direct mode", () => {
  it("makes one link per pair of cards, whatever number of tags they share", () => {
    const graph = buildLayerGraph(cards, { ...on, auxiliary: true, mode: "direct" })
    expect(graph.nodes.every((node) => node.kind === "card")).toBe(true)
    expect(graph.links).toHaveLength(1)
    expect(graph.links[0]).toMatchObject({ source: "a", target: "b", shared: 2 })
  })

  it("leaves out auxiliary tags when that layer is off", () => {
    const graph = buildLayerGraph(cards, { ...on, mode: "direct" })
    expect(graph.links).toEqual([{ source: "a", target: "b", shared: 1 }])
  })

  it("leaves out Kaizen tags when only the auxiliary layer is on", () => {
    const graph = buildLayerGraph(cards, { kaizen: false, auxiliary: true, mode: "direct" })
    expect(graph.links).toEqual([{ source: "a", target: "b", shared: 1 }])
    expect(graph.nodes.map((node) => node.id)).toEqual(["a", "b", "d"])
    expect(graph.nodes.find((node) => node.id === "a")!.tags).toEqual(["разработка"])
  })

  it("has nothing to draw when both layers are off", () => {
    expect(buildLayerGraph(cards, { kaizen: false, auxiliary: false, mode: "hub" })).toEqual({ nodes: [], links: [] })
  })

  it("carries each card's column", () => {
    const graph = buildLayerGraph(cards, { ...on, auxiliary: true, mode: "direct" })
    expect(graph.nodes.find((node) => node.id === "a")!.columnId).toBe("today")
    expect(graph.nodes.find((node) => node.id === "d")!.columnId).toBeNull()
  })
})

describe("collideRadius", () => {
  it("leaves hubs more room than cards, and room for the label", () => {
    const hub = { kind: "tag", degree: 4, title: "#obligations" } as const
    const small = { kind: "card", degree: 0, title: "x" } as const
    expect(collideRadius(hub, true)).toBeGreaterThan(collideRadius(small, true))
    expect(collideRadius(small, false)).toBeGreaterThanOrEqual(13)
  })
})

describe("columnLegend", () => {
  it("lists each column once with its own color", () => {
    const legend = columnLegend({
      day: [
        { id: "today", name: "Today" },
        { id: "week", name: "Week" },
      ],
      month: [{ id: "week", name: "Week" }],
    })
    expect(legend.map((entry) => entry.id)).toEqual(["today", "week"])
    expect(new Set(legend.map((entry) => entry.color)).size).toBe(2)
  })
})

describe("reconcileGraph", () => {
  const empty: LiveGraph = { nodes: [], links: [] }

  it("keeps the position of nodes that stay and starts new ones beside their neighbours", () => {
    const first = reconcileGraph(empty, buildLayerGraph(cards, { ...on, mode: "hub" }), 0)
    const a = first.nodes.find((node) => node.id === "a")!
    a.x = 400
    a.y = 300
    const second = reconcileGraph(
      { nodes: first.nodes, links: first.links },
      buildLayerGraph(cards, { kaizen: true, auxiliary: true, mode: "hub" }),
      1000,
      new Map(),
      () => 0.5,
    )
    const stay = second.nodes.find((node) => node.id === "a")!
    expect(stay).toBe(a)
    expect(stay.x).toBe(400)
    const fresh = second.nodes.find((node) => node.id === "tag:разработка")!
    expect(fresh.x).toBeDefined()
    expect(fresh.y).toBeDefined()
    expect(second.changed).toBe(true)
  })

  it("fades nodes and links out before dropping them", () => {
    const first = reconcileGraph(empty, buildLayerGraph(cards, { kaizen: true, auxiliary: true, mode: "hub" }), 0)
    const only = buildLayerGraph(cards, { ...on, mode: "hub" })
    const during = reconcileGraph({ nodes: first.nodes, links: first.links }, only, 1000)
    const leaving = during.nodes.find((node) => node.id === "tag:разработка")!
    expect(leaving.leavingAt).toBe(1000)
    expect(during.fading).toBe(true)
    expect(fadeOf(leaving, 1000 + FADE_MS / 2)).toBeCloseTo(0.5)
    const after = reconcileGraph({ nodes: during.nodes, links: during.links }, only, 1000 + FADE_MS + 1)
    expect(after.nodes.some((node) => node.id === "tag:разработка")).toBe(false)
    expect(after.links.every((link) => link.leavingAt === null)).toBe(true)
    expect(after.fading).toBe(false)
  })

  it("fades new nodes in", () => {
    const first = reconcileGraph(empty, buildLayerGraph(cards, { ...on, mode: "hub" }), 500)
    const node = first.nodes[0]!
    expect(fadeOf(node, 500)).toBe(0)
    expect(fadeOf(node, 500 + FADE_MS)).toBe(1)
  })

  it("joins links to the live node objects and never leaves an end as an id", () => {
    const first = reconcileGraph(empty, buildLayerGraph(cards, { kaizen: true, auxiliary: true, mode: "hub" }), 0)
    const only = buildLayerGraph(cards, { ...on, mode: "hub" })
    const during = reconcileGraph({ nodes: first.nodes, links: first.links }, only, 1000)
    const after = reconcileGraph({ nodes: during.nodes, links: during.links }, only, 1000 + FADE_MS + 1)
    for (const result of [first, during, after]) {
      const nodes = new Set<unknown>(result.nodes)
      expect(result.links.length).toBeGreaterThan(0)
      for (const link of result.links) {
        expect(typeof link.source).toBe("object")
        expect(typeof link.target).toBe("object")
        expect(nodes.has(link.source)).toBe(true)
        expect(nodes.has(link.target)).toBe(true)
      }
    }
  })

  it("does not report a change when nothing differs", () => {
    const wanted = buildLayerGraph(cards, { ...on, mode: "hub" })
    const first = reconcileGraph(empty, wanted, 0)
    const again = reconcileGraph({ nodes: first.nodes, links: first.links }, wanted, 50)
    expect(again.changed).toBe(false)
  })
})

/** Five topics of twelve cards each; every card carries four of its topic's five tags, a few also a bridge tag. */
function topicCards(): GraphCard[] {
  const list: GraphCard[] = []
  for (let topic = 0; topic < 5; topic++) {
    const tags = ["a", "b", "c", "d", "e"].map((letter) => `topic${topic}${letter}`)
    for (let index = 0; index < 12; index++) {
      const own = tags.filter((_, position) => position !== index % 5)
      const bridge = index % 6 === 0 ? [`topic${(topic + 1) % 5}a`] : []
      list.push(card(`t${topic}-${index}`, [...own, ...bridge]))
    }
  }
  list.push(card("loner", ["zzz-lonely"]))
  return list
}

const direct = { kaizen: false, auxiliary: true, service: false, mode: "direct" } as const
const topicGraph = () => buildLayerGraph(topicCards(), direct)

describe("clusters in direct mode", () => {
  it("finds the same clusters for the same input, however the cards are ordered", () => {
    const first = planClusters(topicGraph())
    const again = planClusters(topicGraph())
    expect(again.clusters.map((cluster) => [cluster.id, cluster.members])).toEqual(
      first.clusters.map((cluster) => [cluster.id, cluster.members]),
    )
    const shuffled = planClusters(buildLayerGraph([...topicCards()].reverse(), direct))
    const membership = (plan: ReturnType<typeof planClusters>) =>
      plan.clusters.map((cluster) => cluster.members.join(",")).sort()
    expect(membership(shuffled)).toEqual(membership(first))
  })

  it("splits the topics into clusters and leaves a lone card as a card", () => {
    const plan = planClusters(topicGraph())
    expect(plan.clusters.length).toBeGreaterThanOrEqual(5)
    expect(plan.clusterOf.has("loner")).toBe(false)
    for (const cluster of plan.clusters) expect(cluster.label).toMatch(/\u00b7 \d+$/)
  })

  it("never draws a card-to-card line with fewer shared tags than the threshold", () => {
    const base = topicGraph()
    const plan = planClusters(base)
    const everyCluster = new Set(plan.clusters.map((cluster) => cluster.id))
    for (const minShared of [1, 2, 3, 4, 6]) {
      const view = buildClusterView(base, plan, everyCluster, minShared)
      for (const link of view.graph.links) expect(link.shared).toBeGreaterThanOrEqual(minShared)
      expect(view.connections.total).toBe(base.links.length)
      expect(view.connections.shown).toBe(base.links.filter((link) => link.shared >= minShared).length)
    }
  })

  it("keeps cluster membership the same whatever the threshold", () => {
    const base = topicGraph()
    const plan = planClusters(base)
    const before = JSON.stringify(plan.clusters.map((cluster) => cluster.members))
    buildClusterView(base, plan, new Set(), 6)
    expect(JSON.stringify(plan.clusters.map((cluster) => cluster.members))).toBe(before)
  })

  it("aggregates the lines between clusters into one per pair of ends", () => {
    const base = topicGraph()
    const plan = planClusters(base)
    const view = buildClusterView(base, plan, new Set(), 1)
    const keys = view.graph.links.map((link) => [link.source, link.target].sort().join("|"))
    expect(new Set(keys).size).toBe(keys.length)
    const bubbles = new Set(plan.clusters.map((cluster) => clusterNodeId(cluster.id)))
    for (const link of view.graph.links) {
      const ends = [link.source, link.target].map((end) => (typeof end === "string" ? end : (end as { id: string }).id))
      if (ends.every((end) => bubbles.has(end))) expect(link.pairs).toBeGreaterThanOrEqual(1)
    }
  })

  it("replaces a collapsed cluster with one bubble and unfolds it into its cards", () => {
    const base = topicGraph()
    const plan = planClusters(base)
    const first = plan.clusters[0]!
    const folded = buildClusterView(base, plan, new Set(), 3).graph.nodes
    expect(folded.filter((node) => node.kind === "cluster")).toHaveLength(plan.clusters.length)
    expect(folded.some((node) => first.members.includes(node.id))).toBe(false)
    const open = buildClusterView(base, plan, new Set([first.id]), 3).graph.nodes
    expect(open.filter((node) => first.members.includes(node.id) && node.clusterId === first.id)).toHaveLength(first.members.length)
    expect(open.some((node) => node.id === clusterNodeId(first.id))).toBe(false)
  })
})

describe("halos", () => {
  const radiusOf = (node: HaloNode) => (node.id.startsWith("cluster:") ? 30 : 6)

  it("keep every non-member outside every halo, and every halo off every other halo, once settled", () => {
    const base = topicGraph()
    const plan = planClusters(base)
    const open = new Set(plan.clusters.slice(0, 3).map((cluster) => cluster.id))
    const view = buildClusterView(base, plan, open, 3).graph

    let seed = 7
    const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32)
    const nodes: HaloNode[] = view.nodes.map((node) => ({
      id: node.id,
      x: (random() - 0.5) * 500,
      y: (random() - 0.5) * 500,
      vx: 0,
      vy: 0,
      clusterId: node.clusterId ?? null,
    }))

    const force = createHaloForce(radiusOf)
    force.initialize(nodes)
    for (let tick = 0; tick < 120; tick++) {
      force(Math.max(0.05, 1 - tick / 120))
      for (const node of nodes) {
        node.x! += node.vx!
        node.y! += node.vy!
        node.vx! *= 0.6
        node.vy! *= 0.6
      }
    }
    force.project(60)

    const halos = [...force.measure().values()]
    expect(halos).toHaveLength(3)
    for (const halo of halos) {
      for (const node of nodes) {
        if (node.clusterId === halo.id) continue
        const distance = Math.hypot(node.x! - halo.x, node.y! - halo.y)
        expect(distance).toBeGreaterThanOrEqual(halo.r + radiusOf(node) + NODE_GAP - 0.5)
      }
    }
    for (let first = 0; first < halos.length; first++) {
      for (let second = first + 1; second < halos.length; second++) {
        const a = halos[first]!
        const b = halos[second]!
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(a.r + b.r + HALO_GAP - 0.5)
      }
    }
  })

  it("pushes a node released inside a foreign halo back out", () => {
    const inside: HaloNode[] = [
      { id: "m1", x: -20, y: 0, clusterId: "c" },
      { id: "m2", x: 20, y: 0, clusterId: "c" },
      { id: "m3", x: 0, y: 20, clusterId: "c" },
      { id: "stranger", x: 1, y: 2, clusterId: null, vx: -3, vy: 0 },
    ]
    const force = createHaloForce(radiusOf)
    force.initialize(inside)
    force.project(20)
    const halo = force.measure().get("c")!
    const stranger = inside[3]!
    expect(Math.hypot(stranger.x! - halo.x, stranger.y! - halo.y)).toBeGreaterThanOrEqual(halo.r + 6 + NODE_GAP - 0.5)
  })
})

describe("custom groups", () => {
  const health: CustomGroup = { id: "g1", name: "Health", color: "#6fa8d6", tags: ["topic0a", "topic0b"] }

  it("holds exactly the visible cards that carry one of its tags", () => {
    const base = topicGraph()
    const plan = planClusters(base, [health])
    const cluster = plan.byId.get("custom:g1")!
    const wanted = topicCards()
      .filter((item) => (item.hashtags ?? []).some((tag) => health.tags.includes(tag.toLowerCase())))
      .map((item) => item.id)
      .sort()
    expect(cluster.members).toEqual(wanted)
    expect(cluster.custom).toBe(true)
    expect(plan.customCounts.get("g1")).toBe(wanted.length)
  })

  it("sends a card that matches several groups to the one with the most matching tags, ties to the first listed", () => {
    const wide: CustomGroup = { id: "g2", name: "Wide", color: "#e3a07a", tags: ["x", "y", "z"] }
    const narrow: CustomGroup = { id: "g3", name: "Narrow", color: "#a58bd6", tags: ["x"] }
    expect(customGroupOf(["x", "y"], [narrow, wide])?.id).toBe("g2")
    expect(customGroupOf(["x"], [narrow, wide])?.id).toBe("g3")
    expect(customGroupOf(["x"], [wide, narrow])?.id).toBe("g2")
    expect(customGroupOf(["nothing"], [wide, narrow])).toBeNull()
  })

  it("runs automatic clustering only on the cards left over", () => {
    const plan = planClusters(topicGraph(), [health])
    const taken = new Set(plan.byId.get("custom:g1")!.members)
    for (const cluster of plan.clusters) {
      if (cluster.custom) continue
      for (const id of cluster.members) expect(taken.has(id)).toBe(false)
    }
  })

  it("returns its cards to automatic clustering when it is deleted", () => {
    const base = topicGraph()
    const withGroup = planClusters(base, [health])
    const members = withGroup.byId.get("custom:g1")!.members
    const groups = removeCustomGroup(upsertCustomGroup([], health), "g1")
    expect(groups).toEqual([])
    const without = planClusters(base, groups)
    expect(without.byId.has("custom:g1")).toBe(false)
    expect(without.clusters.every((cluster) => !cluster.custom)).toBe(true)
    const placed = members.filter((id) => without.clusterOf.has(id))
    expect(placed.length).toBeGreaterThan(0)
    for (const id of placed) expect(without.clusterOf.get(id)!.startsWith("auto:")).toBe(true)
  })

  it("never changes a card", () => {
    const before = JSON.stringify(topicCards())
    planClusters(topicGraph(), [health])
    expect(JSON.stringify(topicCards())).toBe(before)
  })
})

describe("Kaizen subgroups follow the Kaizen tags layer", () => {
  const mixed = { ...DEFAULT_SETTINGS, groups: { planning: true, ikigai: false, mission: true } }

  it("turns every subgroup off while the layer is off, and back to what each was when it is on again", () => {
    const off = { ...mixed, kaizen: false }
    expect(Object.values(effectiveGroups(off)).every((value) => value === false)).toBe(true)
    expect(subgroupsLocked(off)).toBe(true)
    expect(effectiveGroups({ ...off, kaizen: true })).toEqual(mixed.groups)
    expect(subgroupsLocked({ ...off, kaizen: true })).toBe(false)
  })

  it("keeps the remembered choices through a save and a load", () => {
    const saved = JSON.parse(JSON.stringify({ ...mixed, kaizen: false }))
    const loaded = sanitizeSettings(saved)
    expect(loaded.groups).toEqual(mixed.groups)
    expect(effectiveGroups({ ...loaded, kaizen: true })).toEqual(mixed.groups)
  })

  it("shows no Kaizen subgroup tag on the graph while the layer is off", () => {
    const kaizenCards = [card("k1", ["must", "goals"]), card("k2", ["must", "need"]), card("k3", ["must", "goals"])]
    const off = { ...mixed, kaizen: false }
    const graph = buildLayerGraph(kaizenCards, {
      kaizen: off.kaizen,
      auxiliary: false,
      service: true,
      mode: "direct",
      groups: effectiveGroups(off),
    })
    expect(graph.links).toEqual([])
  })
})
