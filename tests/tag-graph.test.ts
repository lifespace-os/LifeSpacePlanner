import { describe, expect, it } from "vitest"
import {
  buildTagGraph,
  cardsFromWorkspace,
  countTags,
  initialSpot,
  linkWidth,
  nodeRadius,
  overlayServerTags,
  tagColor,
  truncateTitle,
} from "@/lib/tag-graph"

const cards = [
  { id: "a", title: "Run", hashtags: ["health", "morning"] },
  { id: "b", title: "Stretch", hashtags: ["#Health", "morning"] },
  { id: "c", title: "Budget", hashtags: ["money"] },
  { id: "d", title: "Loose thought" },
]

describe("buildTagGraph", () => {
  it("joins cards that share a hashtag, ignoring case and the leading #", () => {
    const graph = buildTagGraph(cards)
    expect(graph.links).toEqual([{ source: "a", target: "b", shared: 2 }])
  })

  it("keeps cards without shared tags as unconnected nodes", () => {
    const graph = buildTagGraph(cards)
    const degreeOf = (id: string) => graph.nodes.find((node) => node.id === id)?.degree
    expect(graph.nodes).toHaveLength(4)
    expect(degreeOf("a")).toBe(1)
    expect(degreeOf("c")).toBe(0)
    expect(degreeOf("d")).toBe(0)
    expect(graph.nodes.find((node) => node.id === "d")?.color).toBeNull()
  })

  it("colors a node by its first hashtag", () => {
    const graph = buildTagGraph(cards)
    expect(graph.nodes.find((node) => node.id === "a")?.color).toBe(tagColor("health"))
    expect(tagColor("Health")).toBe(tagColor("#health"))
  })

  it("keeps only cards carrying a selected tag", () => {
    const graph = buildTagGraph(cards, new Set(["money"]))
    expect(graph.nodes.map((node) => node.id)).toEqual(["c"])
    expect(graph.links).toEqual([])
  })

  it("does not count a repeated tag on one card twice", () => {
    const graph = buildTagGraph([
      { id: "x", title: "X", hashtags: ["a", "A", "#a"] },
      { id: "y", title: "Y", hashtags: ["a"] },
    ])
    expect(graph.links[0]?.shared).toBe(1)
  })
})

describe("countTags", () => {
  it("lists tags by use, most used first", () => {
    expect(countTags(cards).map((entry) => [entry.tag, entry.count])).toEqual([
      ["health", 2],
      ["morning", 2],
      ["money", 1],
    ])
  })
})

describe("overlayServerTags", () => {
  it("takes the current tags from the API and keeps cards the server does not know", () => {
    const local = [
      { id: "a", title: "Run", hashtags: ["old"] },
      { id: "z", title: "New card", hashtags: ["fresh"] },
    ]
    const server = [{ id: "a", title: "Run", hashtags: ["normalized"] }]
    expect(overlayServerTags(local, server)).toEqual([
      { id: "a", title: "Run", hashtags: ["normalized"] },
      { id: "z", title: "New card", hashtags: ["fresh"] },
    ])
  })

  it("falls back to the local cards while the API has not answered", () => {
    expect(overlayServerTags(cards, undefined)).toBe(cards)
  })
})

describe("cardsFromWorkspace", () => {
  it("reads id, title and the current normalized hashtags from GET /api/workspace", () => {
    const response = {
      doc: {
        kanban: {
          cards: [
            { id: "a", title: "Run", hashtags: ["health", "morning"], note: "ignored" },
            { id: "b", title: "Loose" },
            { id: "", title: "No id" },
            null,
            { id: "c", title: "Mixed", hashtags: ["x", 3, null] },
          ],
        },
      },
    }
    expect(cardsFromWorkspace(response)).toEqual([
      { id: "a", title: "Run", hashtags: ["health", "morning"], source: "task" },
      { id: "b", title: "Loose", hashtags: [], source: "task" },
      { id: "c", title: "Mixed", hashtags: ["x"], source: "task" },
    ])
  })

  it("also reads the whiteboard cards, so every card of the workspace is a candidate", () => {
    const response = {
      doc: {
        notes: [
          { id: "n1", text: "Dream trip\nmore", hashtags: ["dreams"] },
          { id: "n2", text: "", details: { title: "Saved title" }, hashtags: ["#want", 5] },
          { id: "n1", text: "duplicate", hashtags: [] },
        ],
        kanban: { cards: [{ id: "k1", title: "Task", hashtags: ["must"], columnId: "today" }] },
      },
    }
    expect(cardsFromWorkspace(response)).toEqual([
      { id: "n1", title: "Dream trip", hashtags: ["dreams"], source: "note" },
      { id: "n2", title: "Saved title", hashtags: ["#want"], source: "note" },
      { id: "k1", title: "Task", hashtags: ["must"], source: "task", columnId: "today" },
    ])
  })

  it("returns no cards for an empty or malformed answer", () => {
    expect(cardsFromWorkspace(null)).toEqual([])
    expect(cardsFromWorkspace({ doc: null })).toEqual([])
    expect(cardsFromWorkspace({ doc: { kanban: {} } })).toEqual([])
  })

  it("builds one connected cluster at the real size without slowing down", () => {
    const tags = Array.from({ length: 30 }, (_, index) => `tag${index}`)
    const many = Array.from({ length: 165 }, (_, index) => ({
      id: `c${index}`,
      title: `Card ${index}`,
      hashtags: [tags[index % 30]!, tags[(index * 7 + 3) % 30]!],
    }))
    const started = performance.now()
    const graph = buildTagGraph(cardsFromWorkspace({ doc: { kanban: { cards: many } } }))
    expect(performance.now() - started).toBeLessThan(500)
    expect(graph.nodes).toHaveLength(165)
    expect(graph.links.length).toBeGreaterThan(165)
    expect(graph.nodes.filter((node) => node.degree === 0)).toHaveLength(0)
  })
})

describe("initialSpot", () => {
  it("gives every node a distinct finite start position", () => {
    const spots = Array.from({ length: 300 }, (_, index) => initialSpot(index))
    expect(spots.every((spot) => Number.isFinite(spot.x) && Number.isFinite(spot.y))).toBe(true)
    expect(new Set(spots.map((spot) => `${spot.x.toFixed(3)},${spot.y.toFixed(3)}`)).size).toBe(300)
  })
})

describe("sizing", () => {
  it("grows nodes and links gently", () => {
    expect(nodeRadius(10)).toBeGreaterThan(nodeRadius(0))
    expect(nodeRadius(10_000)).toBeLessThanOrEqual(14)
    expect(linkWidth(3)).toBeGreaterThan(linkWidth(1))
    expect(linkWidth(100)).toBeLessThanOrEqual(5.6)
  })

  it("truncates long titles with an ellipsis", () => {
    expect(truncateTitle("short")).toBe("short")
    expect(truncateTitle("x".repeat(40)).length).toBe(24)
  })
})
