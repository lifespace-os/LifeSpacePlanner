"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import dynamic from "next/dynamic"
import useSWR from "swr"
import clsx from "clsx"
import { forceCollide } from "d3-force"
import type { ForceGraphMethods, ForceGraphProps, LinkObject, NodeObject } from "react-force-graph-2d"
import { CardEditor } from "@/components/kanban/card-editor"
import { useKanban } from "@/components/kanban/kanban-provider"
import { useLanguage } from "@/components/language-provider"
import { GraphSettingsPanel, useGraphSettings } from "@/components/whiteboard/graph-settings"
import { draftOf, sameDraft } from "@/lib/kanban-data"
import { columnLabel } from "@/lib/kanban-names"
import {
  FADE_MS,
  buildAdjacency,
  buildLayerGraph,
  cardsFromWorkspace,
  collideRadius,
  columnLegend,
  countLayerTags,
  drawRadius,
  endId,
  fadeOf,
  hubHalfHeight,
  hubHalfWidth,
  hubLabel,
  layerEnabled,
  linkWidth,
  reconcileGraph,
  sectorsFromWorkspace,
  sphereLegend as buildSphereLegend,
  tagKey,
  truncateTitle,
  type HighlightRole,
  type LayerGraph,
  type LiveGraph,
  type LiveLink,
  type LiveNode,
} from "@/lib/tag-graph"

type FlatNode = LiveNode
type FlatLink = LiveLink
type GraphProps = ForceGraphProps<FlatNode, FlatLink> & { graphRef?: React.Ref<ForceGraphMethods<FlatNode, FlatLink>> }

/** The library is fetched only when this view opens, and never on the server: it needs a canvas. */
const ForceGraph = dynamic<GraphProps>(
  () =>
    import("react-force-graph-2d").then((module) => {
      const Graph = module.default as unknown as React.ComponentType<
        ForceGraphProps<FlatNode, FlatLink> & { ref?: React.Ref<ForceGraphMethods<FlatNode, FlatLink>> }
      >
      return function GraphWithRef({ graphRef, ...props }: GraphProps) {
        return <Graph ref={graphRef} {...props} />
      }
    }),
  { ssr: false },
)

const WORKSPACE_URL = "/api/workspace"
const REFRESH_MS = 5000
const FIT_PADDING = 90
const FIT_MS = 500
const SETTLED_DECAY = 0.02
const SOFT_DECAY = 0.15

/** The wrapper's types leave this engine setting out, though the method exists on the instance. */
const setAlphaDecay = (graph: ForceGraphMethods<FlatNode, FlatLink>, decay: number) =>
  (graph as unknown as { d3AlphaDecay: (value: number) => unknown }).d3AlphaDecay(decay)

/** How long a node, link or the dimming takes to come on or go off when the pointer moves. */
const HIGHLIGHT_MS = 200
/** How much of its opacity an item keeps while something else is highlighted. */
const DIMMED = 0.2
const HIGHLIGHT_LINK_WIDTH = 4.5
const PARTICLES = 4
/** Neighbours of the hovered node get this ring, the hovered node gets the theme accent. */
const NEIGHBOUR_RING = "#e08a2e"

const smooth = (value: number | undefined) => {
  const v = value ?? 0
  return v * v * (3 - 2 * v)
}

const approach = (from: number, to: number, step: number) => (from < to ? Math.min(to, from + step) : Math.max(to, from - step))

/** What the pointer is on: a node, or a link given by the ids of its two ends. */
type HoverTarget = { kind: "node"; id: string } | { kind: "link"; source: string; target: string }

const fetchWorkspace = async (url: string): Promise<unknown> => {
  const response = await fetch(url, { cache: "no-store" })
  if (!response.ok) throw new Error(String(response.status))
  return response.json()
}

/** Where each node was left during this visit. A dropped node is not pinned: it is only where it starts next time. */
const placed = new Map<string, { x: number; y: number }>()

const EMPTY_GRAPH: LayerGraph = { nodes: [], links: [] }
const EMPTY_LIVE: LiveGraph = { nodes: [], links: [] }

type Palette = { ink: string; soft: string; board: string; accent: string }

const readPalette = (): Palette => {
  const style = getComputedStyle(document.documentElement)
  const read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback
  return {
    ink: read("--t-ink", "#23272b"),
    soft: read("--t-ink-soft", "#5f5b53"),
    board: read("--t-board", "#faf7f0"),
    accent: read("--t-accent", "#2f6f5e"),
  }
}

/** The theme colors as the canvas needs them, read again when the theme changes. */
function usePalette(): Palette {
  const [palette, setPalette] = useState<Palette>(() => ({
    ink: "#23272b",
    soft: "#5f5b53",
    board: "#faf7f0",
    accent: "#2f6f5e",
  }))
  useEffect(() => {
    setPalette(readPalette())
    const observer = new MutationObserver(() => setPalette(readPalette()))
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "data-mode", "class", "style"],
    })
    return () => observer.disconnect()
  }, [])
  return palette
}

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!)

/** The canvas takes any CSS color, so a theme color is mixed with transparency instead of parsed. */
const withAlpha = (color: string, alpha: number) =>
  `color-mix(in srgb, ${color} ${Math.round(alpha * 100)}%, transparent)`

const alphaSteps = (color: string, top: number) => Array.from({ length: 11 }, (_, step) => withAlpha(color, (top * step) / 10))

function pillPath(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number) {
  const radius = height / 2
  context.beginPath()
  context.moveTo(x + radius, y)
  context.arcTo(x + width, y, x + width, y + height, radius)
  context.arcTo(x + width, y + height, x, y + height, radius)
  context.arcTo(x, y + height, x, y, radius)
  context.arcTo(x, y, x + width, y, radius)
  context.closePath()
}

type Size = { width: number; height: number }

/**
 * The whiteboard's tag graph. Cards are nodes; the Kaizen tags and, on request, the auxiliary tags decide what
 * joins them. The tags come from GET /api/workspace, read again every few seconds and when the window regains
 * focus. It fills its parent, which must have a definite height.
 */
export function TagGraphView() {
  const { t } = useLanguage()
  const palette = usePalette()
  const { cards: localCards, columnsByBoard, openId, openCard, closeCard, drafts, editDraft, revertDraft, saveDraft } =
    useKanban()
  const { settings, update, loaded } = useGraphSettings()
  const frameRef = useRef<HTMLDivElement>(null)
  const graphRef = useRef<ForceGraphMethods<FlatNode, FlatLink> | null>(null)
  const [size, setSize] = useState<Size>({ width: 0, height: 0 })
  const [hoverLive, setHoverLive] = useState(false)
  const [hoverKey, setHoverKey] = useState(0)
  const [sphereFocus, setSphereFocus] = useState<string | null>(null)
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [animating, setAnimating] = useState(false)

  const { data, error } = useSWR(WORKSPACE_URL, fetchWorkspace, {
    refreshInterval: REFRESH_MS,
    revalidateOnFocus: true,
    keepPreviousData: true,
  })
  const cards = useMemo(() => (data === undefined ? null : cardsFromWorkspace(data)), [data])
  const sectors = useMemo(() => (data === undefined ? [] : sectorsFromWorkspace(data)), [data])

  const tags = useMemo(() => countLayerTags(cards ?? [], settings), [cards, settings])
  const onlyKey = [...selected]
    .filter((key) => layerEnabled(key, settings))
    .sort()
    .join(",")

  const layerGraph = useMemo(
    () =>
      loaded && cards
        ? buildLayerGraph(cards, {
            kaizen: settings.kaizen,
            auxiliary: settings.auxiliary,
            mode: settings.mode,
            onlyTags: new Set(onlyKey ? onlyKey.split(",") : []),
            sectors,
          })
        : EMPTY_GRAPH,
    [loaded, cards, sectors, settings.kaizen, settings.auxiliary, settings.mode, onlyKey],
  )

  const sphereInfo = useMemo(() => buildSphereLegend(layerGraph.nodes), [layerGraph])
  const focusedSphere =
    settings.nodeColor === "sphere" && sphereInfo.entries.some((entry) => entry.id === sphereFocus) ? sphereFocus : null

  const legend = useMemo(() => {
    const used = new Set(layerGraph.nodes.map((node) => node.columnId))
    const entries = columnLegend(columnsByBoard)
      .filter((entry) => used.has(entry.id))
      .map((entry) => ({ ...entry, name: columnLabel(t, entry) }))
    if (used.has(null)) entries.push({ id: "", name: t("graph.noColumn"), color: palette.soft })
    return entries
  }, [columnsByBoard, layerGraph, palette.soft, t])
  const columnColors = useMemo(() => new Map(legend.map((entry) => [entry.id, entry.color])), [legend])

  const liveRef = useRef<LiveGraph>(EMPTY_LIVE)
  const wantedRef = useRef<LayerGraph>(EMPTY_GRAPH)
  const [graphData, setGraphData] = useState<LiveGraph>(EMPTY_LIVE)
  const firstLayout = useRef(true)
  const pendingFit = useRef(true)
  const timers = useRef<{ fit?: number; drop?: number; pulse?: number; decay?: number }>({})
  const sizeByDegree = settings.sizeByDegree
  const sizeRef = useRef(sizeByDegree)

  const fit = useCallback((duration: number) => {
    graphRef.current?.zoomToFit(duration, FIT_PADDING)
  }, [])

  const scheduleFit = useCallback(
    (delay: number) => {
      pendingFit.current = true
      window.clearTimeout(timers.current.fit)
      timers.current.fit = window.setTimeout(() => fit(FIT_MS), delay)
    },
    [fit],
  )

  /** Keeps the canvas redrawing for a while, so fades play even when the simulation has gone quiet. */
  const pulse = useCallback((ms: number) => {
    setAnimating(true)
    window.clearTimeout(timers.current.pulse)
    timers.current.pulse = window.setTimeout(() => setAnimating(false), ms)
  }, [])

  /** The library restarts its simulation hot when the data changes; a quick decay brings that down to a nudge. */
  const soften = useCallback(() => {
    const graph = graphRef.current
    if (!graph) return
    setAlphaDecay(graph, SOFT_DECAY)
    window.clearTimeout(timers.current.decay)
    timers.current.decay = window.setTimeout(() => {
      if (graphRef.current) setAlphaDecay(graphRef.current, SETTLED_DECAY)
    }, 180)
  }, [])

  const syncRef = useRef<() => void>(() => {})
  const sync = useCallback(() => {
    const hadLayout = liveRef.current.nodes.length > 0
    const result = reconcileGraph(liveRef.current, wantedRef.current, Date.now(), placed)
    if (result.changed) {
      liveRef.current = { nodes: result.nodes, links: result.links }
      if (hadLayout) soften()
      setGraphData(liveRef.current)
      pulse(FADE_MS + 160)
    } else {
      pulse(200)
    }
    window.clearTimeout(timers.current.drop)
    if (result.fading) timers.current.drop = window.setTimeout(() => syncRef.current(), FADE_MS + 40)
  }, [pulse, soften])
  useEffect(() => {
    syncRef.current = sync
  }, [sync])

  useEffect(() => {
    wantedRef.current = layerGraph
    sync()
    scheduleFit(350)
  }, [layerGraph, sync, scheduleFit])

  useEffect(() => {
    const current = timers.current
    return () => {
      for (const node of liveRef.current.nodes) {
        if (node.x !== undefined && node.y !== undefined) placed.set(node.id, { x: node.x, y: node.y })
      }
      window.clearTimeout(current.fit)
      window.clearTimeout(current.drop)
      window.clearTimeout(current.pulse)
      window.clearTimeout(current.decay)
    }
  }, [])

  useEffect(() => {
    const frame = frameRef.current
    if (!frame) return
    const measure = () => {
      const rect = frame.getBoundingClientRect()
      const width = Math.floor(rect.width)
      const height = Math.floor(rect.height)
      if (width === 0 || height === 0) return
      setSize((previous) => (previous.width === width && previous.height === height ? previous : { width, height }))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(frame)
    return () => observer.disconnect()
  }, [])

  const ready = size.width > 0 && size.height > 0
  const hasNodes = graphData.nodes.length > 0
  const firstFit = useRef(true)

  // The first fit is instant, once the area has a real size and the library has mounted (it loads late, so it is
  // tried a few times). After that, a new size, such as the panel opening or closing, fits again with an animation.
  useEffect(() => {
    if (!ready || !hasNodes) return
    if (firstFit.current) {
      firstFit.current = false
      const attempts = [100, 450].map((delay) => window.setTimeout(() => fit(0), delay))
      return () => attempts.forEach((attempt) => window.clearTimeout(attempt))
    }
    scheduleFit(180)
  }, [ready, hasNodes, size.width, size.height, fit, scheduleFit])

  // Spread out: nodes push each other away, links are weak, and nothing may overlap, whatever is drawn.
  const tuneForces = useCallback(() => {
    const graph = graphRef.current
    if (!graph) return
    const link = graph.d3Force("link") as
      | {
          distance?: (value: (l: FlatLink) => number) => unknown
          strength?: (value: (l: FlatLink) => number) => unknown
        }
      | undefined
    link?.distance?.((l) => {
      const hub = [l.source, l.target].find((end): end is FlatNode => typeof end !== "string" && end.kind === "tag")
      return hub ? 40 + collideRadius(hub, sizeRef.current) * 0.8 : 75
    })
    link?.strength?.((l) => 0.06 + 0.03 * Math.min(l.shared, 3))
    const charge = graph.d3Force("charge") as
      | { strength?: (value: (n: FlatNode) => number) => unknown; distanceMax?: (value: number) => unknown }
      | undefined
    charge?.strength?.((node) => (node.kind === "tag" ? -240 : -140))
    charge?.distanceMax?.(500)
    graph.d3Force(
      "collide",
      forceCollide<FlatNode>((node) => collideRadius(node, sizeRef.current))
        .strength(1)
        .iterations(3) as never,
    )
  }, [])

  const attachGraph = useCallback(
    (instance: ForceGraphMethods<FlatNode, FlatLink> | null) => {
      graphRef.current = instance
      if (instance) tuneForces()
    },
    [tuneForces],
  )

  // A change of size or of what is drawn means different radii and distances: set them again and give the
  // layout a gentle push so no pair of nodes is left overlapping.
  useEffect(() => {
    sizeRef.current = sizeByDegree
    const graph = graphRef.current
    if (!graph) return
    tuneForces()
    soften()
    graph.d3ReheatSimulation()
    scheduleFit(350)
  }, [sizeByDegree, settings.mode, tuneForces, soften, scheduleFit])

  // Hover highlight. Each node and link carries `hl` (how lit it is now) and `hlTo` (where it is heading); one
  // animation-frame loop moves them, and the canvas only reads them. Only the hovered node's own links are
  // touched on a hover, and the simulation is never restarted.
  const index = useMemo(
    () => ({ ...buildAdjacency(graphData.links), byId: new Map(graphData.nodes.map((node) => [node.id, node])) }),
    [graphData],
  )
  const indexRef = useRef(index)
  const targetRef = useRef<HoverTarget | null>(null)
  const litRef = useRef<{ nodes: Map<LiveNode, HighlightRole>; links: Set<LiveLink> }>({ nodes: new Map(), links: new Set() })
  const trackedRef = useRef(new Set<LiveNode | LiveLink>())
  const dimRef = useRef({ value: 0, target: 0 })
  const easeFrame = useRef(0)
  const easeLast = useRef(0)
  const labelRef = useRef<string | null>(null)
  const enabledRef = useRef(settings.hoverHighlight)

  const ease = useCallback(function step(now: number) {
    const amount = Math.min(now - easeLast.current, 50) / HIGHLIGHT_MS
    easeLast.current = now
    const dim = dimRef.current
    dim.value = approach(dim.value, dim.target, amount)
    let busy = dim.value !== dim.target
    for (const item of trackedRef.current) {
      const to = item.hlTo ?? 0
      const value = approach(item.hl ?? 0, to, amount)
      item.hl = value
      if (value !== to) busy = true
      else if (to === 0) trackedRef.current.delete(item)
    }
    if (busy) {
      easeFrame.current = requestAnimationFrame(step)
      return
    }
    easeFrame.current = 0
    pulse(120)
    if (!targetRef.current) setHoverLive(false)
  }, [pulse])

  const applyTarget = useCallback(
    (requested: HoverTarget | null) => {
      const target = enabledRef.current ? requested : null
      targetRef.current = target
      const found = indexRef.current
      const nodes = new Map<LiveNode, HighlightRole>()
      const links = new Set<LiveLink>()
      if (target?.kind === "node") {
        const node = found.byId.get(target.id)
        if (node) {
          nodes.set(node, "hover")
          for (const id of found.neighbours.get(node.id) ?? []) {
            const other = found.byId.get(id)
            if (other) nodes.set(other, "neighbour")
          }
          for (const link of found.incident.get(node.id) ?? []) links.add(link)
        }
      } else if (target?.kind === "link") {
        const link = found.incident.get(target.source)?.find((candidate) => {
          const from = endId(candidate.source as string | FlatNode)
          const to = endId(candidate.target as string | FlatNode)
          return (from === target.source && to === target.target) || (from === target.target && to === target.source)
        })
        if (link) {
          links.add(link)
          for (const id of [target.source, target.target]) {
            const end = found.byId.get(id)
            if (end) nodes.set(end, "hover")
          }
        }
      }
      const previous = litRef.current
      if (previous.nodes.size === 0 && nodes.size === 0) return
      for (const node of previous.nodes.keys()) if (!nodes.has(node)) node.hlTo = 0
      for (const link of previous.links) if (!links.has(link)) link.hlTo = 0
      for (const [node, role] of nodes) {
        node.hlTo = 1
        node.hlRole = role
        trackedRef.current.add(node)
      }
      for (const link of links) {
        link.hlTo = 1
        trackedRef.current.add(link)
      }
      litRef.current = { nodes, links }
      dimRef.current.target = nodes.size > 0 ? 1 : 0
      if (nodes.size > 0) setHoverLive(true)
      setHoverKey((key) => key + 1)
      if (!easeFrame.current) {
        easeLast.current = performance.now()
        easeFrame.current = requestAnimationFrame(ease)
      }
    },
    [ease],
  )

  // A refreshed graph has new link objects; light them again for whatever the pointer is still on.
  useEffect(() => {
    indexRef.current = index
    if (targetRef.current) applyTarget(targetRef.current)
  }, [index, applyTarget])

  useEffect(() => {
    enabledRef.current = settings.hoverHighlight
    if (!settings.hoverHighlight) applyTarget(null)
  }, [settings.hoverHighlight, applyTarget])

  useEffect(() => () => cancelAnimationFrame(easeFrame.current), [])

  const mutedFill = useMemo(() => withAlpha(palette.soft, 0.6), [palette.soft])
  const nodeFill = useCallback(
    (node: FlatNode) => {
      if (settings.nodeColor === "column") return columnColors.get(node.columnId ?? "") ?? palette.soft
      if (settings.nodeColor === "sphere") return node.kaizen && node.sphere ? node.sphere.color : mutedFill
      return node.color ?? palette.soft
    },
    [settings.nodeColor, columnColors, palette.soft, mutedFill],
  )

  const paintNode = useCallback(
    (node: NodeObject<FlatNode>, context: CanvasRenderingContext2D, scale: number) => {
      if (node.x === undefined || node.y === undefined) return
      const fade = fadeOf(node, Date.now())
      if (fade <= 0) return
      const glow = smooth(node.hl)
      const outOfSphere = focusedSphere !== null && node.kind === "card" && node.sphere?.id !== focusedSphere
      const base = fade * (1 - dimRef.current.value * (1 - glow) * (1 - DIMMED)) * (outOfSphere ? 0.25 : 1)
      const hovered = node.hlRole === "hover" && glow > 0.5
      const named = node.id === labelRef.current
      const ringColor = node.hlRole === "hover" ? palette.accent : NEIGHBOUR_RING

      if (node.kind === "tag") {
        const halfWidth = hubHalfWidth(node.title)
        const halfHeight = hubHalfHeight(node.degree)
        if (glow > 0.02) {
          const pad = 4 + 2 / scale
          pillPath(context, node.x - halfWidth - pad, node.y - halfHeight - pad, (halfWidth + pad) * 2, (halfHeight + pad) * 2)
          context.globalAlpha = fade * glow
          context.lineWidth = Math.max(1.5, 2.5 / scale)
          context.strokeStyle = ringColor
          context.stroke()
        }
        pillPath(context, node.x - halfWidth, node.y - halfHeight, halfWidth * 2, halfHeight * 2)
        context.globalAlpha = base
        context.fillStyle = node.color ?? palette.soft
        context.fill()
        context.lineWidth = (hovered ? 2.5 : 1.2) / Math.min(scale, 1.5)
        context.strokeStyle = hovered ? palette.accent : palette.ink
        if (!hovered) context.globalAlpha = base * 0.5
        context.stroke()
        context.globalAlpha = base
        context.font = "600 11px ui-sans-serif, system-ui, sans-serif"
        context.textAlign = "center"
        context.textBaseline = "middle"
        context.fillStyle = palette.ink
        context.fillText(hubLabel(node.title), node.x, node.y + 0.5)
        context.globalAlpha = 1
        return
      }

      const radius = drawRadius(node, sizeByDegree)
      if (glow > 0.02) {
        context.globalAlpha = fade * glow
        context.beginPath()
        context.arc(node.x, node.y, radius * 1.4, 0, 2 * Math.PI)
        context.lineWidth = Math.max(1.5, 2.5 / scale)
        context.strokeStyle = ringColor
        context.stroke()
      }
      context.globalAlpha = base
      context.beginPath()
      context.arc(node.x, node.y, radius, 0, 2 * Math.PI)
      context.fillStyle = nodeFill(node)
      context.fill()
      context.lineWidth = (hovered ? 2.5 : 1) / scale
      context.strokeStyle = hovered ? palette.accent : palette.ink
      if (!hovered) context.globalAlpha = base * 0.35
      context.stroke()
      context.globalAlpha = base

      if (hovered || named || glow > 0.5 || scale >= 1.6) {
        const fontSize = 12 / scale
        context.font = `${fontSize}px ui-sans-serif, system-ui, sans-serif`
        context.textAlign = "center"
        context.textBaseline = "top"
        const text = hovered || named ? node.title : truncateTitle(node.title)
        const width = context.measureText(text).width
        const top = node.y + radius + 2 / scale
        context.fillStyle = palette.board
        context.globalAlpha = base * 0.8
        context.fillRect(node.x - width / 2 - 2 / scale, top - 1 / scale, width + 4 / scale, fontSize + 2 / scale)
        context.globalAlpha = base
        context.fillStyle = palette.ink
        context.fillText(text, node.x, top)
      }
      context.globalAlpha = 1
    },
    [palette, sizeByDegree, nodeFill, focusedSphere],
  )

  const paintHitArea = useCallback(
    (node: NodeObject<FlatNode>, color: string, context: CanvasRenderingContext2D) => {
      if (node.x === undefined || node.y === undefined) return
      context.fillStyle = color
      if (node.kind === "tag") {
        const halfWidth = hubHalfWidth(node.title)
        const halfHeight = hubHalfHeight(node.degree)
        pillPath(context, node.x - halfWidth, node.y - halfHeight, halfWidth * 2, halfHeight * 2)
      } else {
        context.beginPath()
        context.arc(node.x, node.y, drawRadius(node, sizeByDegree) + 4, 0, 2 * Math.PI)
      }
      context.fill()
    },
    [sizeByDegree],
  )

  const linkTables = useMemo(
    () => ({
      rest: alphaSteps(palette.soft, 0.45),
      lit: alphaSteps(palette.accent, 0.9),
    }),
    [palette],
  )
  const linkColor = useCallback(
    (link: LinkObject<FlatNode, FlatLink>) => {
      const fade = fadeOf(link, Date.now())
      const glow = smooth(link.hl)
      if (glow >= 0.5) return linkTables.lit[Math.round(fade * glow * 10)]!
      const keep = 1 - dimRef.current.value * (1 - glow) * (1 - DIMMED)
      return linkTables.rest[Math.round(fade * keep * 10)]!
    },
    [linkTables],
  )
  const linkThickness = useCallback((link: LinkObject<FlatNode, FlatLink>) => {
    const base = linkWidth(link.shared)
    return base + Math.max(0, HIGHLIGHT_LINK_WIDTH - base) * smooth(link.hl)
  }, [])

  // The library creates a link's particles only when this accessor is replaced, so it changes with every hover.
  const particleCount = useMemo(
    () => (link: LinkObject<FlatNode, FlatLink>) => (link.hlTo === 1 ? PARTICLES : 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hoverKey],
  )

  const paintLinkLabel = useCallback(
    (link: LinkObject<FlatNode, FlatLink>, context: CanvasRenderingContext2D, scale: number) => {
      if (!settings.showShared || settings.mode !== "direct" || link.shared < 2) return
      const { source, target } = link
      if (typeof source !== "object" || typeof target !== "object") return
      if (source.x === undefined || source.y === undefined || target.x === undefined || target.y === undefined) return
      const lit = smooth(link.hl) > 0.5
      if (scale < 1.2 && !lit) return
      if (dimRef.current.value > 0.5 && !lit) return
      const fade = fadeOf(link, Date.now())
      if (fade <= 0) return
      const text = String(link.shared)
      const fontSize = 10 / scale
      context.font = `600 ${fontSize}px ui-sans-serif, system-ui, sans-serif`
      const width = context.measureText(text).width + 8 / scale
      const height = 13 / scale
      const x = (source.x + target.x) / 2
      const y = (source.y + target.y) / 2
      context.globalAlpha = fade
      pillPath(context, x - width / 2, y - height / 2, width, height)
      context.fillStyle = palette.board
      context.fill()
      context.lineWidth = 1 / scale
      context.strokeStyle = palette.soft
      context.stroke()
      context.textAlign = "center"
      context.textBaseline = "middle"
      context.fillStyle = palette.ink
      context.fillText(text, x, y + 0.5 / scale)
      context.globalAlpha = 1
    },
    [settings.showShared, settings.mode, palette],
  )

  const toggleTag = (tag: string) =>
    setSelected((previous) => {
      const next = new Set(previous)
      const key = tagKey(tag)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  const cardCount = layerGraph.nodes.filter((node) => node.kind === "card").length
  const label = t("graph.canvasLabel", { cards: cardCount, links: layerGraph.links.length })
  const openCardData = openId ? (localCards.find((item) => item.id === openId) ?? null) : null
  const layersOff = !settings.kaizen && !settings.auxiliary
  const nothingToShow = cards !== null && layerGraph.nodes.length === 0

  return (
    <div className="relative flex h-full min-h-0 w-full overflow-hidden bg-board">
      <div className="relative min-h-0 min-w-0 flex-1">
        <div ref={frameRef} role="img" aria-label={label} className="absolute inset-0 touch-none">
          {ready && loaded && (
            <ForceGraph
              graphRef={attachGraph}
              width={size.width}
              height={size.height}
              graphData={graphData}
              backgroundColor="rgba(0,0,0,0)"
              nodeId="id"
              nodeRelSize={1}
              nodeLabel={(node) => escapeHtml(node.title)}
              nodeCanvasObject={paintNode}
              nodeCanvasObjectMode={() => "replace"}
              nodePointerAreaPaint={paintHitArea}
              linkColor={linkColor}
              linkWidth={linkThickness}
              linkHoverPrecision={6}
              linkDirectionalParticles={particleCount}
              linkDirectionalParticleWidth={4}
              linkDirectionalParticleSpeed={0.008}
              linkDirectionalParticleColor={() => palette.accent}
              linkCanvasObject={paintLinkLabel}
              linkCanvasObjectMode={() => "after"}
              minZoom={0.1}
              maxZoom={8}
              warmupTicks={firstLayout.current ? 30 : 0}
              cooldownTicks={300}
              cooldownTime={6000}
              d3AlphaDecay={SETTLED_DECAY}
              d3VelocityDecay={0.3}
              autoPauseRedraw={!animating && !hoverLive}
              enableNodeDrag
              enableZoomInteraction
              enablePanInteraction
              onNodeHover={(node) => {
                labelRef.current = node ? node.id : null
                if (!enabledRef.current) {
                  pulse(200)
                  return
                }
                if (node) applyTarget({ kind: "node", id: node.id })
                else if (targetRef.current?.kind !== "link") applyTarget(null)
              }}
              onLinkHover={(link) => {
                if (!enabledRef.current) return
                if (link) {
                  applyTarget({ kind: "link", source: endId(link.source as string | FlatNode), target: endId(link.target as string | FlatNode) })
                } else if (targetRef.current?.kind === "link") applyTarget(null)
              }}
              onNodeClick={(node) => {
                if (node.kind === "card") openCard(node.id)
              }}
              onNodeDragEnd={(node) => {
                node.fx = undefined
                node.fy = undefined
                if (node.x !== undefined && node.y !== undefined) placed.set(node.id, { x: node.x, y: node.y })
              }}
              onEngineStop={() => {
                firstLayout.current = false
                for (const node of liveRef.current.nodes) {
                  if (node.x !== undefined && node.y !== undefined) placed.set(node.id, { x: node.x, y: node.y })
                }
                if (pendingFit.current) {
                  pendingFit.current = false
                  fit(FIT_MS)
                }
              }}
            />
          )}
        </div>

        {tags.length > 0 && (
          <div
            role="group"
            aria-label={t("graph.filterLabel")}
            className="absolute inset-x-0 top-0 flex items-center gap-1.5 overflow-x-auto px-4 py-2 sm:px-6"
          >
            {selected.size > 0 && (
              <button
                type="button"
                onClick={() => setSelected(new Set())}
                className="min-h-9 shrink-0 rounded-full border border-ink bg-ink px-3 text-xs font-medium text-board focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {t("graph.clearFilter")}
              </button>
            )}
            {tags.map((entry) => {
              const on = selected.has(tagKey(entry.tag))
              return (
                <button
                  key={entry.tag}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleTag(entry.tag)}
                  className={clsx(
                    "flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                    on ? "border-ink bg-card font-medium text-ink" : "border-line bg-card/80 text-ink-soft hover:text-ink",
                  )}
                >
                  <span aria-hidden="true" className="size-2.5 rounded-full" style={{ backgroundColor: entry.color }} />
                  #{entry.tag}
                  <span className="tabular-nums text-ink-soft/80">{entry.count}</span>
                </button>
              )
            })}
          </div>
        )}

        {cards === null && !error && (
          <p role="status" className="absolute inset-0 flex items-center justify-center text-sm text-ink-soft">
            {t("graph.loading")}
          </p>
        )}
        {cards === null && error && (
          <p role="alert" className="absolute inset-0 flex items-center justify-center px-6 text-center text-sm text-ink-soft">
            {t("graph.error")}
          </p>
        )}
        {loaded && layersOff && (
          <p role="status" className="absolute inset-0 flex items-center justify-center px-6 text-center text-sm text-ink-soft">
            {t("graph.layersEmpty")}
          </p>
        )}
        {loaded && !layersOff && nothingToShow && (
          <p role="status" className="absolute inset-0 flex items-center justify-center px-6 text-center text-sm text-ink-soft">
            {onlyKey ? t("graph.noMatch") : t("graph.empty")}
          </p>
        )}

        {openCardData && (
          <CardEditor
            key={openCardData.id}
            card={openCardData}
            draft={drafts[openCardData.id] ?? draftOf(openCardData)}
            dirty={openCardData.id in drafts && !sameDraft(drafts[openCardData.id]!, draftOf(openCardData))}
            onChange={(patch) => editDraft(openCardData.id, patch)}
            onClose={closeCard}
            onSave={() => {
              if (saveDraft(openCardData.id)) closeCard()
            }}
            onRevert={() => revertDraft(openCardData.id)}
          />
        )}
      </div>

      <GraphSettingsPanel
        settings={settings}
        onChange={update}
        legend={legend}
        sphereLegend={sphereInfo}
        sphereFocus={focusedSphere}
        onSphereFocus={setSphereFocus}
        onFit={() => fit(FIT_MS)}
      />
    </div>
  )
}
