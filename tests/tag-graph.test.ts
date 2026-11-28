import { describe, expect, it } from "vitest"
import {
  buildTagGraph,
  countTags,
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
