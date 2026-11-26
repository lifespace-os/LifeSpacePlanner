"use client"

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react"

export type DropResult = "moved" | "blocked" | "none"

export type DragInfo = { cardId: string; width: number; height: number }

type Options = {
  /** Called on release over a column other than the one the card came from. */
  onDrop: (cardId: string, columnId: string) => DropResult
  /** Holding the card near a screen edge asks for the neighbouring column. */
  onEdge: (direction: -1 | 1) => void
  /** The card goes back, so the column it came from is shown again. */
  onReturn: (columnId: string) => void
  onPicked: (cardId: string) => void
  onStays: (cardId: string, columnId: string) => void
}

type Session = {
  pointerId: number
  pointerType: string
  cardId: string
  originColumnId: string
  startX: number
  startY: number
  x: number
  y: number
  offsetX: number
  offsetY: number
  rect: DOMRect
  active: boolean
  settling: boolean
  longPress: number | undefined
  edgeTimer: number | undefined
  edgeSide: -1 | 0 | 1
}

const LONG_PRESS_MS = 250
const MOVE_SLOP = 6
const EDGE_ZONE = 36
const EDGE_HOLD_MS = 500
const SETTLE_MS = 180

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches

function columnAt(x: number, y: number) {
  const host = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-drop-column]")
  return host?.dataset.dropColumn ?? null
}

/**
 * Drag a card with Pointer Events, so one gesture works for a finger and for a mouse.
 * Touch starts after a short press that did not move; a mouse starts after a small movement.
 * The window listens for the whole gesture, because the card can leave the screen when the column changes.
 */
export function useCardDrag(options: Options) {
  const [drag, setDrag] = useState<DragInfo | null>(null)
  const [overColumn, setOverColumn] = useState<string | null>(null)
  const [edge, setEdge] = useState<-1 | 0 | 1>(0)
  const session = useRef<Session | null>(null)
  const ghost = useRef<HTMLElement | null>(null)
  const busy = useRef(false)
  const suppressClick = useRef(false)
  const latest = useRef(options)
  latest.current = options
  const handlers = useRef({
    move: (_event: PointerEvent) => {},
    up: (_event: PointerEvent) => {},
    cancel: (_event: PointerEvent) => {},
    menu: (_event: Event) => {},
  })

  const place = (node: HTMLElement, s: Session) => {
    node.style.transition = "none"
    node.style.opacity = "1"
    node.style.transform = `translate3d(${s.x - s.offsetX}px, ${s.y - s.offsetY}px, 0) scale(1.03)`
  }

  const animateTo = (node: HTMLElement, left: number, top: number, scale: number, opacity: number, done: () => void) => {
    const ms = reducedMotion() ? 0 : SETTLE_MS
    node.style.transition = ms ? `transform ${ms}ms ease-out, opacity ${ms}ms ease-out` : "none"
    node.style.transform = `translate3d(${left}px, ${top}px, 0) scale(${scale})`
    node.style.opacity = String(opacity)
    window.setTimeout(done, ms)
  }

  const clearTimers = (s: Session) => {
    window.clearTimeout(s.longPress)
    window.clearTimeout(s.edgeTimer)
    s.longPress = undefined
    s.edgeTimer = undefined
  }

  const detach = () => {
    window.removeEventListener("pointermove", handlers.current.move)
    window.removeEventListener("pointerup", handlers.current.up)
    window.removeEventListener("pointercancel", handlers.current.cancel)
    window.removeEventListener("contextmenu", handlers.current.menu)
  }

  const end = () => {
    const s = session.current
    if (s) clearTimers(s)
    detach()
    session.current = null
    busy.current = false
    setDrag(null)
    setOverColumn(null)
    setEdge(0)
    window.setTimeout(() => {
      suppressClick.current = false
    }, 300)
  }

  const activate = (s: Session) => {
    if (s.active || s.settling) return
    window.clearTimeout(s.longPress)
    s.longPress = undefined
    s.active = true
    busy.current = true
    suppressClick.current = true
    if ("vibrate" in navigator) navigator.vibrate(8)
    setDrag({ cardId: s.cardId, width: s.rect.width, height: s.rect.height })
    latest.current.onPicked(s.cardId)
  }

  const watchEdge = (s: Session) => {
    const side: -1 | 0 | 1 = s.x < EDGE_ZONE ? -1 : s.x > window.innerWidth - EDGE_ZONE ? 1 : 0
    if (side === s.edgeSide) return
    window.clearTimeout(s.edgeTimer)
    s.edgeTimer = undefined
    s.edgeSide = side
    setEdge(side)
    if (side === 0) return
    const tick = () => {
      latest.current.onEdge(side)
      s.edgeTimer = window.setTimeout(tick, EDGE_HOLD_MS)
    }
    s.edgeTimer = window.setTimeout(tick, EDGE_HOLD_MS)
  }

  const finish = (drop: boolean) => {
    const s = session.current
    if (!s || !s.active || s.settling) return
    s.settling = true
    clearTimers(s)
    setOverColumn(null)
    setEdge(0)
    const node = ghost.current
    const target = drop ? columnAt(s.x, s.y) : null
    const result: DropResult =
      target && target !== s.originColumnId ? latest.current.onDrop(s.cardId, target) : "none"

    if (!node) {
      end()
      return
    }

    if (result === "moved" && target) {
      const chip = document.querySelector<HTMLElement>(`[data-drop-chip="${CSS.escape(target)}"]`)
      const box = chip?.getBoundingClientRect()
      if (box) {
        animateTo(
          node,
          box.left + box.width / 2 - s.rect.width / 2,
          box.top + box.height / 2 - s.rect.height / 2,
          0.2,
          0,
          end,
        )
      } else {
        animateTo(node, s.x - s.offsetX, s.y - s.offsetY, 1, 0, end)
      }
      return
    }

    latest.current.onReturn(s.originColumnId)
    if (result === "none") latest.current.onStays(s.cardId, s.originColumnId)
    // Two frames: the column we came from has to be on screen before its card can be measured.
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => {
        const home = document.querySelector<HTMLElement>(`[data-card-id="${CSS.escape(s.cardId)}"]`)
        const box = home?.getBoundingClientRect() ?? s.rect
        animateTo(node, box.left, box.top, 1, 1, end)
      }),
    )
  }

  handlers.current = {
    move: (event) => {
      const s = session.current
      if (!s || event.pointerId !== s.pointerId || s.settling) return
      s.x = event.clientX
      s.y = event.clientY
      if (!s.active) {
        if (Math.hypot(s.x - s.startX, s.y - s.startY) <= MOVE_SLOP) return
        if (s.pointerType === "mouse") {
          activate(s)
        } else {
          // A finger that moved before the press finished is scrolling or swiping, not dragging.
          end()
        }
        return
      }
      if (ghost.current) place(ghost.current, s)
      const id = columnAt(s.x, s.y)
      const next = id && id !== s.originColumnId ? id : null
      setOverColumn((current) => (current === next ? current : next))
      watchEdge(s)
    },
    up: (event) => {
      const s = session.current
      if (!s || event.pointerId !== s.pointerId || s.settling) return
      if (s.active) {
        s.x = event.clientX
        s.y = event.clientY
        finish(true)
      } else {
        end()
      }
    },
    cancel: (event) => {
      const s = session.current
      if (!s || event.pointerId !== s.pointerId || s.settling) return
      if (s.active) finish(false)
      else end()
    },
    menu: (event) => event.preventDefault(),
  }

  /** The lifted copy. It takes over the pointer from the card, which may leave the screen. */
  const setGhost = useCallback((node: HTMLElement | null) => {
    ghost.current = node
    const s = session.current
    if (!node || !s) return
    try {
      node.setPointerCapture(s.pointerId)
    } catch {
      // The window keeps listening, so the drag still finishes.
    }
    place(node, s)
  }, [])

  const start = (event: ReactPointerEvent<HTMLElement>, cardId: string, columnId: string) => {
    if (session.current || !event.isPrimary) return
    if (event.pointerType === "mouse" && event.button !== 0) return
    const element = event.currentTarget
    const rect = element.getBoundingClientRect()
    const s: Session = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      cardId,
      originColumnId: columnId,
      startX: event.clientX,
      startY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      rect,
      active: false,
      settling: false,
      longPress: undefined,
      edgeTimer: undefined,
      edgeSide: 0,
    }
    session.current = s
    try {
      element.setPointerCapture(event.pointerId)
    } catch {
      // Without capture the window still sees the gesture.
    }
    window.addEventListener("pointermove", handlers.current.move)
    window.addEventListener("pointerup", handlers.current.up)
    window.addEventListener("pointercancel", handlers.current.cancel)
    window.addEventListener("contextmenu", handlers.current.menu)
    if (event.pointerType !== "mouse") s.longPress = window.setTimeout(() => activate(s), LONG_PRESS_MS)
  }

  useEffect(() => {
    // Registered early and not passive, so a held card can stop the page from scrolling under the finger.
    const block = (event: TouchEvent) => {
      if (busy.current && event.cancelable) event.preventDefault()
    }
    document.addEventListener("touchmove", block, { passive: false })
    return () => {
      document.removeEventListener("touchmove", block)
      const s = session.current
      if (s) clearTimers(s)
      detach()
      session.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return {
    drag,
    overColumn,
    edge,
    busy,
    setGhost,
    /** True right after a drag, so the release is not read as a tap that opens the card. */
    justDragged: () => suppressClick.current,
    bindCard: (cardId: string, columnId: string) => ({
      onPointerDown: (event: ReactPointerEvent<HTMLElement>) => start(event, cardId, columnId),
    }),
  }
}
