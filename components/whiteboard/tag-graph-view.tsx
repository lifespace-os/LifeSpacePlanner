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
import { CustomGroupDialog } from "@/components/whiteboard/custom-group-dialog"
import { GraphErrorBoundary } from "@/components/whiteboard/graph-error-boundary"
import { GraphSettingsPanel, useGraphSettings } from "@/components/whiteboard/graph-settings"
import { useCustomGroups } from "@/components/whiteboard/use-custom-groups"
import { graphColors, readableOn } from "@/lib/graph-contrast"
import {
  buildClusterView,
  clusterNodeId,
  createHaloForce,
  lodTarget,
  planClusters,
  preferredSpread,
  type Cluster,
} from "@/lib/graph-clusters"
import { effectiveGroups, nextCustomGroupColor } from "@/lib/graph-settings-model"
import { draftOf, sameDraft } from "@/lib/kanban-data"
import { columnLabel } from "@/lib/kanban-names"
import {
  FADE_MS,
  buildAdjacency,
  buildLayerGraph,
  cardsFromWorkspace,
  clusterRadius,
  collideRadius,
  columnLegend,
  countFilters,
  drawRadius,
  endId,
  fadeOf,
  hubHalfHeight,
  hubHalfWidth,
  hubLabel,
  KAIZEN_GROUP_IDS,
  linkWidth,
  reconcileGraph,
  sectorsFromWorkspace,
  sphereLegend as buildSphereLegend,
  truncateTitle,
  type GraphFilterId,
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

/** How long a node, link or the dimming takes to come on or go off when the pointer moves. */
const HIGHLIGHT_MS = 200
/** How much of its opacity an item keeps while something else is highlighted. */
const DIMMED = 0.2
const HIGHLIGHT_LINK_WIDTH = 4.5
const PARTICLES = 4
const PARTICLE_WIDTH = 4
const PARTICLE_GLOW = 10
/** A ring is 2 px on screen at any zoom; the outline under it adds about half a pixel on each side. */
const RING_WIDTH = 2
const RING_OUTLINE_WIDTH = 3.5
/** How long a line takes to fade in or out as the zoom crosses its detail level. */
const LOD_MS = 200

const readableCache = new Map<string, string>()
/** Label color on a colored hub, remembered because the canvas asks for it on every frame. */
const readableLabel = (fill: string | null, preferred: string) => {
  const key = `${fill}|${preferred}`
  let found = readableCache.get(key)
  if (found === undefined) {
    found = readableOn(fill, preferred)
    if (readableCache.size > 200) readableCache.clear()
    readableCache.set(key, found)
  }
  return found
}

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

type Palette = { ink: string; soft: string; board: string; accent: string; link: string }

const DEFAULT_PALETTE: Palette = { ink: "#23272b", soft: "#5f5b53", board: "#faf7f0", accent: "#2f6f5e", link: "#1f5b8c" }

const readPalette = (): Palette => {
  const style = getComputedStyle(document.documentElement)
  const read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback
  return {
    ink: read("--t-ink", DEFAULT_PALETTE.ink),
    soft: read("--t-ink-soft", DEFAULT_PALETTE.soft),
    board: read("--t-board", DEFAULT_PALETTE.board),
    accent: read("--t-accent", DEFAULT_PALETTE.accent),
    link: read("--t-link", DEFAULT_PALETTE.link),
  }
}

const samePalette = (a: Palette, b: Palette) =>
  a.ink === b.ink && a.soft === b.soft && a.board === b.board && a.accent === b.accent && a.link === b.link

/** The theme colors as the canvas needs them, read again when the theme changes. */
function usePalette(): Palette {
  const [palette, setPalette] = useState<Palette>(DEFAULT_PALETTE)
  useEffect(() => {
    const update = () => {
      const next = readPalette()
      setPalette((current) => (samePalette(current, next) ? current : next))
    }
    update()
    const observer = new MutationObserver(update)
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

/** A map pin whose tip is at (x, y + size). Marks a custom group, as opposed to an automatic cluster. */
function drawPin(context: CanvasRenderingContext2D, x: number, y: number, size: number, fill: string, stroke: string) {
  context.beginPath()
  context.arc(x, y - size * 0.35, size * 0.55, Math.PI * 0.8, Math.PI * 2.2)
  context.lineTo(x, y + size)
  context.closePath()
  context.fillStyle = fill
  context.fill()
  context.lineWidth = 1
  context.strokeStyle = stroke
  context.stroke()
}

/** Splits "#health #sport \u00b7 14" into its names and its count. */
function splitClusterLabel(label: string): [string, string] {
  const at = label.lastIndexOf(" \u00b7 ")
  return at === -1 ? [label, ""] : [label.slice(0, at), label.slice(at + 3)]
}

/** Words wrapped into at most `maxLines` lines no wider than `maxWidth`, with "..." where something is cut. */
function wrapLabel(context: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const lines: string[] = []
  let current = ""
  for (const word of text.split(" ").filter(Boolean)) {
    const candidate = current ? `${current} ${word}` : word
    if (!current || context.measureText(candidate).width <= maxWidth) current = candidate
    else {
      lines.push(current)
      current = word
    }
  }
  if (current) lines.push(current)
  if (lines.length > maxLines) {
    lines.length = maxLines
    lines[maxLines - 1] = `${lines[maxLines - 1]}\u2026`
  }
  return lines.map((line) => {
    const width = context.measureText(line).width
    return width > maxWidth ? truncateTitle(line, Math.max(4, Math.floor((line.length * maxWidth) / width))) : line
  })
}

type Size = { width: number; height: number }

/**
 * The whiteboard's tag graph. Cards are nodes; the Kaizen tags and, on request, the auxiliary tags decide what
 * joins them. The tags come from GET /api/workspace, read again every few seconds and when the window regains
 * focus. It fills its parent, which must have a definite height.
 */
export function TagGraphView() {
  return (
    <GraphErrorBoundary>
      <TagGraphCanvas />
    </GraphErrorBoundary>
  )
}

function TagGraphCanvas() {
  const { t } = useLanguage()
  const palette = usePalette()
  const colors = useMemo(() => graphColors(palette), [palette])
  const { cards: localCards, columnsByBoard, openId, openCard, closeCard, drafts, editDraft, revertDraft, saveDraft } =
    useKanban()
  const { settings, update, loaded } = useGraphSettings()
  const frameRef = useRef<HTMLDivElement>(null)
  const graphRef = useRef<ForceGraphMethods<FlatNode, FlatLink> | null>(null)
  const [size, setSize] = useState<Size>({ width: 0, height: 0 })
  const [hoverLive, setHoverLive] = useState(false)
  const [hoverKey, setHoverKey] = useState(0)
  const [sphereFocus, setSphereFocus] = useState<string | null>(null)
  const [animating, setAnimating] = useState(false)

  const { data, error } = useSWR(WORKSPACE_URL, fetchWorkspace, {
    refreshInterval: REFRESH_MS,
    revalidateOnFocus: true,
    keepPreviousData: true,
  })
  const cards = useMemo(() => (data === undefined ? null : cardsFromWorkspace(data)), [data])
  const sectors = useMemo(() => (data === undefined ? [] : sectorsFromWorkspace(data)), [data])

  const filterCounts = useMemo(() => countFilters(cards ?? [], sectors), [cards, sectors])
  const filterKey = settings.filters.join(",")
  // With the "Kaizen tags" layer off every Kaizen subgroup is off; the saved choices come back with the layer.
  const activeGroups = useMemo(
    () => effectiveGroups({ kaizen: settings.kaizen, groups: settings.groups }),
    [settings.kaizen, settings.groups],
  )
  const groupsKey = KAIZEN_GROUP_IDS.map((id) => (activeGroups[id] ? "1" : "0")).join("")

  const layerGraph = useMemo(
    () =>
      loaded && cards
        ? buildLayerGraph(cards, {
            kaizen: settings.kaizen,
            auxiliary: settings.auxiliary,
            service: settings.service,
            groups: activeGroups,
            filters: new Set(filterKey ? (filterKey.split(",") as GraphFilterId[]) : []),
            mode: settings.mode,
            sectors,
          })
        : EMPTY_GRAPH,
    // `groups` is read through groupsKey so an unchanged selection does not rebuild the graph.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [loaded, cards, sectors, settings.kaizen, settings.auxiliary, settings.service, groupsKey, filterKey, settings.mode],
  )

  const { groups: customGroups, save: saveCustomGroup, remove: removeCustomGroupById } = useCustomGroups()
  const direct = settings.mode === "direct"
  // Cards go to custom groups first; Louvain then clusters the rest. A "cluster" here is never a Kaizen subgroup.
  const plan = useMemo(() => planClusters(layerGraph, customGroups, activeGroups), [layerGraph, customGroups, activeGroups])
  const [expandedRaw, setExpandedRaw] = useState<ReadonlySet<string>>(() => new Set())
  const expanded = useMemo(() => new Set([...expandedRaw].filter((id) => plan.byId.has(id))), [expandedRaw, plan])
  const view = useMemo(
    () => (direct ? buildClusterView(layerGraph, plan, expanded, settings.minShared) : null),
    [direct, layerGraph, plan, expanded, settings.minShared],
  )
  const displayGraph = view ? view.graph : layerGraph
  const [focusCluster, setFocusCluster] = useState<string | null>(null)
  const focused = focusCluster ? (plan.byId.get(focusCluster) ?? null) : null
  const [dialog, setDialog] = useState<{ open: boolean; id: string | null }>({ open: false, id: null })
  const editingGroup = dialog.id ? (customGroups.find((group) => group.id === dialog.id) ?? null) : null
  const tagsInUse = useMemo(() => (cards ? [...new Set(cards.flatMap((card) => card.hashtags ?? []))] : []), [cards])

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
  const [decay, setDecay] = useState(SETTLED_DECAY)
  const firstLayout = useRef(true)
  const pendingFit = useRef(true)
  const timers = useRef<{ fit?: number; drop?: number; pulse?: number; decay?: number }>({})
  const sizeByDegree = settings.sizeByDegree
  const sizeRef = useRef(sizeByDegree)
  // The halo of every expanded cluster is a hard boundary for the layout: see createHaloForce.
  const haloForce = useMemo(() => createHaloForce((node) => collideRadius(node as unknown as FlatNode, sizeRef.current)), [])
  const keepView = useRef(false)
  const zoomRef = useRef(1)
  const lodClock = useRef(0)
  const labelRects = useRef<{ id: string; x: number; y: number; w: number; h: number }[]>([])

  const fit = useCallback((duration: number) => {
    // Nothing to frame in an empty graph, and the library has nothing to measure.
    if (liveRef.current.nodes.length === 0) return
    try {
      graphRef.current?.zoomToFit(duration, FIT_PADDING)
    } catch (error) {
      console.error("[graph] zoomToFit failed", error)
    }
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

  /** Where the cards of a cluster start when it opens: on a ring around its bubble, so they spread out from there. */
  const seedMembers = useCallback((cluster: Cluster) => {
    const bubbleId = clusterNodeId(cluster.id)
    const bubble = liveRef.current.nodes.find((node) => node.id === bubbleId)
    const hub = bubble?.x !== undefined && bubble.y !== undefined ? { x: bubble.x, y: bubble.y } : placed.get(bubbleId)
    if (!hub) return
    const ring = preferredSpread(cluster.members.length) * 0.6
    cluster.members.forEach((id, index) => {
      const angle = (index / cluster.members.length) * Math.PI * 2
      placed.set(id, { x: hub.x + Math.cos(angle) * ring, y: hub.y + Math.sin(angle) * ring })
    })
  }, [])

  /** Where a cluster's bubble starts when it folds: at the middle of the cards it replaces. */
  const seedBubble = useCallback((cluster: Cluster) => {
    const members = new Set(cluster.members)
    let x = 0
    let y = 0
    let count = 0
    for (const node of liveRef.current.nodes) {
      if (!members.has(node.id) || node.x === undefined || node.y === undefined) continue
      x += node.x
      y += node.y
      count += 1
    }
    if (count === 0) return
    const bubbleId = clusterNodeId(cluster.id)
    placed.set(bubbleId, { x: x / count, y: y / count })
    const live = liveRef.current.nodes.find((node) => node.id === bubbleId)
    if (live) {
      live.x = x / count
      live.y = y / count
      live.vx = 0
      live.vy = 0
    }
  }, [])

  const setOpen = useCallback(
    (ids: readonly string[], open: boolean) => {
      const changing = ids.filter((id) => plan.byId.has(id) && expanded.has(id) !== open)
      if (changing.length === 0) return
      keepView.current = true
      for (const id of changing) {
        const cluster = plan.byId.get(id)!
        if (open) seedMembers(cluster)
        else seedBubble(cluster)
      }
      setExpandedRaw((previous) => {
        const next = new Set(previous)
        for (const id of changing) {
          if (open) next.add(id)
          else next.delete(id)
        }
        return next
      })
    },
    [plan, expanded, seedMembers, seedBubble],
  )

  const toggleCluster = useCallback((id: string, open?: boolean) => setOpen([id], open ?? !expanded.has(id)), [setOpen, expanded])

  /** Points the lines at their detail level for the current zoom; the fade itself runs in the frame loop. */
  const applyLod = useCallback(() => {
    const links = liveRef.current.links
    let changed = false
    for (const link of links) {
      const target = lodTarget(link.rank, zoomRef.current, links.length)
      if (link.lodTo === target) continue
      if (link.lodTo === undefined) link.lod = target
      link.lodTo = target
      changed = true
    }
    if (changed) pulse(LOD_MS + 120)
  }, [pulse])
  useEffect(() => {
    applyLod()
  }, [graphData, applyLod])

  // A new theme only changes colors: repaint the settled graph, leave the simulation alone.
  useEffect(() => {
    pulse(200)
  }, [colors, pulse])

  /**
   * The library restarts its simulation hot when the data changes; a quick decay brings that down to a nudge.
   * The decay is a prop of the graph (the instance has no method for it), so it goes through state.
   */
  const soften = useCallback(() => {
    setDecay(SOFT_DECAY)
    window.clearTimeout(timers.current.decay)
    timers.current.decay = window.setTimeout(() => setDecay(SETTLED_DECAY), 180)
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
    wantedRef.current = displayGraph
    sync()
    // Opening or folding a cluster keeps the view where it is; every other change frames the graph again.
    if (keepView.current) keepView.current = false
    else scheduleFit(350)
  }, [displayGraph, sync, scheduleFit])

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
      const ends = [l.source, l.target].filter((end): end is FlatNode => typeof end !== "string")
      if (ends.some((end) => end.kind === "cluster")) {
        return 50 + ends.reduce((sum, end) => sum + collideRadius(end, sizeRef.current), 0)
      }
      const hub = ends.find((end) => end.kind === "tag")
      return hub ? 40 + collideRadius(hub, sizeRef.current) * 0.8 : 75
    })
    link?.strength?.((l) => 0.06 + 0.03 * Math.min(l.shared, 3))
    const charge = graph.d3Force("charge") as
      | { strength?: (value: (n: FlatNode) => number) => unknown; distanceMax?: (value: number) => unknown }
      | undefined
    charge?.strength?.((node) => (node.kind === "tag" ? -240 : node.kind === "cluster" ? -420 : -150))
    charge?.distanceMax?.(500)
    graph.d3Force(
      "collide",
      forceCollide<FlatNode>((node) => collideRadius(node, sizeRef.current))
        .strength(1)
        .iterations(3) as never,
    )
    graph.d3Force("halo", haloForce as never)
  }, [haloForce])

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
      const ringColor = node.hlRole === "hover" ? colors.hot : colors.warm
      const strokeRing = () => {
        context.lineWidth = RING_OUTLINE_WIDTH / scale
        context.strokeStyle = colors.ringOutline
        context.stroke()
        context.lineWidth = RING_WIDTH / scale
        context.strokeStyle = ringColor
        context.stroke()
      }

      if (node.kind === "cluster") {
        const radius = clusterRadius(node.degree)
        const fill = node.color ?? palette.soft
        if (glow > 0.02) {
          context.globalAlpha = fade * glow
          context.beginPath()
          context.arc(node.x, node.y, radius + 4 + 2 / scale, 0, 2 * Math.PI)
          strokeRing()
        }
        context.globalAlpha = base
        context.beginPath()
        context.arc(node.x, node.y, radius, 0, 2 * Math.PI)
        context.fillStyle = fill
        context.fill()
        context.lineWidth = (hovered ? 2.5 : 1.5) / Math.min(scale, 1.5)
        context.strokeStyle = hovered ? colors.hot : colors.edge
        context.stroke()
        const ink = readableLabel(fill, colors.text)
        const [names, count] = splitClusterLabel(node.title)
        context.fillStyle = ink
        context.textAlign = "center"
        context.textBaseline = "middle"
        context.font = "600 11px ui-sans-serif, system-ui, sans-serif"
        const lines = wrapLabel(context, names, radius * 1.6, 2)
        const lineHeight = 13
        let y = node.y - ((lines.length + 1) * lineHeight) / 2 + lineHeight / 2
        for (const line of lines) {
          context.fillText(line, node.x, y)
          y += lineHeight
        }
        context.font = "700 13px ui-sans-serif, system-ui, sans-serif"
        context.fillText(count, node.x, y)
        if (node.cluster?.custom) drawPin(context, node.x, node.y - radius - 4, 8, fill, colors.edge)
        context.globalAlpha = 1
        return
      }

      if (node.kind === "tag") {
        const halfWidth = hubHalfWidth(node.title)
        const halfHeight = hubHalfHeight(node.degree)
        if (glow > 0.02) {
          const pad = 4 + 2 / scale
          pillPath(context, node.x - halfWidth - pad, node.y - halfHeight - pad, (halfWidth + pad) * 2, (halfHeight + pad) * 2)
          context.globalAlpha = fade * glow
          strokeRing()
        }
        pillPath(context, node.x - halfWidth, node.y - halfHeight, halfWidth * 2, halfHeight * 2)
        context.globalAlpha = base
        context.fillStyle = node.color ?? palette.soft
        context.fill()
        context.lineWidth = (hovered ? 2.5 : 1.2) / Math.min(scale, 1.5)
        context.strokeStyle = hovered ? colors.hot : colors.edge
        if (!hovered) context.globalAlpha = base * 0.8
        context.stroke()
        context.globalAlpha = base
        context.font = "600 11px ui-sans-serif, system-ui, sans-serif"
        context.textAlign = "center"
        context.textBaseline = "middle"
        context.fillStyle = readableLabel(node.color ?? palette.soft, colors.text)
        context.fillText(hubLabel(node.title), node.x, node.y + 0.5)
        context.globalAlpha = 1
        return
      }

      const radius = drawRadius(node, sizeByDegree)
      if (glow > 0.02) {
        context.globalAlpha = fade * glow
        context.beginPath()
        context.arc(node.x, node.y, radius * 1.4, 0, 2 * Math.PI)
        strokeRing()
      }
      context.globalAlpha = base
      context.beginPath()
      context.arc(node.x, node.y, radius, 0, 2 * Math.PI)
      context.fillStyle = nodeFill(node)
      context.fill()
      context.lineWidth = (hovered ? 2.5 : 1) / scale
      context.strokeStyle = hovered ? colors.hot : colors.edge
      if (!hovered) context.globalAlpha = base * 0.6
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
        context.fillStyle = colors.text
        context.fillText(text, node.x, top)
      }
      context.globalAlpha = 1
    },
    [palette, colors, sizeByDegree, nodeFill, focusedSphere],
  )

  const paintHitArea = useCallback(
    (node: NodeObject<FlatNode>, color: string, context: CanvasRenderingContext2D) => {
      if (node.x === undefined || node.y === undefined) return
      context.fillStyle = color
      if (node.kind === "tag") {
        const halfWidth = hubHalfWidth(node.title)
        const halfHeight = hubHalfHeight(node.degree)
        pillPath(context, node.x - halfWidth, node.y - halfHeight, halfWidth * 2, halfHeight * 2)
      } else if (node.kind === "cluster") {
        context.beginPath()
        context.arc(node.x, node.y, clusterRadius(node.degree) + 2, 0, 2 * Math.PI)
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
      rest: alphaSteps(colors.link, colors.linkAlpha),
      lit: alphaSteps(colors.hot, 1),
    }),
    [colors],
  )
  const linkColor = useCallback(
    (link: LinkObject<FlatNode, FlatLink>) => {
      const fade = fadeOf(link, Date.now())
      const glow = smooth(link.hl)
      if (glow >= 0.5) return linkTables.lit[Math.round(fade * glow * 10)]!
      const keep = 1 - dimRef.current.value * (1 - glow) * (1 - DIMMED)
      return linkTables.rest[Math.round(fade * keep * Math.max(link.lod ?? 1, glow) * 10)]!
    },
    [linkTables],
  )
  const linkThickness = useCallback((link: LinkObject<FlatNode, FlatLink>) => {
    // A line between clusters stands for many card pairs: it gets a little wider with their number.
    const base = linkWidth(link.shared) + (link.pairs && link.pairs > 1 ? Math.min(3, Math.log2(link.pairs) * 0.6) : 0)
    return base + Math.max(0, HIGHLIGHT_LINK_WIDTH - base) * smooth(link.hl)
  }, [])
  /** A line faded out by the zoom level is neither drawn nor hoverable, unless the pointer is on its node. */
  const linkShown = useCallback((link: LinkObject<FlatNode, FlatLink>) => Math.max(link.lod ?? 1, smooth(link.hl)) > 0.02, [])

  /** On a mid-tone board each link gets a faint stroke in the board color under it, so it stays visible. */
  const paintHalos = useCallback(
    (context: CanvasRenderingContext2D, scale: number) => {
      if (!colors.halo) return
      const now = Date.now()
      context.save()
      context.strokeStyle = colors.halo
      for (const link of liveRef.current.links) {
        const { source, target } = link
        if (typeof source !== "object" || typeof target !== "object") continue
        if (source.x === undefined || source.y === undefined || target.x === undefined || target.y === undefined) continue
        const fade = fadeOf(link, now)
        if (fade <= 0) continue
        const glow = smooth(link.hl)
        const keep = 1 - dimRef.current.value * (1 - glow) * (1 - DIMMED)
        context.globalAlpha = colors.haloAlpha * fade * keep * Math.max(link.lod ?? 1, glow)
        context.lineWidth = (linkThickness(link) + 2) / scale
        context.beginPath()
        context.moveTo(source.x, source.y)
        context.lineTo(target.x, target.y)
        context.stroke()
      }
      context.restore()
    },
    [colors, linkThickness],
  )

  /** The soft disc and thin outline around the cards of an expanded cluster, with its label on the edge. */
  const paintClusterHalos = useCallback(
    (context: CanvasRenderingContext2D, scale: number) => {
      labelRects.current = []
      const halos = haloForce.measure()
      if (halos.size === 0) return
      const now = Date.now()
      context.save()
      for (const halo of halos.values()) {
        const cluster = plan.byId.get(halo.id)
        if (!cluster) continue
        let appear = 1
        for (const member of halo.members) appear = Math.min(appear, fadeOf(member as unknown as LiveNode, now))
        context.globalAlpha = appear
        context.beginPath()
        context.arc(halo.x, halo.y, halo.r, 0, 2 * Math.PI)
        context.fillStyle = withAlpha(cluster.color, 0.12)
        context.fill()
        context.lineWidth = 1.25 / scale
        context.strokeStyle = withAlpha(cluster.color, 0.4)
        context.stroke()

        const fontSize = Math.max(11, 12 / scale)
        context.font = `600 ${fontSize}px ui-sans-serif, system-ui, sans-serif`
        const pad = fontSize * 0.6
        const mark = fontSize
        const textWidth = context.measureText(cluster.label).width
        const width = pad * 2 + textWidth + mark + (cluster.custom ? mark : 0)
        const height = fontSize * 1.7
        const left = halo.x - width / 2
        const top = halo.y - halo.r - height / 2
        pillPath(context, left, top, width, height)
        context.globalAlpha = appear * 0.94
        context.fillStyle = palette.board
        context.fill()
        context.lineWidth = 1 / scale
        context.strokeStyle = withAlpha(cluster.color, 0.75)
        context.stroke()
        context.globalAlpha = appear
        let cursor = left + pad
        if (cluster.custom) {
          drawPin(context, cursor + mark * 0.4, top + height / 2 - mark * 0.2, mark * 0.7, cluster.color, colors.edge)
          cursor += mark
        }
        context.fillStyle = colors.text
        context.textAlign = "left"
        context.textBaseline = "middle"
        context.fillText(cluster.label, cursor, top + height / 2 + 0.5 / scale)
        context.textAlign = "center"
        context.fillText("\u2212", left + width - pad - mark / 2, top + height / 2 + 0.5 / scale)
        labelRects.current.push({ id: halo.id, x: left, y: top, w: width, h: height })
      }
      context.restore()
    },
    [haloForce, plan, palette, colors],
  )

  /** Everything drawn under the lines and nodes; also moves the zoom fade of the lines along. */
  const paintUnder = useCallback(
    (context: CanvasRenderingContext2D, scale: number) => {
      const now = Date.now()
      const step = Math.min(now - lodClock.current, 50) / LOD_MS
      lodClock.current = now
      for (const link of liveRef.current.links) {
        if (link.lodTo === undefined) continue
        const from = link.lod ?? link.lodTo
        link.lod = from < link.lodTo ? Math.min(link.lodTo, from + step) : Math.max(link.lodTo, from - step)
      }
      paintClusterHalos(context, scale)
      paintHalos(context, scale)
    },
    [paintClusterHalos, paintHalos],
  )

  const paintParticle = useCallback(
    (x: number, y: number, _link: LinkObject<FlatNode, FlatLink>, context: CanvasRenderingContext2D, scale: number) => {
      const radius = PARTICLE_WIDTH / 2 / Math.sqrt(scale)
      context.beginPath()
      context.arc(x, y, radius, 0, 2 * Math.PI)
      context.shadowColor = colors.hot
      context.shadowBlur = PARTICLE_GLOW
      context.fillStyle = colors.hot
      context.fill()
      context.shadowBlur = 0
      context.lineWidth = 0.75 / scale
      context.strokeStyle = colors.ringOutline
      context.stroke()
    },
    [colors],
  )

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
      if (Math.max(link.lod ?? 1, smooth(link.hl)) < 0.5) return
      const text = Number.isInteger(link.shared) ? String(link.shared) : link.shared.toFixed(1)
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
      context.strokeStyle = colors.edge
      context.stroke()
      context.textAlign = "center"
      context.textBaseline = "middle"
      context.fillStyle = colors.text
      context.fillText(text, x, y + 0.5 / scale)
      context.globalAlpha = 1
    },
    [settings.showShared, settings.mode, palette, colors],
  )

  const cardCount = layerGraph.nodes.filter((node) => node.kind === "card").length
  const label = t("graph.canvasLabel", { cards: cardCount, links: displayGraph.links.length })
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
              linkDirectionalParticleWidth={PARTICLE_WIDTH}
              linkDirectionalParticleSpeed={0.008}
              linkDirectionalParticleColor={() => colors.hot}
              linkDirectionalParticleCanvasObject={paintParticle}
              onRenderFramePre={paintUnder}
              linkVisibility={linkShown}
              onZoom={(transform) => {
                zoomRef.current = transform.k
                applyLod()
              }}
              onBackgroundClick={(event) => {
                const point = graphRef.current?.screen2GraphCoords(event.offsetX, event.offsetY)
                if (!point) return
                const hit = labelRects.current.find(
                  (rect) => point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h,
                )
                if (!hit) return
                setFocusCluster(hit.id)
                toggleCluster(hit.id, false)
              }}
              linkCanvasObject={paintLinkLabel}
              linkCanvasObjectMode={() => "after"}
              minZoom={0.1}
              maxZoom={8}
              warmupTicks={firstLayout.current ? 30 : 0}
              cooldownTicks={300}
              cooldownTime={6000}
              d3AlphaDecay={decay}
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
                if (link && Math.max(link.lod ?? 1, smooth(link.hl)) < 0.3) return
                if (link) {
                  applyTarget({ kind: "link", source: endId(link.source as string | FlatNode), target: endId(link.target as string | FlatNode) })
                } else if (targetRef.current?.kind === "link") applyTarget(null)
              }}
              onNodeClick={(node) => {
                if (node.kind === "card") openCard(node.id)
                else if (node.kind === "cluster" && node.cluster) {
                  setFocusCluster(node.cluster.id)
                  toggleCluster(node.cluster.id, true)
                }
              }}
              onNodeDragEnd={(node) => {
                node.fx = undefined
                node.fy = undefined
                // A node let go inside a halo that is not its own is pushed out at once.
                haloForce.project(20)
                pulse(300)
                if (node.x !== undefined && node.y !== undefined) placed.set(node.id, { x: node.x, y: node.y })
              }}
              onEngineStop={() => {
                firstLayout.current = false
                haloForce.project(30)
                pulse(200)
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
            {filterKey ? t("graph.noMatch") : (cards?.length ?? 0) > 0 ? t("graph.hiddenEmpty") : t("graph.empty")}
          </p>
        )}

        {focused && direct && (
          <div
            role="group"
            aria-label={focused.label}
            className="absolute left-3 top-3 z-10 flex max-w-[calc(100%-1.5rem)] items-center gap-2 rounded-lg border border-line bg-card px-3 py-2 text-sm text-ink shadow-sm"
          >
            <span aria-hidden className="size-3 shrink-0 rounded-full" style={{ backgroundColor: focused.color }} />
            <span className="min-w-0 truncate font-medium">{focused.label}</span>
            {focused.custom && <span className="shrink-0 text-xs text-ink-soft">{t("graph.cluster.custom")}</span>}
            <button
              type="button"
              onClick={() => toggleCluster(focused.id)}
              className="shrink-0 rounded-md border border-line px-2 py-1 text-xs hover:bg-soft"
            >
              {expanded.has(focused.id) ? t("graph.cluster.collapse") : t("graph.cluster.expand")}
            </button>
            {focused.custom && focused.groupId && (
              <button
                type="button"
                onClick={() => setDialog({ open: true, id: focused.groupId })}
                className="shrink-0 rounded-md border border-line px-2 py-1 text-xs hover:bg-soft"
              >
                {t("graph.cluster.edit")}
              </button>
            )}
            <button
              type="button"
              onClick={() => setFocusCluster(null)}
              aria-label={t("graph.custom.close")}
              className="shrink-0 rounded-md px-1.5 py-1 text-xs text-ink-soft hover:bg-soft"
            >
              {"\u00d7"}
            </button>
          </div>
        )}

        <CustomGroupDialog
          open={dialog.open}
          group={editingGroup}
          defaultColor={nextCustomGroupColor(customGroups)}
          tagsInUse={tagsInUse}
          onSave={(group) => {
            saveCustomGroup(dialog.id ? { ...group, id: dialog.id } : group)
            setDialog({ open: false, id: null })
          }}
          onClose={() => setDialog({ open: false, id: null })}
        />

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
          clusters={{
            connections: view ? view.connections : { shown: 0, total: 0 },
            expandedCount: expanded.size,
            clusterCount: plan.clusters.length,
            onExpandAll: () => setOpen(plan.clusters.map((cluster) => cluster.id), true),
            onCollapseAll: () => setOpen([...expanded], false),
            customGroups,
            customCounts: plan.customCounts,
            onNewGroup: () => setDialog({ open: true, id: null }),
            onEditGroup: (id) => setDialog({ open: true, id }),
            onDeleteGroup: removeCustomGroupById,
          }}
          onChange={update}
          legend={legend}
        filterCounts={filterCounts}
        sphereLegend={sphereInfo}
        sphereFocus={focusedSphere}
        onSphereFocus={setSphereFocus}
        onFit={() => fit(FIT_MS)}
      />
    </div>
  )
}
