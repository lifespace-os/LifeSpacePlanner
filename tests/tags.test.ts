import { describe, expect, it } from "vitest"
import type { Note } from "@/lib/board-data"
import { applyTags, buildVocabulary, canonicalTag, sanitizeSuggestedTags, structuralTags } from "@/lib/tags"

function note(id: string, hashtags: string[]): Note {
  return {
    id,
    text: "x",
    color: "butter",
    hashtags,
    x: 0,
    y: 0,
    rotation: 0,
    z: 1,
    mission: null,
    labels: {},
    task: null,
  } as Note
}

const sphereTags = ["health", "family", "career", "creative-work-and-play"]
const vocabulary = buildVocabulary({
  notes: [note("1", ["Travel", "health"]), note("2", ["travel"])],
  cards: [],
  sphereTags,
  happinessTags: ["inner-peace"],
})

describe("buildVocabulary", () => {
  it("counts tags ignoring case and marks kinds", () => {
    expect(vocabulary.find("TRAVEL")).toMatchObject({ count: 2, kind: "free" })
    expect(vocabulary.find("health")?.kind).toBe("sphere")
    expect(vocabulary.find("inner-peace")?.kind).toBe("sphere")
    expect(vocabulary.find("want")?.kind).toBe("system")
  })

  it("takes structural tags from the app constants", () => {
    const structural = structuralTags()
    for (const tag of ["want", "must", "need", "dream", "life-goal", "project-goal", "task"]) expect(structural).toContain(tag)
  })
})

describe("canonicalTag", () => {
  it("normalizes new tags and keeps the vocabulary spelling", () => {
    expect(canonicalTag("#Hello World!", vocabulary)).toBe("hello-world")
    expect(canonicalTag("TRAVEL", vocabulary)).toBe("Travel")
    expect(canonicalTag("???", vocabulary)).toBe("")
  })

  it("keeps new tags to 24 characters", () => {
    expect(canonicalTag("a".repeat(40), vocabulary).length).toBeLessThanOrEqual(24)
  })
})

describe("sanitizeSuggestedTags", () => {
  const run = (raw: unknown, own: string[] = [], extra: object = {}) =>
    sanitizeSuggestedTags(raw, { own, vocabulary, ...extra })

  it("ignores junk, duplicates in any case, and tags the card already has", () => {
    const result = run(["travel", "TRAVEL", 7, null, "health", "Health"], ["Health"])
    expect(result.add).toEqual(["Travel"])
    expect(result.newTags).toEqual([])
  })

  it("returns nothing for a reply that is not a list", () => {
    expect(run("travel")).toEqual({ add: [], newTags: [] })
  })

  it("allows at most three new tags per request", () => {
    const result = run(["alpha", "beta", "gamma", "delta"])
    expect(result.newTags).toEqual(["alpha", "beta", "gamma"])
    expect(result.add).not.toContain("delta")
  })

  it("counts new tags already allowed earlier in the request", () => {
    const result = run(["fresh", "other"], [], { requestNewTags: ["a1", "a2", "fresh"] })
    expect(result.add).toEqual(["fresh"])
  })

  it("keeps at most eight tags and trims new and free tags before sphere tags", () => {
    const result = run(["family", "career", "health", "t1", "t2", "t3", "Travel", "want", "creative-work-and-play"])
    expect(result.add).toHaveLength(8)
    for (const sphere of ["family", "career", "health", "creative-work-and-play"]) expect(result.add).toContain(sphere)
    expect(result.add).toContain("want")
  })

  it("never trims sphere tags even when they exceed eight", () => {
    const spheres = Array.from({ length: 10 }, (_, i) => `sphere${i}`)
    const big = buildVocabulary({ notes: [], cards: [], sphereTags: spheres, happinessTags: [] })
    const result = sanitizeSuggestedTags([...spheres, "extra"], { own: [], vocabulary: big })
    expect(result.add).toEqual(spheres)
  })

  it("does not add a second goal-level or zone tag", () => {
    expect(run(["want", "must"]).add).toEqual(["want"])
    expect(run(["must"], ["want"]).add).toEqual([])
  })
})

describe("applyTags", () => {
  it("adds only missing tags, ignoring case, without changing the input", () => {
    const original = note("a", ["Travel"])
    const result = applyTags(original, ["travel", "health", "HEALTH"])
    expect(result.hashtags).toEqual(["Travel", "health"])
    expect(original.hashtags).toEqual(["Travel"])
  })

  it("returns the same card when there is nothing to add", () => {
    const original = note("a", ["Travel"])
    expect(applyTags(original, ["travel", ""])).toBe(original)
  })
})
