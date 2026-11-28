"use client"

/** The corner a person drags to resize. It keeps the same size on screen at every zoom. */
export function ResizeHandle({
  zoom,
  label,
  handlers,
}: {
  zoom: number
  label: string
  handlers: Pick<React.ComponentProps<"span">, "onPointerDown" | "onPointerMove" | "onPointerUp" | "onPointerCancel">
}) {
  const side = 16 / zoom
  return (
    <span
      data-resize=""
      role="presentation"
      title={label}
      style={{ width: side, height: side, right: -side / 2, bottom: -side / 2, borderWidth: 2 / zoom }}
      className="absolute z-10 cursor-nwse-resize touch-none rounded-sm border-accent bg-board"
      {...handlers}
    />
  )
}
