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
