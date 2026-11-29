"use client"

import { Minus, Plus, RotateCcw } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useT } from "@/components/language-provider"
import { DIAGRAM_SCALE_MAX, DIAGRAM_SCALE_MIN, DIAGRAM_SCALE_STEP, type IkigaiCenter } from "@/lib/board-data"

/** The bar sits this far under the diagram, in screen pixels. */
const BAR_OFFSET = 20
/** Generous screen-pixel bounds of the bar, so the pointer never leaves the hover area on its way down to it. */
const BAR_REACH = 110
const BAR_HEIGHT = 48

/**
 * A small size control under a diagram, drawn at a constant size on screen.
 * Only the bar takes the pointer, so cards can still be dropped on the diagram.
 * With `revealOnHover` the bar fades in while the pointer is over the diagram or the bar, or while a button in it has the keyboard focus.
 * Touch devices have no hover, so the bar stays visible there.
 */
export function DiagramResize({
  center,
  half,
  scale,
  defaultScale,
  zoom,
  name,
  revealOnHover = false,
  toWorld,
  onScale,
  onReset,
}: {
  center: IkigaiCenter
  /** Distance from the center to the outer edge at the current size, in canvas pixels. */
  half: number
  scale: number
  defaultScale: number
  zoom: number
  /** Which diagram this resizes, as a short name for screen readers. */
  name: string
  revealOnHover?: boolean
  toWorld: (clientX: number, clientY: number) => { x: number; y: number }
  /** Receives the wanted size. The owner keeps it in range. */
  onScale: (scale: number) => void
  onReset: () => void
}) {
  const t = useT()
  const [pointerNear, setPointerNear] = useState(false)
  const area = useRef({ center, half, zoom, toWorld })
  const inverse = 1 / zoom
  const percent = Math.round(scale * 100)
  const atMin = scale <= DIAGRAM_SCALE_MIN
  const atMax = scale >= DIAGRAM_SCALE_MAX

  useEffect(() => {
    area.current = { center, half, zoom, toWorld }
  })

  useEffect(() => {
    if (!revealOnHover) return

    function handleMove(event: PointerEvent) {
      if (event.pointerType === "touch") return
      const { center: c, half: h, zoom: z, toWorld: toBoard } = area.current
      const point = toBoard(event.clientX, event.clientY)
      const reach = BAR_REACH / z
      const overDiagram = Math.abs(point.x - c.x) <= h && Math.abs(point.y - c.y) <= h
      const overBar =
        Math.abs(point.x - c.x) <= reach && point.y >= c.y + h && point.y <= c.y + h + (BAR_OFFSET + BAR_HEIGHT) / z
      setPointerNear(overDiagram || overBar)
    }

    function handleLeave() {
      setPointerNear(false)
    }

    document.addEventListener("pointermove", handleMove, { passive: true })
    document.documentElement.addEventListener("pointerleave", handleLeave)
    return () => {
      document.removeEventListener("pointermove", handleMove)
      document.documentElement.removeEventListener("pointerleave", handleLeave)
    }
  }, [revealOnHover])

  const buttonClass =
    "grid size-8 place-items-center rounded-md text-ink-soft transition-colors hover:bg-line/60 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink disabled:pointer-events-none disabled:opacity-40"
  const fadeClass =
    revealOnHover && !pointerNear
      ? "[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:focus-within:opacity-100"
      : ""

  return (
    <div
      role="group"
      data-board-control=""
      aria-label={t("diagram.size.group", { name })}
      className={`pointer-events-auto absolute z-[5001] flex items-center gap-0.5 rounded-lg border border-line bg-board/95 p-1 shadow-[0_12px_32px_-14px_rgba(35,39,43,0.45)] backdrop-blur transition-opacity duration-150 motion-reduce:transition-none ${fadeClass}`}
      style={{
        left: center.x,
        top: center.y + half + BAR_OFFSET * inverse,
        transform: `translate(-50%, 0) scale(${inverse})`,
        transformOrigin: "top center",
      }}
    >
      <button
        type="button"
        className={buttonClass}
        disabled={atMin}
        aria-label={t("diagram.size.smaller", { name })}
        onClick={() => onScale(scale - DIAGRAM_SCALE_STEP)}
      >
        <Minus aria-hidden="true" className="size-4" />
      </button>
      <output aria-live="polite" className="min-w-12 px-1 text-center text-sm tabular-nums text-ink">
        {percent}%
      </output>
      <button
        type="button"
        className={buttonClass}
        disabled={atMax}
        aria-label={t("diagram.size.larger", { name })}
        onClick={() => onScale(scale + DIAGRAM_SCALE_STEP)}
      >
        <Plus aria-hidden="true" className="size-4" />
      </button>
      <button
        type="button"
        className={buttonClass}
        disabled={scale === defaultScale}
        aria-label={t("diagram.size.reset", { name })}
        title={t("diagram.size.reset", { name })}
        onClick={onReset}
      >
        <RotateCcw aria-hidden="true" className="size-4" />
      </button>
    </div>
  )
}
