import { describe, expect, it } from "vitest"
import { GOAL_VIEW_LEVELS, setGoalLevel, toGoalView, type Note } from "@/lib/board-data"

function note(partial: Partial<Note> & { id: string }): Note {
  return {
    text: "x",
    color: "butter",
    hashtags: [],
    x: 0,
    y: 0,
    rotation: 0,
    z: 1,
    mission: null,
    labels: {},
    task: null,
    ...partial,
  } as Note
}

describe("toGoalView", () => {
  it("keeps the four level views", () => {
    for (const view of Object.keys(GOAL_VIEW_LEVELS)) expect(toGoalView(view)).toBe(view)
    expect(Object.keys(GOAL_VIEW_LEVELS)).toEqual(["needs", "life", "project", "tasks"])
  })

  it("sends a stored map or graph view to the first level view", () => {
    expect(toGoalView("map")).toBe("needs")
    expect(toGoalView("graph")).toBe("needs")
    expect(toGoalView(undefined)).toBe("needs")
    expect(toGoalView("toString")).toBe("needs")
  })
})

describe("setGoalLevel", () => {
  it("leaves stored link data and ring angles untouched", () => {
    const old = note({
      id: "a",
      hashtags: ["need"],
      goalIds: ["g1", "g2"],
      missionLink: true,
      secondLine: true,
      angle: 1.25,
    } as Partial<Note> & { id: string })
    const next = setGoalLevel(old, "life-goal") as Note & Record<string, unknown>
    expect(next.hashtags).toContain("life-goal")
    expect(next.goalIds).toEqual(["g1", "g2"])
    expect(next.missionLink).toBe(true)
    expect(next.secondLine).toBe(true)
    expect(next.angle).toBe(1.25)
  })
})
