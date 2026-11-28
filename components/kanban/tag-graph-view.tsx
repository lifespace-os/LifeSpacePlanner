"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import dynamic from "next/dynamic"
import useSWR from "swr"
import clsx from "clsx"
import type { ForceGraphMethods, ForceGraphProps, LinkObject, NodeObject } from "react-force-graph-2d"
import { useLanguage } from "@/components/language-provider"
import {
  buildTagGraph,
  countTags,
  linkWidth,
  nodeRadius,
  overlayServerTags,
  tagKey,
  truncateTitle,
  type GraphCard,
  type GraphNode,
} from "@/lib/tag-graph"

type FlatNode = GraphNode & { x?: number; y?: number; fx?: number; fy?: number }
type FlatLink = { source: string | FlatNode; target: string | FlatNode; shared: number }
type GraphProps = ForceGraphProps<FlatNode, FlatLink> & { graphRef?: React.Ref<ForceGraphMethods<FlatNode, FlatLink>> }

/** The library is only fetched when the graph view opens, and never on the server: it needs a canvas. */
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

type WorkspaceResponse = { doc: { kanban?: { cards?: GraphCard[] } } | null }

const fetchWorkspace = async (url: string): Promise<WorkspaceResponse> => {
  const response = await fetch(url, { cache: "no-store" })
  if (!response.ok) throw new Error(String(response.status))
  return response.json()
}

/** Where each card was left, for this visit. A card dropped by hand keeps its fixed spot. */
const placed = new Map<string, { x: number; y: number; pinned: boolean }>()

type Palette = { ink: string; soft: string; line: string; board: string; accent: string }

const readPalette = (): Palette => {
  const style = getComputedStyle(document.documentElement)
  const read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback
  return {
    ink: read("--t-ink", "#23272b"),
    soft: read("--t-ink-soft", "#5f5b53"),
    line: read("--t-line", "#d8d2c4"),
    board: read("--t-board", "#faf7f0"),
    accent: read("--t-accent", "#2f6f5e"),
  }
}

/** The theme colors as the canvas needs them, read again when the theme changes. */
function usePalette(): Palette | null {
  const [palette, setPalette] = useState<Palette | null>(null)
  useEffect(() => {
    setPalette(readPalette())
    const observer = new MutationObserver(() => setPalette(readPalette()))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-mode", "class", "style"] })
    return () => observer.disconnect()
  }, [])
  return palette
}

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!)

const idOf = (end: string | FlatNode) => (typeof end === "string" ? end : end.id)

type Props = {
  cards: GraphCard[]
  onOpen: (cardId: string) => void
  /** Space the bottom-right toggle and the bottom-left add button take, so the legend never hides under them. */
  className?: string
}

/**
 * Cards as nodes, a link between any two that share a hashtag. Tags are read from the workspace API and
 * checked again every few seconds and when the window regains focus, so a retag made elsewhere shows up here
 * without a reload.
 */
export function TagGraphView({ cards, onOpen, className }: Props) {
  const { t } = useLanguage()
  const palette = usePalette()
  const frameRef = useRef<HTMLDivElement>(null)
  const graphRef = useRef<ForceGraphMethods<FlatNode, FlatLink> | null>(null)
  const fittedRef = useRef(false)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [hoverId, setHoverId] = useState<string | null>(null)
  const [selected, setSelected] = useState<Set<string>>(() => new Set())

  const { data } = useSWR("/api/workspace", fetchWorkspace, {
    refreshInterval: 15_000,
    revalidateOnFocus: true,
    keepPreviousData: true,
  })
  const serverCards = data?.doc?.kanban?.cards
  const liveCards = useMemo(() => overlayServerTags(cards, serverCards), [cards, serverCards])

  const tags = useMemo(() => countTags(liveCards), [liveCards])
  const selectedSignature = [...selected].sort().join(",")
  const signature = JSON.stringify([liveCards.map((card) => [card.id, card.title, card.hashtags ?? []]), selectedSignature])

  // The layout only restarts when the cards or the filter really changed, not on every poll.
  const built = useRef<{ signature: string; value: ReturnType<typeof makeData> } | null>(null)
  if (built.current?.signature !== signature) built.current = { signature, value: makeData(liveCards, selected) }
  const { data: graphData, neighbours, linkCount } = built.current.value

  useEffect(() => {
    fittedRef.current = false
  }, [selectedSignature])

  useEffect(() => {
    const frame = frameRef.current
    if (!frame) return
    const measure = () => setSize({ width: frame.clientWidth, height: frame.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(frame)
    return () => observer.disconnect()
  }, [])

  const focusId = hoverId
  const lit = useMemo(() => {
    if (!focusId) return null
    return new Set([focusId, ...(neighbours.get(focusId) ?? [])])
  }, [focusId, neighbours])

  const paintNode = useCallback(
    (node: NodeObject<FlatNode>, context: CanvasRenderingContext2D, scale: number) => {
      if (!palette || node.x === undefined || node.y === undefined) return
      const radius = nodeRadius(node.degree)
      const dimmed = lit !== null && !lit.has(node.id)
      const hovered = node.id === focusId
      context.globalAlpha = dimmed ? 0.15 : 1
      context.beginPath()
      context.arc(node.x, node.y, radius, 0, 2 * Math.PI)
      context.fillStyle = node.color ?? palette.soft
      context.fill()
      context.lineWidth = (hovered ? 2.5 : 1) / scale
      context.strokeStyle = hovered ? palette.accent : palette.ink
      if (!hovered) context.globalAlpha = dimmed ? 0.1 : 0.35
      context.stroke()
      context.globalAlpha = dimmed ? 0.15 : 1

      const showLabel = hovered || (lit?.has(node.id) ?? false) || scale >= 1.6
      if (showLabel) {
        const fontSize = 12 / scale
        context.font = `${fontSize}px ui-sans-serif, system-ui, sans-serif`
        context.textAlign = "center"
        context.textBaseline = "top"
        const label = hovered ? node.title : truncateTitle(node.title)
        const width = context.measureText(label).width
        const top = node.y + radius + 2 / scale
        context.fillStyle = palette.board
        context.globalAlpha = dimmed ? 0.1 : 0.8
        context.fillRect(node.x - width / 2 - 2 / scale, top - 1 / scale, width + 4 / scale, fontSize + 2 / scale)
        context.globalAlpha = dimmed ? 0.15 : 1
        context.fillStyle = palette.ink
        context.fillText(label, node.x, top)
      }
      context.globalAlpha = 1
    },
    [palette, lit, focusId],
  )

  const paintHitArea = useCallback((node: NodeObject<FlatNode>, color: string, context: CanvasRenderingContext2D) => {
    if (node.x === undefined || node.y === undefined) return
    context.fillStyle = color
    context.beginPath()
    context.arc(node.x, node.y, nodeRadius(node.degree) + 4, 0, 2 * Math.PI)
    context.fill()
  }, [])

  const linkColor = useCallback(
    (link: LinkObject<FlatNode, FlatLink>) => {
      const base = palette?.soft ?? "#888"
      if (!lit) return withAlpha(base, 0.55)
      const touching = lit.has(idOf(link.source as string | FlatNode)) && lit.has(idOf(link.target as string | FlatNode))
      return withAlpha(touching ? (palette?.accent ?? base) : base, touching ? 0.9 : 0.08)
    },
    [palette, lit],
  )

  const remember = (node: NodeObject<FlatNode>, pinned: boolean) => {
    if (node.x === undefined || node.y === undefined) return
    if (pinned) {
      node.fx = node.x
      node.fy = node.y
    }
    placed.set(node.id, { x: node.x, y: node.y, pinned })
  }

  const toggleTag = (tag: string) =>
    setSelected((previous) => {
      const next = new Set(previous)
      const key = tagKey(tag)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  const label = t("graph.canvasLabel", { cards: graphData.nodes.length, links: linkCount })

  return (
    <div className={clsx("relative min-h-0 flex-1 overflow-hidden", className)}>
      <div ref={frameRef} role="img" aria-label={label} className="absolute inset-0 touch-none">
        {palette && size.width > 0 && graphData.nodes.length > 0 && (
          <ForceGraph
            graphRef={graphRef}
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
            linkWidth={(link) => linkWidth(link.shared)}
            minZoom={0.2}
            maxZoom={8}
            warmupTicks={40}
            cooldownTicks={120}
            d3AlphaDecay={0.06}
            d3VelocityDecay={0.35}
            enableNodeDrag
            enableZoomInteraction
            enablePanInteraction
            onNodeHover={(node) => setHoverId(node ? node.id : null)}
            onNodeClick={(node) => onOpen(node.id)}
            onNodeDrag={(node) => remember(node, true)}
            onNodeDragEnd={(node) => remember(node, true)}
            onEngineStop={() => {
              for (const node of graphData.nodes as FlatNode[]) remember(node, node.fx !== undefined)
              if (!fittedRef.current) {
                fittedRef.current = true
                graphRef.current?.zoomToFit(300, 48)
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

      {graphData.nodes.length === 0 && (
        <p className="absolute inset-0 flex items-center justify-center px-6 text-center text-sm text-ink-soft">
          {selected.size > 0 ? t("graph.noMatch") : t("graph.empty")}
        </p>
      )}
      {graphData.nodes.length > 0 && !palette && (
        <p role="status" className="absolute inset-0 flex items-center justify-center text-sm text-ink-soft">
          {t("graph.loading")}
        </p>
      )}
    </div>
  )
}

function makeData(cards: GraphCard[], selected: ReadonlySet<string>) {
  const graph = buildTagGraph(cards, selected)
  const neighbours = new Map<string, Set<string>>()
  for (const link of graph.links) {
    if (!neighbours.has(link.source)) neighbours.set(link.source, new Set())
    if (!neighbours.has(link.target)) neighbours.set(link.target, new Set())
    neighbours.get(link.source)!.add(link.target)
    neighbours.get(link.target)!.add(link.source)
  }
  const nodes: FlatNode[] = graph.nodes.map((node) => {
    const spot = placed.get(node.id)
    if (!spot) return { ...node }
    return spot.pinned ? { ...node, x: spot.x, y: spot.y, fx: spot.x, fy: spot.y } : { ...node, x: spot.x, y: spot.y }
  })
  const links: FlatLink[] = graph.links.map((link) => ({ ...link }))
  return { data: { nodes, links }, neighbours, linkCount: graph.links.length }
}

/** The canvas takes any CSS color, so a theme color is mixed with transparency instead of parsed. */
function withAlpha(color: string, alpha: number): string {
  return `color-mix(in srgb, ${color} ${Math.round(alpha * 100)}%, transparent)`
}
