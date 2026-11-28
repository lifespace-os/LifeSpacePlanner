"use client"

import { memo, useState } from "react"
import clsx from "clsx"
import { ImageViewer } from "@/components/image-viewer"
import { useLanguage } from "@/components/language-provider"
import { ResizeHandle } from "@/components/vision/resize-handle"
import { useMoveGesture, useResizeGesture } from "@/components/vision/use-item-gesture"
import { mediaUrl } from "@/lib/media"
import { IMAGE_MAX_WIDTH, IMAGE_MIN_WIDTH, type VisionImage, type VisionRef } from "@/lib/vision"

type Props = {
  image: VisionImage
  zoom: number
  selected: boolean
  onSelect: (ref: VisionRef) => void
  onMove: (ref: VisionRef, x: number, y: number) => void
  onResize: (ref: VisionRef, width: number) => void
  onLayer: (ref: VisionRef, where: "front" | "back") => void
  onRemove: (ref: VisionRef) => void
}

const KEY_STEP = 10
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

/** A picture put straight on the board. It has no frame: only the picture, which can go anywhere and be any size. */
export const FreeImage = memo(function FreeImage({ image, zoom, selected, onSelect, onMove, onResize, onLayer, onRemove }: Props) {
  const { t } = useLanguage()
  const [viewing, setViewing] = useState(false)
  const ref: VisionRef = { kind: "image", id: image.id }

  const mover = useMoveGesture({
    x: image.x,
    y: image.y,
    zoom,
    onStart: () => onSelect(ref),
    onCommit: (x, y) => onMove(ref, x, y),
  })
  const sizer = useResizeGesture({
    width: image.width,
    zoom,
    min: IMAGE_MIN_WIDTH,
    max: IMAGE_MAX_WIDTH,
    onCommit: (width) => onResize(ref, width),
  })

  const width = sizer.width
  const height = (width * image.height) / image.width
  const dragging = mover.dragging || sizer.resizing

  function keyDown(event: React.KeyboardEvent<HTMLElement>) {
    if (event.target !== event.currentTarget) return
    const arrow = ARROWS[event.key]
    if (arrow) {
      event.preventDefault()
      onSelect(ref)
      onMove(ref, image.x + arrow[0] * KEY_STEP, image.y + arrow[1] * KEY_STEP)
    } else if (event.key === "Enter") {
      event.preventDefault()
      setViewing(true)
    } else if (event.key === "+" || event.key === "=" || event.key === "-") {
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
    <figure
      data-vision-tile=""
      data-free-image=""
      tabIndex={0}
      aria-label={t("vision.imageItem")}
      aria-describedby="vision-help"
      onPointerDown={mover.handlers.onPointerDown}
      onPointerMove={mover.handlers.onPointerMove}
      onPointerUp={mover.handlers.onPointerUp}
      onPointerCancel={mover.handlers.onPointerCancel}
      onDoubleClick={() => setViewing(true)}
      onKeyDown={keyDown}
      onFocus={(event) => {
        if (event.target === event.currentTarget) onSelect(ref)
      }}
      style={{ left: mover.spot.x, top: mover.spot.y, width, height, zIndex: dragging ? 999999 : image.z }}
      className={clsx(
        "absolute m-0 touch-none outline-none select-none",
        selected && "ring-2 ring-accent ring-offset-2 ring-offset-board",
        mover.dragging ? "cursor-grabbing" : "cursor-grab",
      )}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- served from the app's own media store */}
      <img
        src={mediaUrl(image.image)}
        alt={t("vision.imageAlt")}
        decoding="async"
        draggable={false}
        className="size-full object-fill"
      />
      {selected ? <ResizeHandle zoom={zoom} label={t("vision.resize")} handlers={sizer.handlers} /> : null}
      {viewing ? <ImageViewer id={image.image} onClose={() => setViewing(false)} /> : null}
    </figure>
  )
})
