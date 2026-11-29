"use client"

import { Minus, Plus, RotateCcw } from "lucide-react"
import { useRef, type KeyboardEvent, type PointerEvent } from "react"
import { useT } from "@/components/language-provider"
import { DIAGRAM_SCALE_MAX, DIAGRAM_SCALE_MIN, DIAGRAM_SCALE_STEP, type IkigaiCenter } from "@/lib/board-data"

const DIAGONAL = Math.SQRT1_2

type Drag = { pointerId: number; startDistance: number; startScale: number }

/**
 * The resize handle on the outer edge of a diagram, and a small size control under it.
 * Both are drawn at a constant size on screen. Only they take the pointer, so cards can still be dropped on the diagram.
 */
export function DiagramResize({
  center,
  half,
  scale,
  defaultScale,
  zoom,
  name,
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
  toWorld: (clientX: number, clientY: number) => { x: number; y: number }
  /** Receives the wanted size. The owner keeps it in range. */
  onScale: (scale: number) => void
  onReset: () => void
}) {
  const t = useT()
  const drag = useRef<Drag | null>(null)
  const inverse = 1 / zoom
  const percent = Math.round(scale * 100)
  const atMin = scale <= DIAGRAM_SCALE_MIN
  const atMax = scale >= DIAGRAM_SCALE_MAX

  function distanceFromCenter(clientX: number, clientY: number) {
    const point = toWorld(clientX, clientY)
    return Math.hypot(point.x - center.x, point.y - center.y)
  }

  function handleDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return
    const startDistance = distanceFromCenter(event.clientX, event.clientY)
    if (startDistance < 1) return
    event.stopPropagation()
    drag.current = { pointerId: event.pointerId, startDistance, startScale: scale }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function handleMove(event: PointerEvent<HTMLDivElement>) {
    const state = drag.current
    if (!state || state.pointerId !== event.pointerId) return
    onScale((state.startScale * distanceFromCenter(event.clientX, event.clientY)) / state.startDistance)
  }

  function handleEnd(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId === event.pointerId) drag.current = null
  }

  function handleKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "ArrowRight" || event.key === "ArrowUp") onScale(scale + DIAGRAM_SCALE_STEP)
    else if (event.key === "ArrowLeft" || event.key === "ArrowDown") onScale(scale - DIAGRAM_SCALE_STEP)
    else if (event.key === "Home") onScale(DIAGRAM_SCALE_MIN)
    else if (event.key === "End") onScale(DIAGRAM_SCALE_MAX)
    else return
    event.preventDefault()
  }

  const buttonClass =
    "grid size-8 place-items-center rounded-md text-ink-soft transition-colors hover:bg-line/60 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink disabled:pointer-events-none disabled:opacity-40"

  return (
    <>
      <div
        role="slider"
        tabIndex={0}
        data-board-control=""
        aria-label={t("diagram.size.handle", { name })}
        aria-orientation="horizontal"
        aria-valuemin={Math.round(DIAGRAM_SCALE_MIN * 100)}
        aria-valuemax={Math.round(DIAGRAM_SCALE_MAX * 100)}
        aria-valuenow={percent}
        aria-valuetext={`${percent}%`}
        onPointerDown={handleDown}
        onPointerMove={handleMove}
        onPointerUp={handleEnd}
        onPointerCancel={handleEnd}
        onKeyDown={handleKey}
        className="pointer-events-auto absolute z-[5001] grid size-7 cursor-nwse-resize touch-none place-items-center rounded-full border-2 border-ink bg-board shadow-[0_6px_16px_-6px_rgba(35,39,43,0.55)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        style={{
          left: center.x + half * DIAGONAL,
          top: center.y + half * DIAGONAL,
          transform: `translate(-50%, -50%) scale(${inverse})`,
        }}
      >
        <span aria-hidden="true" className="size-2 rounded-full bg-ink" />
      </div>

      <div
        role="group"
        data-board-control=""
        aria-label={t("diagram.size.group", { name })}
        className="pointer-events-auto absolute z-[5001] flex items-center gap-0.5 rounded-lg border border-line bg-board/95 p-1 shadow-[0_12px_32px_-14px_rgba(35,39,43,0.45)] backdrop-blur"
        style={{
          left: center.x,
          top: center.y + half + 20 * inverse,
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
    </>
  )
}
