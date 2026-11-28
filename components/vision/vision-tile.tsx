"use client"

import { memo, useRef, useState } from "react"
import clsx from "clsx"
import { ImageViewer } from "@/components/image-viewer"
import { useLanguage } from "@/components/language-provider"
import { ResizeHandle } from "@/components/vision/resize-handle"
import { useMoveGesture, useResizeGesture } from "@/components/vision/use-item-gesture"
import { CARD_MIN_HEIGHT } from "@/lib/board-data"
import { mediaUrl } from "@/lib/media"
import { CARD_MAX_WIDTH, CARD_MIN_WIDTH, VISION_CARD_WIDTH, type VisionItem, type VisionRef } from "@/lib/vision"

/** What a card shows here. It is read from the card each time and never stored on the board. */
export type TileFace = {
  kind: "note" | "task"
  words: string
  image: string
  /** The paper colour of a whiteboard card. A task has none and uses the card surface. */
  fill: string | undefined
  edge: string | undefined
  dark: boolean
}

type Props = {
  item: VisionItem
  face: TileFace
  z: number
  zoom: number
  selected: boolean
  onSelect: (ref: VisionRef) => void
  onMove: (ref: VisionRef, x: number, y: number) => void
  onResize: (ref: VisionRef, width: number) => void
  onLayer: (ref: VisionRef, where: "front" | "back") => void
  onRemove: (ref: VisionRef) => void
  onWords: (cardId: string, kind: TileFace["kind"], words: string) => void
}

/** The picture area of a tile at its usual width. It grows and shrinks with the tile. */
const IMAGE_AREA = { width: 180, height: 110 }

const KEY_STEP = 10
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

export const VisionTile = memo(function VisionTile({
  item,
  face,
  z,
  zoom,
  selected,
  onSelect,
  onMove,
  onResize,
  onLayer,
  onRemove,
  onWords,
}: Props) {
  const { t } = useLanguage()
  const [editing, setEditing] = useState(false)
  const [viewing, setViewing] = useState(false)

  const isTask = face.kind === "task"
  const base = isTask ? VISION_CARD_WIDTH.task : VISION_CARD_WIDTH.note
  const ref: VisionRef = { kind: "card", id: item.id }
  const label = face.words.trim() || t("search.blankCard")

  const mover = useMoveGesture({
    x: item.x,
    y: item.y,
    zoom,
    onStart: () => onSelect(ref),
    onCommit: (x, y) => onMove(ref, x, y),
  })
  const sizer = useResizeGesture({
    width: item.width ?? base,
    zoom,
    min: CARD_MIN_WIDTH,
    max: CARD_MAX_WIDTH,
    onCommit: (width) => onResize(ref, width),
  })

  const width = sizer.width
  const scale = width / base
  const dragging = mover.dragging || sizer.resizing

  function pointerDown(event: React.PointerEvent<HTMLElement>) {
    if (editing) return
    if ((event.target as HTMLElement).closest("textarea, [data-card-image]")) {
      event.stopPropagation()
      onSelect(ref)
      return
    }
    mover.handlers.onPointerDown(event)
  }

  function keyDown(event: React.KeyboardEvent<HTMLElement>) {
    if (event.target !== event.currentTarget) return
    if (event.key === "Enter") {
      event.preventDefault()
      setEditing(true)
      return
    }
    const arrow = ARROWS[event.key]
    if (arrow) {
      event.preventDefault()
      onSelect(ref)
      onMove(ref, item.x + arrow[0] * KEY_STEP, item.y + arrow[1] * KEY_STEP)
      return
    }
    if (event.key === "+" || event.key === "=" || event.key === "-") {
      event.preventDefault()
      onSelect(ref)
      onResize(ref, width * (event.key === "-" ? 0.9 : 1.1))
    } else if (event.key === "]" || event.key === "[") {
      event.preventDefault()
      onLayer(ref, event.key === "]" ? "front" : "back")
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault()
      onRemove(ref)
    }
  }

  return (
    <article
      data-vision-tile=""
      tabIndex={0}
      aria-label={t("vision.tile", { title: label })}
      aria-describedby="vision-help"
      onPointerDown={pointerDown}
      onPointerMove={mover.handlers.onPointerMove}
      onPointerUp={mover.handlers.onPointerUp}
      onPointerCancel={mover.handlers.onPointerCancel}
      onKeyDown={keyDown}
      onFocus={(event) => {
        if (event.target === event.currentTarget) onSelect(ref)
      }}
      style={{
        left: mover.spot.x,
        top: mover.spot.y,
        width,
        minHeight: CARD_MIN_HEIGHT * scale,
        zIndex: dragging || editing ? 999999 : z,
        transform: mover.dragging ? "scale(1.04)" : undefined,
        backgroundColor: isTask ? undefined : face.fill,
        borderBottomColor: isTask ? undefined : face.edge,
      }}
      className={clsx(
        "absolute flex touch-none flex-col outline-none select-none",
        "transition-[box-shadow] duration-150",
        selected && "ring-2 ring-accent ring-offset-2 ring-offset-board",
        editing ? "cursor-text" : mover.dragging ? "cursor-grabbing" : "cursor-grab",
        isTask ? "rounded-md border border-line border-t-4 border-t-accent bg-card" : "rounded-sm border-b-2",
        !isTask && (face.dark ? "text-paper-light" : "text-paper-ink"),
        dragging || editing
          ? "shadow-[0_18px_30px_-12px_rgba(35,39,43,0.45)]"
          : "shadow-[0_1px_1px_rgba(35,39,43,0.08),0_6px_14px_-8px_rgba(35,39,43,0.35)] hover:shadow-[0_2px_3px_rgba(35,39,43,0.12),0_12px_22px_-10px_rgba(35,39,43,0.5)] dark-theme:hover:shadow-halo",
      )}
    >
      <div
        data-card-image=""
        style={{ width: IMAGE_AREA.width * scale, height: IMAGE_AREA.height * scale, marginTop: 8 * scale }}
        className="mx-auto shrink-0 overflow-hidden rounded-sm bg-ink/10"
      >
        <button
          type="button"
          aria-label={t("viewer.open")}
          aria-haspopup="dialog"
          onClick={() => setViewing(true)}
          className="block size-full cursor-zoom-in focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- served from the app's own media store */}
          <img
            src={mediaUrl(face.image)}
            alt={t("whiteboard.image.alt")}
            loading="lazy"
            decoding="async"
            draggable={false}
            className="size-full object-cover"
          />
        </button>
      </div>

      {editing ? (
        <WordsEditor
          initial={face.words}
          kind={face.kind}
          onDone={(words) => {
            setEditing(false)
            onWords(item.cardId, face.kind, words)
          }}
        />
      ) : (
        <p
          onClick={() => setEditing(true)}
          className={clsx(
            "flex-1 cursor-text px-4 pt-3 pb-3.5 leading-snug text-pretty break-words whitespace-pre-wrap",
            isTask ? "text-[15px] font-medium text-ink" : "font-serif text-lg text-current",
            !face.words.trim() && "opacity-50",
          )}
        >
          {face.words.trim() ? face.words : t("vision.addWords")}
        </p>
      )}

      {selected && !editing ? <ResizeHandle zoom={zoom} label={t("vision.resize")} handlers={sizer.handlers} /> : null}
      {viewing ? <ImageViewer id={face.image} onClose={() => setViewing(false)} /> : null}
    </article>
  )
})

function WordsEditor({
  initial,
  kind,
  onDone,
}: {
  initial: string
  kind: TileFace["kind"]
  onDone: (words: string) => void
}) {
  const finished = useRef(false)

  function finish(value: string) {
    if (finished.current) return
    finished.current = true
    onDone(value)
  }

  return (
    <textarea
      aria-label="Card text"
      defaultValue={initial}
      maxLength={kind === "note" ? 280 : 120}
      autoFocus
      onFocus={(event) => {
        const end = event.currentTarget.value.length
        event.currentTarget.setSelectionRange(end, end)
      }}
      onBlur={(event) => finish(event.currentTarget.value)}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === "Escape" || (event.key === "Enter" && (event.metaKey || event.ctrlKey))) {
          event.preventDefault()
          finish(event.currentTarget.value)
        }
      }}
      className={clsx(
        "min-h-24 w-full flex-1 resize-none bg-transparent px-4 pt-3 pb-3.5 leading-snug outline-none",
        kind === "task" ? "text-[15px] font-medium text-ink" : "font-serif text-lg text-current",
      )}
    />
  )
}
