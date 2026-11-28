"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import dynamic from "next/dynamic"
import useSWR from "swr"
import clsx from "clsx"
import type { ForceGraphMethods, ForceGraphProps, LinkObject, NodeObject } from "react-force-graph-2d"
import { CardEditor } from "@/components/kanban/card-editor"
import { useKanban } from "@/components/kanban/kanban-provider"
import { useLanguage } from "@/components/language-provider"
import { draftOf, sameDraft } from "@/lib/kanban-data"
import {
  buildTagGraph,
  cardsFromWorkspace,
  countTags,
  initialSpot,
  linkWidth,
  nodeRadius,
  tagKey,
  truncateTitle,
  type GraphNode,
} from "@/lib/tag-graph"

type FlatNode = GraphNode & { x?: number; y?: number; fx?: number; fy?: number }
type FlatLink = { source: string | FlatNode; target: string | FlatNode; shared: number }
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

const fetchWorkspace = async (url: string): Promise<unknown> => {
  const response = await fetch(url, { cache: "no-store" })
  if (!response.ok) throw new Error(String(response.status))
  return response.json()
}

/** Where each card was left during this visit. A card dropped by hand keeps its fixed spot. */
const placed = new Map<string, { x: number; y: number; pinned: boolean }>()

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

const idOf = (end: string | FlatNode) => (typeof end === "string" ? end : end.id)

/** The canvas takes any CSS color, so a theme color is mixed with transparency instead of parsed. */
const withAlpha = (color: string, alpha: number) =>
  `color-mix(in srgb, ${color} ${Math.round(alpha * 100)}%, transparent)`

type Size = { width: number; height: number }

/**
 * The whiteboard's tag graph. Cards are nodes and two cards are joined when they share a hashtag. The tags come
 * from GET /api/workspace, read again every few seconds and when the window regains focus, so a retag made
 * elsewhere shows up without a reload. It fills its parent, which must have a definite height.
 */
export function TagGraphView() {
  const { t } = useLanguage()
  const palette = usePalette()
  const { cards: localCards, openId, openCard, closeCard, drafts, editDraft, revertDraft, saveDraft } = useKanban()
  const frameRef = useRef<HTMLDivElement>(null)
  const graphRef = useRef<ForceGraphMethods<FlatNode, FlatLink> | null>(null)
  const fittedRef = useRef(false)
  const [size, setSize] = useState<Size>({ width: 0, height: 0 })
  const [hoverId, setHoverId] = useState<string | null>(null)
  const [selected, setSelected] = useState<Set<string>>(() => new Set())

  const { data, error } = useSWR(WORKSPACE_URL, fetchWorkspace, {
    refreshInterval: REFRESH_MS,
    revalidateOnFocus: true,
    keepPreviousData: true,
  })
  const cards = useMemo(() => (data === undefined ? null : cardsFromWorkspace(data)), [data])

  const tags = useMemo(() => countTags(cards ?? []), [cards])
  const selectedSignature = [...selected].sort().join(",")
  const signature = JSON.stringify([(cards ?? []).map((card) => [card.id, card.title, card.hashtags]), selectedSignature])

  // The simulation restarts only when the cards or the filter really changed, not on every poll.
  const built = useRef<{ signature: string; value: ReturnType<typeof makeData> } | null>(null)
  if (built.current?.signature !== signature) built.current = { signature, value: makeData(cards ?? [], selected) }
  const { data: graphData, neighbours, linkCount } = built.current.value
  const nodeCount = graphData.nodes.length

  useEffect(() => {
    fittedRef.current = false
  }, [signature])

  const fit = useCallback((duration: number) => {
    graphRef.current?.zoomToFit(duration, 48)
  }, [])

  useEffect(() => {
    const frame = frameRef.current
    if (!frame) return
    const measure = () => {
      const rect = frame.getBoundingClientRect()
      setSize((previous) =>
        previous.width === Math.floor(rect.width) && previous.height === Math.floor(rect.height)
          ? previous
          : { width: Math.floor(rect.width), height: Math.floor(rect.height) },
      )
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(frame)
    return () => observer.disconnect()
  }, [])

  const ready = size.width > 0 && size.height > 0

  // Once the area has a real size, and whenever the set of nodes changes, fit the picture a moment later (the
  // library mounts asynchronously, so the first try can find no graph yet).
  useEffect(() => {
    if (!ready || nodeCount === 0) return
    const timers = [80, 400, 1200].map((delay) => window.setTimeout(() => fit(0), delay))
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [ready, nodeCount, size.width, size.height, fit])

  // Dense clusters would collapse into a blob under the default forces, so links are weak and nodes push apart.
  const tuneForces = useCallback(() => {
    const graph = graphRef.current
    if (!graph) return
    const link = graph.d3Force("link") as
      | { distance?: (value: number) => unknown; strength?: (value: (l: FlatLink) => number) => unknown }
      | undefined
    link?.distance?.(46)
    link?.strength?.((l) => Math.min(0.12, 0.012 + 0.012 * l.shared))
    const charge = graph.d3Force("charge") as
      | { strength?: (value: number) => unknown; distanceMax?: (value: number) => unknown }
      | undefined
    charge?.strength?.(-34)
    charge?.distanceMax?.(260)
  }, [])

  const focusId = hoverId
  const lit = useMemo(() => {
    if (!focusId) return null
    return new Set([focusId, ...(neighbours.get(focusId) ?? [])])
  }, [focusId, neighbours])

  const paintNode = useCallback(
    (node: NodeObject<FlatNode>, context: CanvasRenderingContext2D, scale: number) => {
      if (node.x === undefined || node.y === undefined) return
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

      if (hovered || (lit?.has(node.id) ?? false) || scale >= 1.6) {
        const fontSize = 12 / scale
        context.font = `${fontSize}px ui-sans-serif, system-ui, sans-serif`
        context.textAlign = "center"
        context.textBaseline = "top"
        const text = hovered ? node.title : truncateTitle(node.title)
        const width = context.measureText(text).width
        const top = node.y + radius + 2 / scale
        context.fillStyle = palette.board
        context.globalAlpha = dimmed ? 0.1 : 0.8
        context.fillRect(node.x - width / 2 - 2 / scale, top - 1 / scale, width + 4 / scale, fontSize + 2 / scale)
        context.globalAlpha = dimmed ? 0.15 : 1
        context.fillStyle = palette.ink
        context.fillText(text, node.x, top)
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

  const linkColors = useMemo(
    () => ({
      rest: withAlpha(palette.soft, linkCount > 3000 ? 0.18 : 0.45),
      faded: withAlpha(palette.soft, 0.04),
      lit: withAlpha(palette.accent, 0.9),
    }),
    [palette, linkCount],
  )
  const linkColor = useCallback(
    (link: LinkObject<FlatNode, FlatLink>) => {
      if (!lit) return linkColors.rest
      const touching = lit.has(idOf(link.source as string | FlatNode)) && lit.has(idOf(link.target as string | FlatNode))
      return touching ? linkColors.lit : linkColors.faded
    },
    [lit, linkColors],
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

  const label = t("graph.canvasLabel", { cards: nodeCount, links: linkCount })
  const openCardData = openId ? (localCards.find((item) => item.id === openId) ?? null) : null

  return (
    <div className="relative h-full min-h-0 w-full overflow-hidden bg-board">
      <div ref={frameRef} role="img" aria-label={label} className="absolute inset-0 touch-none">
        {ready && nodeCount > 0 && (
          <ForceGraph
            graphRef={(instance) => {
              graphRef.current = instance
              if (instance) tuneForces()
            }}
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
            minZoom={0.1}
            maxZoom={8}
            warmupTicks={linkCount > 3000 ? 20 : 40}
            cooldownTicks={120}
            d3AlphaDecay={0.06}
            d3VelocityDecay={0.4}
            enableNodeDrag
            enableZoomInteraction
            enablePanInteraction
            onNodeHover={(node) => setHoverId(node ? node.id : null)}
            onNodeClick={(node) => openCard(node.id)}
            onNodeDrag={(node) => remember(node, true)}
            onNodeDragEnd={(node) => remember(node, true)}
            onEngineStop={() => {
              for (const node of graphData.nodes) remember(node, node.fx !== undefined)
              if (!fittedRef.current) {
                fittedRef.current = true
                fit(300)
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
      {cards !== null && nodeCount === 0 && (
        <p role="status" className="absolute inset-0 flex items-center justify-center px-6 text-center text-sm text-ink-soft">
          {selected.size > 0 ? t("graph.noMatch") : t("graph.empty")}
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
  )
}

function makeData(cards: Parameters<typeof buildTagGraph>[0], selected: ReadonlySet<string>) {
  const graph = buildTagGraph(cards, selected)
  const neighbours = new Map<string, Set<string>>()
  for (const link of graph.links) {
    if (!neighbours.has(link.source)) neighbours.set(link.source, new Set())
    if (!neighbours.has(link.target)) neighbours.set(link.target, new Set())
    neighbours.get(link.source)!.add(link.target)
    neighbours.get(link.target)!.add(link.source)
  }
  const nodes: FlatNode[] = graph.nodes.map((node, index) => {
    const spot = placed.get(node.id)
    if (!spot) return { ...node, ...initialSpot(index) }
    return spot.pinned ? { ...node, x: spot.x, y: spot.y, fx: spot.x, fy: spot.y } : { ...node, x: spot.x, y: spot.y }
  })
  const links: FlatLink[] = graph.links.map((link) => ({ ...link }))
  return { data: { nodes, links }, neighbours, linkCount: graph.links.length }
}
