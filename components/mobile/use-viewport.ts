"use client"

import { useSyncExternalStore } from "react"

/** The md breakpoint: 48rem. Below it the phone layout is used. */
const DESKTOP_QUERY = "(min-width: 48rem)"

export type Viewport = "unknown" | "mobile" | "desktop"

function subscribe(onChange: () => void) {
  const query = window.matchMedia(DESKTOP_QUERY)
  query.addEventListener("change", onChange)
  return () => query.removeEventListener("change", onChange)
}

/** "unknown" on the server and while the page hydrates, so both layouts can be sent and CSS picks one until then. */
export function useViewport(): Viewport {
  return useSyncExternalStore<Viewport>(
    subscribe,
    () => (window.matchMedia(DESKTOP_QUERY).matches ? "desktop" : "mobile"),
    () => "unknown",
  )
}
