import type { Metadata, Viewport } from "next"
import { Geist, Newsreader, Source_Serif_4 } from "next/font/google"
import { themeCss } from "@/lib/themes"
import "./globals.css"

const geist = Geist({ subsets: ["latin", "cyrillic"], variable: "--font-geist" })
const newsreader = Newsreader({ subsets: ["latin"], variable: "--font-newsreader", style: ["normal", "italic"] })
// Newsreader ships no Cyrillic glyphs (next/font rejects the "cyrillic" subset for it), so Russian serif text falls back to this one.
const sourceSerif = Source_Serif_4({
  subsets: ["cyrillic"],
  variable: "--font-serif-cyrillic",
  style: ["normal", "italic"],
})

export const metadata: Metadata = {
  title: "LifeSpace Planner — Unload",
  description: "A calm Kaizen whiteboard: unload your thoughts, then sort, label, and turn them into tasks.",
}

export const viewport: Viewport = {
  themeColor: "#ece6da",
}

/** Only the page frame lives here. The workspace providers are in app/(app)/layout.tsx, so /signin loads none of them. */
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${geist.variable} ${newsreader.variable} ${sourceSerif.variable} bg-desk`} suppressHydrationWarning>
      <head>
        <style href="theme-variables" precedence="default">
          {themeCss()}
        </style>
      </head>
      <body className="min-h-dvh font-sans antialiased" suppressHydrationWarning>
        {children}
      </body>
    </html>
  )
}
