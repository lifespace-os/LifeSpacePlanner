import { describe, expect, it } from "vitest"
import {
  LINK_ALPHAS,
  MIN_LINK_CONTRAST,
  contrastRatio,
  graphColors,
  over,
  parseColor,
  readableOn,
} from "@/lib/graph-contrast"
import { THEMES } from "@/lib/themes"

const rgb = (color: string) => {
  const parsed = parseColor(color)
  if (!parsed) throw new Error(`cannot parse ${color}`)
  return parsed
}

const forTheme = (theme: (typeof THEMES)[number]) =>
  graphColors({
    board: theme.colors.board,
    ink: theme.colors.ink,
    soft: theme.colors.inkSoft,
    accent: theme.colors.accent,
    link: theme.colors.link,
  })

describe("parseColor", () => {
  it("reads hex, rgb and hsl", () => {
    expect(parseColor("#fff")).toEqual({ r: 255, g: 255, b: 255 })
    expect(parseColor("#faf7f0")).toEqual({ r: 250, g: 247, b: 240 })
    expect(parseColor("rgba(35, 39, 43, 0.07)")).toEqual({ r: 35, g: 39, b: 43 })
    expect(parseColor("rgb(10 20 30 / 50%)")).toEqual({ r: 10, g: 20, b: 30 })
    expect(parseColor("hsl(0, 100%, 50%)")).toEqual({ r: 255, g: 0, b: 0 })
  })

  it("returns null for what it cannot read", () => {
    expect(parseColor("")).toBeNull()
    expect(parseColor("color-mix(in srgb, red 50%, transparent)")).toBeNull()
    expect(parseColor(undefined)).toBeNull()
  })
})

describe("graphColors on every theme", () => {
  for (const theme of THEMES) {
    describe(theme.name, () => {
      const colors = forTheme(theme)
      const board = rgb(theme.colors.board)

      it("matches the theme mode", () => {
        expect(colors.dark).toBe(theme.mode === "dark")
      })

      it("keeps ordinary links at 3:1 or better at a moderate opacity", () => {
        expect(colors.linkAlpha).toBeGreaterThanOrEqual(LINK_ALPHAS[0])
        expect(colors.linkAlpha).toBeLessThanOrEqual(0.5)
        const seen = over(rgb(colors.link), colors.linkAlpha, board)
        expect(contrastRatio(seen, board)).toBeGreaterThanOrEqual(MIN_LINK_CONTRAST)
      })

      it("keeps outlines, labels and highlights readable", () => {
        expect(contrastRatio(rgb(colors.edge), board)).toBeGreaterThanOrEqual(MIN_LINK_CONTRAST)
        expect(contrastRatio(rgb(colors.text), board)).toBeGreaterThanOrEqual(4.5)
        expect(contrastRatio(rgb(colors.hot), board)).toBeGreaterThanOrEqual(4.5)
        expect(contrastRatio(rgb(colors.warm), board)).toBeGreaterThanOrEqual(MIN_LINK_CONTRAST)
      })

      it("uses amber on dark themes and a deep orange on light ones", () => {
        expect(colors.hot).toBe(theme.mode === "dark" ? "#F59E0B" : "#C2410C")
      })
    })
  }
})

describe("graphColors on unusual boards", () => {
  const base = { ink: "#222222", soft: "#777777", accent: "#2f5d50", link: "#1f5b8c" }

  it("adds a halo on a mid-tone board and still lifts the line above 3:1 where it can", () => {
    const colors = graphColors({ ...base, board: "#8a8f98" })
    expect(colors.halo).not.toBeNull()
    expect(colors.haloAlpha).toBeLessThan(0.6)
  })

  it("needs no halo on a plain light or dark board", () => {
    expect(graphColors({ ...base, board: "#ffffff" }).halo).toBeNull()
    expect(graphColors({ ...base, board: "#000000" }).halo).toBeNull()
  })

  it("never throws on a color it cannot read", () => {
    const colors = graphColors({ board: "oops", ink: "", soft: "?", accent: "nope", link: "x" })
    expect(colors.link).toMatch(/^rgb\(/)
    expect(colors.hot).toMatch(/^#/)
  })
})

describe("readableOn", () => {
  it("keeps the preferred text color when it reads well and switches when it does not", () => {
    expect(readableOn("#f5f5f5", "#222222")).toBe("#222222")
    expect(readableOn("#102030", "#222222")).toBe("#ffffff")
    expect(readableOn(null, "#222222")).toBe("#222222")
  })
})
