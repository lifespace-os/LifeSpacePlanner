import { describe, expect, it } from "vitest"
import {
  FADE_MS,
  KAIZEN_TAGS,
  buildLayerGraph,
  collideRadius,
  columnLegend,
  fadeOf,
  isKaizenTag,
  reconcileGraph,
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

const on = { kaizen: true, auxiliary: false } as const

describe("KAIZEN_TAGS", () => {
  it("matches case-insensitively and ignores a leading #", () => {
    expect(KAIZEN_TAGS).toHaveLength(9)
    expect(isKaizenTag("Must")).toBe(true)
    expect(isKaizenTag("#GOALS")).toBe(true)
    expect(isKaizenTag("разработка")).toBe(false)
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

  it("keeps cards without an enabled tag as unconnected nodes", () => {
    const graph = buildLayerGraph(cards, { ...on, mode: "hub" })
    const ids = graph.nodes.filter((node) => node.kind === "card").map((node) => node.id)
    expect(ids).toEqual(["a", "b", "c", "d", "e"])
    expect(graph.links.some((link) => link.source === "d" || link.source === "e")).toBe(false)
  })

  it("adds topic hubs and links when the auxiliary layer is on", () => {
    const graph = buildLayerGraph(cards, { kaizen: true, auxiliary: true, mode: "hub" })
    expect(graph.nodes.filter((node) => node.kind === "tag")).toHaveLength(4)
    expect(graph.links).toHaveLength(6)
  })
})

describe("buildLayerGraph in direct mode", () => {
  it("makes one link per pair of cards, whatever number of tags they share", () => {
    const graph = buildLayerGraph(cards, { kaizen: true, auxiliary: true, mode: "direct" })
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
    expect(graph.nodes.find((node) => node.id === "c")!.tags).toEqual([])
  })

  it("has nothing to draw when both layers are off", () => {
    expect(buildLayerGraph(cards, { kaizen: false, auxiliary: false, mode: "hub" })).toEqual({ nodes: [], links: [] })
  })

  it("keeps only cards that carry a chosen enabled tag", () => {
    const graph = buildLayerGraph(cards, { ...on, mode: "direct", onlyTags: new Set(["goals"]) })
    expect(graph.nodes.map((node) => node.id)).toEqual(["c"])
  })

  it("carries each card's column", () => {
    const graph = buildLayerGraph(cards, { ...on, mode: "direct" })
    expect(graph.nodes.find((node) => node.id === "a")!.columnId).toBe("today")
    expect(graph.nodes.find((node) => node.id === "e")!.columnId).toBeNull()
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

  it("does not report a change when nothing differs", () => {
    const wanted = buildLayerGraph(cards, { ...on, mode: "hub" })
    const first = reconcileGraph(empty, wanted, 0)
    const again = reconcileGraph({ nodes: first.nodes, links: first.links }, wanted, 50)
    expect(again.changed).toBe(false)
  })
})
