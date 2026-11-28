"use client"

import * as React from "react"
import * as SwitchPrimitive from "@radix-ui/react-switch"
import clsx from "clsx"

/**
 * The shadcn/ui Switch on Radix. A 36 x 20 pill: grey with the knob on the left when off, the theme accent with the
 * knob on the right when on. The ring shows for keyboard focus only. The invisible pseudo-element widens the
 * touch target without changing how the switch looks.
 */
function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={clsx(
        "peer relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-transparent",
        "bg-ink-soft/30 transition-colors duration-200 ease-out data-[state=checked]:bg-accent",
        "outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-card",
        "data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50",
        "after:absolute after:-inset-x-1 after:-inset-y-3 after:content-['']",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className={clsx(
          "pointer-events-none block size-4 rounded-full bg-white shadow-sm ring-0",
          "translate-x-0.5 transition-transform duration-200 ease-out data-[state=checked]:translate-x-[18px]",
        )}
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
