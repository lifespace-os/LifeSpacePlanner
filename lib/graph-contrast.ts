/**
 * Colors for the graph canvas that stay readable on any theme.
 * The canvas cannot use CSS variables directly, so the theme's colors are read once per theme change
 * and turned into lines, outlines, labels and highlights that keep a minimum contrast with the board.
 */

export type Rgb = { r: number; g: number; b: number }

export type GraphColorInput = {
  board: string
  ink: string
  soft: string
  accent: string
  link: string
}

export type GraphColors = {
  /** The board is dark, so lines and text are light. */
  dark: boolean
  /** Line color of an ordinary link, drawn at `linkAlpha`. */
  link: string
  linkAlpha: number
  /** Contrast of the finished line (color at `linkAlpha` over the board) against the board. */
  linkContrast: number
  /** A faint stroke in the board color drawn under every link, or null when the lines stand out on their own. */
  halo: string | null
  haloAlpha: number
  /** Solid outline for hubs and card nodes, at least 3:1 against the board. */
  edge: string
  /** Label text, at least 4.5:1 against the board. */
  text: string
  /** The hovered node's ring, highlighted links and their particles. */
  hot: string
  /** Rings of the neighbours of the hovered node. */
  warm: string
  /** Thin stroke around a ring so it separates from the node under it. */
  ringOutline: string
}

export const MIN_LINK_CONTRAST = 3
export const LINK_ALPHAS = [0.4, 0.45, 0.5] as const
export const HALO_ALPHA = 0.4

const WHITE: Rgb = { r: 255, g: 255, b: 255 }
const BLACK: Rgb = { r: 0, g: 0, b: 0 }
const FALLBACK_BOARD: Rgb = { r: 250, g: 247, b: 240 }

const clampByte = (value: number) => Math.max(0, Math.min(255, Math.round(value)))

function hslToRgb(h: number, s: number, l: number): Rgb {
  const hue = (((h % 360) + 360) % 360) / 360
  if (s === 0) {
    const grey = clampByte(l * 255)
    return { r: grey, g: grey, b: grey }
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const channel = (offset: number) => {
    let t = hue + offset
    if (t < 0) t += 1
    if (t > 1) t -= 1
    if (t < 1 / 6) return p + (q - p) * 6 * t
    if (t < 1 / 2) return q
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
    return p
  }
  return { r: clampByte(channel(1 / 3) * 255), g: clampByte(channel(0) * 255), b: clampByte(channel(-1 / 3) * 255) }
}

/** Reads #rgb, #rrggbb, #rrggbbaa, rgb()/rgba() and hsl()/hsla(). Anything else is null, so callers fall back. */
export function parseColor(input: string | null | undefined): Rgb | null {
  if (!input) return null
  const value = input.trim().toLowerCase()
  const hex = /^#([0-9a-f]{3,8})$/.exec(value)
  if (hex) {
    const digits = hex[1]!
    if (digits.length === 3 || digits.length === 4) {
      return {
        r: parseInt(digits[0]! + digits[0]!, 16),
        g: parseInt(digits[1]! + digits[1]!, 16),
        b: parseInt(digits[2]! + digits[2]!, 16),
      }
    }
    if (digits.length === 6 || digits.length === 8) {
      return { r: parseInt(digits.slice(0, 2), 16), g: parseInt(digits.slice(2, 4), 16), b: parseInt(digits.slice(4, 6), 16) }
    }
    return null
  }
  const functional = /^(rgba?|hsla?)\(([^)]+)\)$/.exec(value)
  if (!functional) return null
  const parts = functional[2]!
    .replace(/\s*\/\s*/g, " ")
    .split(/[\s,]+/)
    .filter(Boolean)
  if (parts.length < 3) return null
  if (functional[1]!.startsWith("rgb")) {
    const channels = parts.slice(0, 3).map((part) => (part.endsWith("%") ? (parseFloat(part) / 100) * 255 : parseFloat(part)))
    if (channels.some((channel) => Number.isNaN(channel))) return null
    return { r: clampByte(channels[0]!), g: clampByte(channels[1]!), b: clampByte(channels[2]!) }
  }
  const hue = parseFloat(parts[0]!)
  const saturation = parseFloat(parts[1]!) / 100
  const lightness = parseFloat(parts[2]!) / 100
  if ([hue, saturation, lightness].some((part) => Number.isNaN(part))) return null
  return hslToRgb(hue, saturation, lightness)
}

export const toCss = (color: Rgb) => `rgb(${clampByte(color.r)}, ${clampByte(color.g)}, ${clampByte(color.b)})`

/** Relative luminance as in WCAG 2. */
export function luminance(color: Rgb): number {
  const channel = (value: number) => {
    const s = value / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b)
}

export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = luminance(a)
  const lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

export const mix = (from: Rgb, to: Rgb, amount: number): Rgb => ({
  r: from.r + (to.r - from.r) * amount,
  g: from.g + (to.g - from.g) * amount,
  b: from.b + (to.b - from.b) * amount,
})

/** What the eye sees when `color` is drawn at `alpha` over `background`. */
export const over = (color: Rgb, alpha: number, background: Rgb): Rgb => mix(background, color, alpha)

const STEPS = Array.from({ length: 11 }, (_, step) => step / 10)

/** The first color on the way from `start` to `extreme` that reaches `min` contrast, or `extreme` itself. */
function strengthen(start: Rgb, extreme: Rgb, ratio: (color: Rgb) => number, min: number): Rgb {
  for (const step of STEPS) {
    const candidate = mix(start, extreme, step)
    if (ratio(candidate) >= min) return candidate
  }
  return extreme
}

/** The first candidate that reaches `min` against `board`, otherwise the one with the most contrast. */
export function pickContrast(board: Rgb, candidates: string[], min: number): string {
  let best = candidates[0]!
  let bestRatio = 0
  for (const candidate of candidates) {
    const parsed = parseColor(candidate)
    if (!parsed) continue
    const ratio = contrastRatio(parsed, board)
    if (ratio >= min) return candidate
    if (ratio > bestRatio) {
      best = candidate
      bestRatio = ratio
    }
  }
  return best
}

const HOT_ON_DARK = ["#F59E0B", "#FBBF24", "#FDE047", "#FFFFFF"]
const HOT_ON_LIGHT = ["#C2410C", "#9A3412", "#7C2D12", "#000000"]

/** Text on a colored fill: the preferred color if it is readable, otherwise white or black. */
export function readableOn(fill: string | null | undefined, preferred: string, min = 4.5): string {
  const background = parseColor(fill)
  const wanted = parseColor(preferred)
  if (!background) return preferred
  if (wanted && contrastRatio(wanted, background) >= min) return preferred
  return contrastRatio(WHITE, background) >= contrastRatio(BLACK, background) ? "#ffffff" : "#000000"
}

export function graphColors(input: GraphColorInput): GraphColors {
  const board = parseColor(input.board) ?? FALLBACK_BOARD
  const boardLuminance = luminance(board)
  const extreme = contrastRatio(WHITE, board) >= contrastRatio(BLACK, board) ? WHITE : BLACK
  const dark = extreme === WHITE
  const start = parseColor(input.soft) ?? parseColor(input.ink) ?? extreme

  let linkColor = extreme
  let linkAlpha: number = LINK_ALPHAS[LINK_ALPHAS.length - 1]!
  search: for (const alpha of LINK_ALPHAS) {
    for (const step of STEPS) {
      const candidate = mix(start, extreme, step)
      if (contrastRatio(over(candidate, alpha, board), board) >= MIN_LINK_CONTRAST) {
        linkColor = candidate
        linkAlpha = alpha
        break search
      }
    }
  }
  const linkContrast = contrastRatio(over(linkColor, linkAlpha, board), board)

  const midTone = boardLuminance > 0.15 && boardLuminance < 0.6
  const needsHalo = midTone || linkContrast < MIN_LINK_CONTRAST

  const edge = strengthen(start, extreme, (color) => contrastRatio(color, board), MIN_LINK_CONTRAST)
  const ink = parseColor(input.ink) ?? extreme
  const text = contrastRatio(ink, board) >= 4.5 ? ink : strengthen(ink, extreme, (color) => contrastRatio(color, board), 4.5)

  const hot = pickContrast(board, dark ? [...HOT_ON_DARK, ...HOT_ON_LIGHT] : [...HOT_ON_LIGHT, ...HOT_ON_DARK], 4.5)
  const warm = pickContrast(board, [input.link, input.accent, dark ? "#FFFFFF" : "#000000"], MIN_LINK_CONTRAST)

  return {
    dark,
    link: toCss(linkColor),
    linkAlpha,
    linkContrast,
    halo: needsHalo ? toCss(board) : null,
    haloAlpha: HALO_ALPHA,
    edge: toCss(edge),
    text: toCss(text),
    hot,
    warm,
    ringOutline: toCss(board),
  }
}
