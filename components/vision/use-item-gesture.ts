"use client"

import { useRef, useState } from "react"

type Move = { pointerId: number; startX: number; startY: number; originX: number; originY: number; moved: boolean }
type Size = { pointerId: number; startX: number; originWidth: number }

const DRAG_THRESHOLD = 4

/**
 * Drags one item freely. The board is not a grid, so the item goes exactly where the pointer takes it. The place is
 * shown while dragging and saved once, when the pointer is let go.
 */
export function useMoveGesture({
  x,
  y,
  zoom,
  onStart,
  onCommit,
}: {
  x: number
  y: number
  zoom: number
  onStart: () => void
  onCommit: (x: number, y: number) => void
}) {
  const gesture = useRef<Move | null>(null)
  const [preview, setPreview] = useState<{ x: number; y: number } | null>(null)

  return {
    spot: preview ?? { x, y },
    dragging: preview !== null,
    handlers: {
      onPointerDown(event: React.PointerEvent<HTMLElement>) {
        if (event.button !== 0) return
        event.stopPropagation()
        onStart()
        gesture.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, originX: x, originY: y, moved: false }
      },
      onPointerMove(event: React.PointerEvent<HTMLElement>) {
        const state = gesture.current
        if (!state || state.pointerId !== event.pointerId) return
        const dx = event.clientX - state.startX
        const dy = event.clientY - state.startY
        if (!state.moved) {
          if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return
          state.moved = true
          event.currentTarget.setPointerCapture(event.pointerId)
        }
        setPreview({ x: state.originX + dx / zoom, y: state.originY + dy / zoom })
      },
      onPointerUp: end,
      onPointerCancel: end,
    },
  }

  function end(event: React.PointerEvent<HTMLElement>) {
    const state = gesture.current
    if (!state || state.pointerId !== event.pointerId) return
    gesture.current = null
    if (state.moved && event.type === "pointerup") {
      onCommit(state.originX + (event.clientX - state.startX) / zoom, state.originY + (event.clientY - state.startY) / zoom)
    }
    setPreview(null)
  }
}

/** Resizes one item from its corner. The width is shown while dragging and saved when the pointer is let go. */
export function useResizeGesture({
  width,
  zoom,
  min,
  max,
  onCommit,
}: {
  width: number
  zoom: number
  min: number
  max: number
  onCommit: (width: number) => void
}) {
  const gesture = useRef<Size | null>(null)
  const [preview, setPreview] = useState<number | null>(null)

  const widthFor = (state: Size, clientX: number) =>
    Math.min(max, Math.max(min, state.originWidth + (clientX - state.startX) / zoom))

  return {
    width: preview ?? width,
    resizing: preview !== null,
    handlers: {
      onPointerDown(event: React.PointerEvent<HTMLElement>) {
        if (event.button !== 0) return
        event.stopPropagation()
        event.currentTarget.setPointerCapture(event.pointerId)
        gesture.current = { pointerId: event.pointerId, startX: event.clientX, originWidth: width }
        setPreview(width)
      },
      onPointerMove(event: React.PointerEvent<HTMLElement>) {
        const state = gesture.current
        if (!state || state.pointerId !== event.pointerId) return
        setPreview(widthFor(state, event.clientX))
      },
      onPointerUp(event: React.PointerEvent<HTMLElement>) {
        const state = gesture.current
        if (!state || state.pointerId !== event.pointerId) return
        gesture.current = null
        onCommit(widthFor(state, event.clientX))
        setPreview(null)
      },
      onPointerCancel(event: React.PointerEvent<HTMLElement>) {
        if (gesture.current?.pointerId !== event.pointerId) return
        gesture.current = null
        setPreview(null)
      },
    },
  }
}
