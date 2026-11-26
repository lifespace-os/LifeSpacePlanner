"use client"

import { AppNav } from "@/components/app-nav"
import { MobileApp } from "@/components/mobile/mobile-app"
import { useViewport } from "@/components/mobile/use-viewport"

/**
 * Picks the layout for the screen size. Above the md breakpoint it is the desktop app exactly as before
 * (`contents` adds no box of its own). Below it, the phone layout takes over and the desktop pages are not mounted.
 */
export function ResponsiveShell({ children }: { children: React.ReactNode }) {
  const viewport = useViewport()
  return (
    <>
      {viewport !== "mobile" && (
        <div className="contents max-md:hidden">
          <AppNav />
          {children}
        </div>
      )}
      {viewport !== "desktop" && (
        <div className="md:hidden">
          <MobileApp />
        </div>
      )}
    </>
  )
}
