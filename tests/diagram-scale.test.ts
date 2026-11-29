import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  DEFAULT_DIAGRAM_SCALES,
  DIAGRAM_SCALE_MAX,
  DIAGRAM_SCALE_MIN,
  IKIGAI,
  IKIGAI_GAP,
  IKIGAI_LABEL_REACH,
  IKIGAI_SIZE,
  WHEEL_GAP,
  WHEEL_INNER,
  WHEEL_OUTER,
  WHEEL_REACH,
  changedDiagramScales,
  clampDiagramScale,
  ikigaiCircleOffset,
  ikigaiGeometry,
  ikigaiMinCenterX,
  ikigaiRegionAt,
  readDiagramScales,
  wheelGeometry,
  wheelMinCenterX,
  type DiagramScales,
} from "@/lib/board-data"
import { demoWorkspace, parseWorkspace, type WorkspaceDoc } from "@/lib/workspace"

const CENTER = { x: 1000, y: 500 }

function reload(doc: WorkspaceDoc): WorkspaceDoc {
  const result = parseWorkspace(JSON.parse(JSON.stringify(doc)))
  if (!result.ok) throw new Error(result.reason)
  return result.doc
}

describe("default sizes", () => {
  it("makes every diagram 1.5 times its old size", () => {
    expect(DEFAULT_DIAGRAM_SCALES).toEqual({ ikigaiScale: 1.5, spheresScale: 1.5, happinessScale: 1.5 })
    expect(ikigaiGeometry(DEFAULT_DIAGRAM_SCALES.ikigaiScale).size).toBe(IKIGAI_SIZE * 1.5)
    expect(wheelGeometry(DEFAULT_DIAGRAM_SCALES.spheresScale).outer).toBe(WHEEL_OUTER * 1.5)
    expect(wheelGeometry(DEFAULT_DIAGRAM_SCALES.happinessScale).outer).toBe(WHEEL_OUTER * 1.5)
  })

  it("gives a document that never saved a size the defaults", () => {
    expect(readDiagramScales(undefined)).toEqual(DEFAULT_DIAGRAM_SCALES)
    expect(readDiagramScales({})).toEqual(DEFAULT_DIAGRAM_SCALES)
    expect(readDiagramScales(reload(demoWorkspace()).board.diagramScales)).toEqual(DEFAULT_DIAGRAM_SCALES)
  })
})

describe("one scale moves every part together", () => {
  it("scales all Ikigai lengths by the same factor", () => {
    for (const scale of [0.75, 1, 1.5, 3]) {
      const g = ikigaiGeometry(scale)
      expect(g.r).toBeCloseTo(IKIGAI.r * scale)
      expect(g.d).toBeCloseTo(IKIGAI.d * scale)
      expect(g.size).toBeCloseTo(IKIGAI_SIZE * scale)
      expect(g.half).toBeCloseTo((IKIGAI_SIZE * scale) / 2)
      expect(g.labelReach).toBeCloseTo(IKIGAI_LABEL_REACH * scale)
      expect(g.gap).toBeCloseTo(IKIGAI_GAP * scale)
    }
  })

  it("moves all four Ikigai circles by the same factor and keeps their proportions", () => {
    const base = (["love", "needed", "income", "good-at"] as const).map((id) => ikigaiCircleOffset(id))
    const big = (["love", "needed", "income", "good-at"] as const).map((id) => ikigaiCircleOffset(id, 2))
    base.forEach((offset, index) => {
      expect(big[index].x).toBeCloseTo(offset.x * 2)
      expect(big[index].y).toBeCloseTo(offset.y * 2)
    })
  })

  it("scales every length of a wheel by the same factor", () => {
    for (const scale of [0.75, 1, 1.5, 3]) {
      const g = wheelGeometry(scale)
      expect(g.outer).toBeCloseTo(WHEEL_OUTER * scale)
      expect(g.inner).toBeCloseTo(WHEEL_INNER * scale)
      expect(g.reach).toBeCloseTo(WHEEL_REACH * scale)
      expect(g.size).toBeCloseTo(WHEEL_REACH * scale * 2)
      expect(g.gap).toBeCloseTo(WHEEL_GAP * scale)
    }
  })

  it("keeps a clear gap to the cards at every size", () => {
    for (const scale of [0.75, 1.5, 3]) {
      const ikigaiLeft = ikigaiMinCenterX(400, scale) - ikigaiGeometry(scale).half
      const wheelLeft = wheelMinCenterX(400, scale) - wheelGeometry(scale).reach
      expect(ikigaiLeft).toBeGreaterThanOrEqual(400 + IKIGAI_GAP * scale - 1)
      expect(wheelLeft).toBeGreaterThanOrEqual(400 + WHEEL_GAP * scale - 1)
    }
  })
})

describe("scales are independent per diagram type", () => {
  it("changing one type leaves the other two unchanged", () => {
    const start: DiagramScales = { ...DEFAULT_DIAGRAM_SCALES }
    const ikigaiOnly = { ...start, ikigaiScale: 2 }
    const spheresOnly = { ...start, spheresScale: 2.5 }
    const happinessOnly = { ...start, happinessScale: 0.75 }
    expect(ikigaiOnly.spheresScale).toBe(start.spheresScale)
    expect(ikigaiOnly.happinessScale).toBe(start.happinessScale)
    expect(spheresOnly.ikigaiScale).toBe(start.ikigaiScale)
    expect(spheresOnly.happinessScale).toBe(start.happinessScale)
    expect(happinessOnly.ikigaiScale).toBe(start.ikigaiScale)
    expect(happinessOnly.spheresScale).toBe(start.spheresScale)
    expect(wheelGeometry(spheresOnly.spheresScale).outer).not.toBe(wheelGeometry(spheresOnly.happinessScale).outer)
  })

  it("keeps the two wheels separate when only one is saved", () => {
    expect(readDiagramScales({ spheresScale: 2 })).toEqual({ ...DEFAULT_DIAGRAM_SCALES, spheresScale: 2 })
    expect(readDiagramScales({ happinessScale: 1 })).toEqual({ ...DEFAULT_DIAGRAM_SCALES, happinessScale: 1 })
  })
})

describe("range and reset", () => {
  it("clamps sizes to 0.75 through 3", () => {
    expect(clampDiagramScale(0.1, 1.5)).toBe(DIAGRAM_SCALE_MIN)
    expect(clampDiagramScale(-4, 1.5)).toBe(DIAGRAM_SCALE_MIN)
    expect(clampDiagramScale(99, 1.5)).toBe(DIAGRAM_SCALE_MAX)
    expect(clampDiagramScale(2.25, 1.5)).toBe(2.25)
  })

  it("rounds to two decimals so dragging does not drift", () => {
    expect(clampDiagramScale(1.23456, 1.5)).toBe(1.23)
  })

  it("falls back to the default for anything that is not a number", () => {
    expect(clampDiagramScale("2", 1.5)).toBe(1.5)
    expect(clampDiagramScale(Number.NaN, 1.5)).toBe(1.5)
    expect(clampDiagramScale(Number.POSITIVE_INFINITY, 1.5)).toBe(1.5)
    expect(clampDiagramScale(null, 1.5)).toBe(1.5)
  })

  it("clamps every saved size on load", () => {
    expect(readDiagramScales({ ikigaiScale: 50, spheresScale: 0, happinessScale: "big" })).toEqual({
      ikigaiScale: DIAGRAM_SCALE_MAX,
      spheresScale: DIAGRAM_SCALE_MIN,
      happinessScale: DEFAULT_DIAGRAM_SCALES.happinessScale,
    })
  })

  it("saves nothing for a size at its default, which is what reset returns to", () => {
    expect(changedDiagramScales({ ...DEFAULT_DIAGRAM_SCALES })).toBeUndefined()
    expect(changedDiagramScales({ ...DEFAULT_DIAGRAM_SCALES, ikigaiScale: 2 })).toEqual({ ikigaiScale: 2 })
    expect(changedDiagramScales({ ...DEFAULT_DIAGRAM_SCALES, spheresScale: 1, happinessScale: 3 })).toEqual({
      spheresScale: 1,
      happinessScale: 3,
    })
  })
})

describe("zone membership follows the scaled geometry", () => {
  const SCALES = [0.75, 1, 1.5, 3]

  it("finds the center, a single circle and an overlap at every size", () => {
    for (const scale of SCALES) {
      const { r, d } = ikigaiGeometry(scale)
      expect(ikigaiRegionAt(CENTER.x, CENTER.y, CENTER, scale)).toBe("ikigai")
      expect(ikigaiRegionAt(CENTER.x, CENTER.y - (d + r - 10 * scale), CENTER, scale)).toBe("love")
      expect(ikigaiRegionAt(CENTER.x + (d + r - 10 * scale), CENTER.y, CENTER, scale)).toBe("needed")
      expect(ikigaiRegionAt(CENTER.x, CENTER.y + (d + r - 10 * scale), CENTER, scale)).toBe("income")
      expect(ikigaiRegionAt(CENTER.x - (d + r - 10 * scale), CENTER.y, CENTER, scale)).toBe("good-at")
      expect(ikigaiRegionAt(CENTER.x - 0.6 * d, CENTER.y - 0.6 * d, CENTER, scale)).toBe("passion")
      expect(ikigaiRegionAt(CENTER.x + 0.6 * d, CENTER.y - 0.6 * d, CENTER, scale)).toBe("vocation")
      expect(ikigaiRegionAt(CENTER.x + 0.6 * d, CENTER.y + 0.6 * d, CENTER, scale)).toBe("work")
      expect(ikigaiRegionAt(CENTER.x - 0.6 * d, CENTER.y + 0.6 * d, CENTER, scale)).toBe("profession")
    }
  })

  it("counts a card where it visually sits: a point is inside only while the diagram reaches it", () => {
    const { r, d } = ikigaiGeometry(1.5)
    const point = { x: CENTER.x, y: CENTER.y - (d + r - 10) }
    expect(ikigaiRegionAt(point.x, point.y, CENTER, 1.5)).toBe("love")
    expect(ikigaiRegionAt(point.x, point.y, CENTER, 3)).toBe("love")
    expect(ikigaiRegionAt(point.x, point.y, CENTER, 0.75)).toBeNull()
    expect(ikigaiRegionAt(point.x, point.y, CENTER, 1)).toBeNull()
  })

  it("treats a point outside every circle as no zone at any size", () => {
    for (const scale of SCALES) {
      const { size } = ikigaiGeometry(scale)
      expect(ikigaiRegionAt(CENTER.x + size, CENTER.y + size, CENTER, scale)).toBeNull()
    }
  })

  it("uses the original geometry when no scale is given", () => {
    const point = { x: CENTER.x, y: CENTER.y - (IKIGAI.d + IKIGAI.r - 10) }
    expect(ikigaiRegionAt(point.x, point.y, CENTER)).toBe(ikigaiRegionAt(point.x, point.y, CENTER, 1))
  })
})

describe("persistence", () => {
  it("restores the three sizes after a reload", () => {
    const doc = demoWorkspace()
    doc.board.diagramScales = { ikigaiScale: 2, spheresScale: 0.75, happinessScale: 3 }
    const reloaded = reload(doc)
    expect(reloaded.board.diagramScales).toEqual({ ikigaiScale: 2, spheresScale: 0.75, happinessScale: 3 })
    expect(readDiagramScales(reloaded.board.diagramScales)).toEqual({
      ikigaiScale: 2,
      spheresScale: 0.75,
      happinessScale: 3,
    })
  })

  it("restores only what the user changed and leaves the rest at the default", () => {
    const doc = demoWorkspace()
    doc.board.diagramScales = changedDiagramScales({ ...DEFAULT_DIAGRAM_SCALES, happinessScale: 2.5 })
    const reloaded = reload(doc)
    expect(readDiagramScales(reloaded.board.diagramScales)).toEqual({
      ...DEFAULT_DIAGRAM_SCALES,
      happinessScale: 2.5,
    })
  })

  it("loads a document saved before sizes existed with the new defaults", () => {
    const doc = demoWorkspace()
    delete doc.board.diagramScales
    const reloaded = reload(doc)
    expect(readDiagramScales(reloaded.board.diagramScales)).toEqual(DEFAULT_DIAGRAM_SCALES)
  })

  it("does not move any card when a size is saved", () => {
    const doc = demoWorkspace()
    const before = JSON.stringify(doc.board.zones)
    doc.board.diagramScales = { ikigaiScale: 3 }
    const reloaded = reload(doc)
    expect(JSON.stringify(reloaded.board.zones)).toBe(before)
  })
})

describe("pointer handling", () => {
  const read = (path: string) => readFileSync(path, "utf8")

  it("keeps the Ikigai layer click-through so cards can still be dropped into zones", () => {
    expect(read("components/whiteboard/ikigai-diagram.tsx")).toContain("pointer-events-none")
  })

  it("lets only the size bar take the pointer, with no drag handle", () => {
    const source = read("components/whiteboard/diagram-resize.tsx")
    expect(source).toContain("pointer-events-auto")
    expect(source).not.toContain("setPointerCapture")
    expect(source).not.toContain('role="slider"')
  })

  it("shows the Ikigai size bar on hover and keeps it for keyboard focus", () => {
    const source = read("components/whiteboard/diagram-resize.tsx")
    expect(source).toContain("duration-150")
    expect(source).toContain("focus-within:opacity-100")
    expect(source).toContain("[@media(hover:hover)]:opacity-0")
    expect(read("components/whiteboard/board.tsx")).toMatch(/<DiagramResize[^>]*revealOnHover/)
  })

  it("uses the scale in every place that places or hit-tests a diagram", () => {
    const whiteboard = read("components/whiteboard/whiteboard.tsx")
    expect(whiteboard).toContain("ikigaiRegionAt(point.x, point.y, ikigaiCenter, scales.ikigaiScale)")
    expect(whiteboard).not.toMatch(/IKIGAI_SIZE|WHEEL_REACH|IKIGAI_GAP/)
  })
})
