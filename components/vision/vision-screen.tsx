"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import clsx from "clsx"
import { BringToFront, Eye, EyeOff, ImagePlus, SendToBack, Trash2 } from "lucide-react"
import { useGoals } from "@/components/goals-provider"
import { useKanban } from "@/components/kanban/kanban-provider"
import { useLanguage } from "@/components/language-provider"
import { FreeImage } from "@/components/vision/free-image"
import { measureImage } from "@/components/vision/measure-image"
import { useVision } from "@/components/vision/vision-provider"
import { VisionTile, type TileFace } from "@/components/vision/vision-tile"
import { ZoomControls } from "@/components/whiteboard/zoom-controls"
import { getCardColor, MAX_ZOOM, MIN_ZOOM, type View } from "@/lib/board-data"
import { resultKey } from "@/lib/kanban-data"
import { IMAGE_ACCEPT, storeImage, type StoreFailure } from "@/lib/media"
import { filesFromClipboard, imageFiles, importImages, layerOf, type VisionRef } from "@/lib/vision"

const ZOOM_STEP = 1.25
const GRID = 22
const FIT_PADDING = { top: 90, right: 60, bottom: 110, left: 60 }
const NOTICE_MS = 5000

const FAILURE_KEY: Record<StoreFailure, "whiteboard.image.wrongType" | "whiteboard.image.tooLarge" | "whiteboard.image.failed"> = {
  type: "whiteboard.image.wrongType",
  size: "whiteboard.image.tooLarge",
  failed: "whiteboard.image.failed",
}

function clampZoom(zoom: number) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))
}

type Pan = { pointerId: number; lastX: number; lastY: number }

const toolButton =
  "flex size-9 items-center justify-center rounded-lg text-ink-soft transition-colors hover:bg-desk hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
const barClass =
  "pointer-events-auto flex items-center gap-0.5 rounded-xl border border-line bg-board/95 p-1 shadow-[0_12px_32px_-14px_rgba(35,39,43,0.45)] backdrop-blur"

export function VisionScreen() {
  const { t } = useLanguage()
  const { notes, setNotes } = useGoals()
  const { cards, setCards } = useKanban()
  const { items, images, qualifying, move, resize, layer, remove, restore, addImage } = useVision()

  const [view, setViewState] = useState<View>({ x: 0, y: 0, zoom: 1 })
  const [panning, setPanning] = useState(false)
  const [selected, setSelected] = useState<VisionRef | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [adding, setAdding] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [hiddenOpen, setHiddenOpen] = useState(false)
  const viewRef = useRef(view)
  const viewportRef = useRef<HTMLDivElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const pan = useRef<Pan | null>(null)
  const fitted = useRef(false)

  const updateView = useCallback((change: (previous: View) => View) => {
    const next = change(viewRef.current)
    viewRef.current = next
    setViewState(next)
  }, [])

  const zoomAt = useCallback(
    (factor: number, clientX: number, clientY: number) => {
      const rect = viewportRef.current?.getBoundingClientRect()
      const sx = clientX - (rect?.left ?? 0)
      const sy = clientY - (rect?.top ?? 0)
      updateView((v) => {
        const zoom = clampZoom(v.zoom * factor)
        if (zoom === v.zoom) return v
        const wx = (sx - v.x) / v.zoom
        const wy = (sy - v.y) / v.zoom
        return { zoom, x: sx - wx * zoom, y: sy - wy * zoom }
      })
    },
    [updateView],
  )

  const zoomAtCenter = useCallback(
    (factor: number) => {
      const rect = viewportRef.current?.getBoundingClientRect()
      if (rect) zoomAt(factor, rect.left + rect.width / 2, rect.top + rect.height / 2)
    },
    [zoomAt],
  )

  const toBoard = useCallback((clientX: number, clientY: number) => {
    const rect = viewportRef.current?.getBoundingClientRect()
    const v = viewRef.current
    return { x: (clientX - (rect?.left ?? 0) - v.x) / v.zoom, y: (clientY - (rect?.top ?? 0) - v.y) / v.zoom }
  }, [])

  const viewCenter = useCallback(() => {
    const rect = viewportRef.current?.getBoundingClientRect()
    return rect ? toBoard(rect.left + rect.width / 2, rect.top + rect.height / 2) : { x: 0, y: 0 }
  }, [toBoard])

  const fitAll = useCallback(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    const tiles = viewport.querySelectorAll<HTMLElement>("[data-vision-tile]")
    if (tiles.length === 0) {
      updateView(() => ({ x: viewport.clientWidth / 2, y: viewport.clientHeight / 2, zoom: 1 }))
      return
    }
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const tile of tiles) {
      minX = Math.min(minX, tile.offsetLeft)
      minY = Math.min(minY, tile.offsetTop)
      maxX = Math.max(maxX, tile.offsetLeft + tile.offsetWidth)
      maxY = Math.max(maxY, tile.offsetTop + tile.offsetHeight)
    }
    const availW = Math.max(200, viewport.clientWidth - FIT_PADDING.left - FIT_PADDING.right)
    const availH = Math.max(200, viewport.clientHeight - FIT_PADDING.top - FIT_PADDING.bottom)
    const zoom = clampZoom(Math.min(availW / (maxX - minX), availH / (maxY - minY), 1))
    updateView(() => ({
      zoom,
      x: FIT_PADDING.left + (availW - (maxX - minX) * zoom) / 2 - minX * zoom,
      y: FIT_PADDING.top + (availH - (maxY - minY) * zoom) / 2 - minY * zoom,
    }))
  }, [updateView])

  const faces = useMemo(() => {
    const map = new Map<string, TileFace>()
    for (const note of notes) {
      if (!qualifying.has(note.id) || !note.image) continue
      const color = getCardColor(note.color)
      map.set(note.id, {
        kind: "note",
        words: note.text,
        image: note.image,
        fill: color.fill,
        edge: color.edge,
        dark: color.dark,
      })
    }
    for (const card of cards) {
      if (!qualifying.has(card.id) || !card.image) continue
      map.set(card.id, { kind: "task", words: card.title, image: card.image, fill: undefined, edge: undefined, dark: false })
    }
    return map
  }, [notes, cards, qualifying])

  const tiles = useMemo(
    () =>
      items.flatMap((item, index) =>
        !item.hidden && faces.has(item.cardId) ? [{ item, face: faces.get(item.cardId)!, z: layerOf(item, index) }] : [],
      ),
    [items, faces],
  )
  const hiddenTiles = useMemo(
    () => items.flatMap((item) => (item.hidden && faces.has(item.cardId) ? [{ item, face: faces.get(item.cardId)! }] : [])),
    [items, faces],
  )

  const entryCount = tiles.length + images.length
  useEffect(() => {
    if (fitted.current || entryCount === 0) return
    fitted.current = true
    fitAll()
  }, [entryCount, fitAll])

  useEffect(() => {
    if (hiddenTiles.length === 0) setHiddenOpen(false)
  }, [hiddenTiles.length])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), NOTICE_MS)
    return () => window.clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    function handleWheel(event: WheelEvent) {
      if ((event.target as HTMLElement).closest("textarea")) return
      event.preventDefault()
      const intensity = event.ctrlKey ? 0.01 : 0.0015
      const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY
      zoomAt(Math.exp(-delta * intensity), event.clientX, event.clientY)
    }
    viewport.addEventListener("wheel", handleWheel, { passive: false })
    return () => viewport.removeEventListener("wheel", handleWheel)
  }, [zoomAt])

  /** Dropping, picking and pasting all come here. Each picture lands as a free item, never as a card. */
  const bring = useCallback(
    async (files: File[], center: { x: number; y: number }) => {
      if (files.length === 0) return
      fitted.current = true
      setNotice(null)
      setAdding(true)
      const result = await importImages(files, {
        store: storeImage,
        measure: measureImage,
        add: (spec, index) => addImage(spec, center, index),
      })
      setAdding(false)
      if (result.failure) setNotice(t(FAILURE_KEY[result.failure]))
    },
    [addImage, t],
  )

  useEffect(() => {
    function handlePaste(event: ClipboardEvent) {
      if ((event.target as HTMLElement | null)?.closest("input, textarea, select, [contenteditable='true']")) return
      const files = filesFromClipboard(event.clipboardData)
      if (files.length === 0) return
      event.preventDefault()
      void bring(files, viewCenter())
    }
    document.addEventListener("paste", handlePaste)
    return () => document.removeEventListener("paste", handlePaste)
  }, [bring, viewCenter])

  const setWords = useCallback(
    (cardId: string, kind: TileFace["kind"], words: string) => {
      const next = words.trim()
      if (!next) return
      if (kind === "note") {
        setNotes((previous) => previous.map((note) => (note.id === cardId && note.text !== next ? { ...note, text: next } : note)))
        return
      }
      setCards((previous) => {
        const task = previous.find((card) => card.id === cardId)
        if (!task || task.title === next) return previous
        const key = resultKey(task)
        return previous.map((card) => (resultKey(card) === key ? { ...card, title: next } : card))
      })
    },
    [setNotes, setCards],
  )

  const removeEntry = useCallback(
    (ref: VisionRef) => {
      remove(ref)
      setSelected(null)
    },
    [remove],
  )

  function handlePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 && event.button !== 1) return
    if ((event.target as HTMLElement).closest("[data-vision-tile], [data-board-control]")) return
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    setSelected(null)
    pan.current = { pointerId: event.pointerId, lastX: event.clientX, lastY: event.clientY }
    event.currentTarget.setPointerCapture(event.pointerId)
    setPanning(true)
  }

  function handlePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const state = pan.current
    if (!state || state.pointerId !== event.pointerId) return
    const dx = event.clientX - state.lastX
    const dy = event.clientY - state.lastY
    state.lastX = event.clientX
    state.lastY = event.clientY
    updateView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }))
  }

  function handlePointerEnd(event: React.PointerEvent<HTMLDivElement>) {
    if (pan.current?.pointerId !== event.pointerId) return
    pan.current = null
    setPanning(false)
  }

  function handleDragOver(event: React.DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes("Files")) return
    event.preventDefault()
    event.dataTransfer.dropEffect = "copy"
    setDragOver(true)
  }

  function handleDrop(event: React.DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes("Files")) return
    event.preventDefault()
    setDragOver(false)
    const files = imageFiles(Array.from(event.dataTransfer.files))
    if (files.length === 0) {
      setNotice(t("whiteboard.image.wrongType"))
      return
    }
    void bring(files, toBoard(event.clientX, event.clientY))
  }

  function handlePick(event: React.ChangeEvent<HTMLInputElement>) {
    const files = imageFiles(Array.from(event.target.files ?? []))
    event.target.value = ""
    void bring(files, viewCenter())
  }

  const gridSize = GRID * view.zoom
  const selectedItem = selected?.kind === "card" ? tiles.find((tile) => tile.item.id === selected.id) : undefined
  const selectedImage = selected?.kind === "image" ? images.find((image) => image.id === selected.id) : undefined
  const hasSelection = Boolean(selectedItem ?? selectedImage)
  const isEmpty = tiles.length === 0 && images.length === 0

  return (
    <main className="relative h-[calc(100dvh-3.5rem)] overflow-hidden bg-board">
      <div
        ref={viewportRef}
        role="region"
        aria-label={t("vision.canvas")}
        aria-describedby="vision-help"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onDragOver={handleDragOver}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragOver(false)
        }}
        onDrop={handleDrop}
        style={{ backgroundSize: `${gridSize}px ${gridSize}px`, backgroundPosition: `${view.x}px ${view.y}px` }}
        className={clsx(
          "board-grain absolute inset-0 touch-none overflow-hidden select-none",
          panning ? "cursor-grabbing" : "cursor-grab",
        )}
      >
        <p id="vision-help" className="sr-only">
          {t("vision.help")}
        </p>
        <div
          className="absolute top-0 left-0 origin-top-left will-change-transform"
          style={{ transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.zoom})` }}
        >
          {tiles.map(({ item, face, z }) => (
            <VisionTile
              key={item.id}
              item={item}
              face={face}
              z={z}
              zoom={view.zoom}
              selected={selected?.kind === "card" && selected.id === item.id}
              onSelect={setSelected}
              onMove={move}
              onResize={resize}
              onLayer={layer}
              onRemove={removeEntry}
              onWords={setWords}
            />
          ))}
          {images.map((image) => (
            <FreeImage
              key={image.id}
              image={image}
              zoom={view.zoom}
              selected={selected?.kind === "image" && selected.id === image.id}
              onSelect={setSelected}
              onMove={move}
              onResize={resize}
              onLayer={layer}
              onRemove={removeEntry}
            />
          ))}
        </div>
      </div>

      <h1 className="pointer-events-none absolute top-4 left-5 font-serif text-xl font-medium tracking-tight text-ink-soft">
        {t("vision.title")}
      </h1>

      {isEmpty ? (
        <p className="pointer-events-none absolute inset-0 flex items-center justify-center px-6 text-center text-sm text-ink-soft">
          {t("vision.empty")}
        </p>
      ) : null}

      {dragOver ? (
        <div className="pointer-events-none absolute inset-3 flex items-center justify-center rounded-2xl border-2 border-dashed border-accent bg-accent-soft/40 text-sm font-medium text-ink">
          {t("vision.drop")}
        </div>
      ) : null}

      {notice || adding ? (
        <p
          role="status"
          className="absolute top-16 left-1/2 z-40 max-w-80 -translate-x-1/2 rounded-lg border border-line bg-board/95 px-3 py-2 text-center text-xs leading-relaxed text-ink shadow-[0_12px_32px_-14px_rgba(35,39,43,0.45)] backdrop-blur"
        >
          {notice ?? t("vision.adding")}
        </p>
      ) : null}

      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-wrap items-end justify-between gap-3 p-4">
        <ZoomControls
          zoom={view.zoom}
          canZoomIn={view.zoom < MAX_ZOOM}
          canZoomOut={view.zoom > MIN_ZOOM}
          onZoomIn={() => zoomAtCenter(ZOOM_STEP)}
          onZoomOut={() => zoomAtCenter(1 / ZOOM_STEP)}
          onReset={() => zoomAtCenter(1 / view.zoom)}
          onFit={fitAll}
        />

        {selected && hasSelection ? (
          <div data-board-control="" role="toolbar" aria-label={t("vision.selection")} className={barClass}>
            <button type="button" onClick={() => layer(selected, "front")} aria-label={t("vision.front")} title={t("vision.front")} className={toolButton}>
              <BringToFront className="size-4" aria-hidden="true" />
            </button>
            <button type="button" onClick={() => layer(selected, "back")} aria-label={t("vision.back")} title={t("vision.back")} className={toolButton}>
              <SendToBack className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => removeEntry(selected)}
              aria-label={selected.kind === "image" ? t("vision.delete") : t("vision.hide")}
              title={selected.kind === "image" ? t("vision.delete") : t("vision.hide")}
              className={toolButton}
            >
              {selected.kind === "image" ? <Trash2 className="size-4" aria-hidden="true" /> : <EyeOff className="size-4" aria-hidden="true" />}
            </button>
          </div>
        ) : null}

        <div data-board-control="" className="pointer-events-auto relative flex items-end gap-2">
          {hiddenOpen && hiddenTiles.length > 0 ? (
            <ul
              aria-label={t("vision.hiddenList")}
              className="absolute right-0 bottom-full mb-2 flex max-h-64 w-64 flex-col gap-1 overflow-y-auto rounded-xl border border-line bg-board/95 p-1.5 shadow-[0_12px_32px_-14px_rgba(35,39,43,0.45)] backdrop-blur"
            >
              {hiddenTiles.map(({ item, face }) => (
                <li key={item.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5">
                  {/* eslint-disable-next-line @next/next/no-img-element -- served from the app's own media store */}
                  <img src={`/api/media/${face.image}`} alt="" className="size-8 shrink-0 rounded-sm object-cover" />
                  <span className="min-w-0 flex-1 truncate text-sm text-ink">{face.words.trim() || t("search.blankCard")}</span>
                  <button
                    type="button"
                    onClick={() => restore(item.id)}
                    aria-label={t("vision.show", { title: face.words.trim() || t("search.blankCard") })}
                    title={t("vision.showOnBoard")}
                    className={clsx(toolButton, "size-8 shrink-0")}
                  >
                    <Eye className="size-4" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          {hiddenTiles.length > 0 ? (
            <button
              type="button"
              aria-expanded={hiddenOpen}
              onClick={() => setHiddenOpen((open) => !open)}
              className={clsx(barClass, "h-11 gap-2 px-3 text-sm font-medium text-ink-soft hover:text-ink")}
            >
              <EyeOff className="size-4" aria-hidden="true" />
              {t("vision.hidden", { count: hiddenTiles.length })}
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            className={clsx(barClass, "h-11 gap-2 px-3 text-sm font-medium text-ink hover:bg-desk")}
          >
            <ImagePlus className="size-4" aria-hidden="true" />
            {t("vision.add")}
          </button>
          <input ref={fileInput} type="file" accept={IMAGE_ACCEPT} multiple onChange={handlePick} className="sr-only" tabIndex={-1} aria-hidden="true" />
        </div>
      </div>
    </main>
  )
}
