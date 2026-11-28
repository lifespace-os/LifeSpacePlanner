"use client"

import { createContext, useContext, useEffect, useId, useState } from "react"
import clsx from "clsx"
import { Quote } from "lucide-react"
import { useLanguage } from "@/components/language-provider"
import type { ClusterView, GoalView, LabelView, MODES, MissionView, Note } from "@/lib/board-data"

type ModeInfo = (typeof MODES)[number]

const HINT_VISIBLE_MS = 5000

const CLUSTER_HINTS: Record<ClusterView, string> = {
  wantmust:
    "Drop a card in Want for #want or in Must for #must. Moving it out removes the hashtag. A card may stay outside both.",
  groups: "Drop a card in a group to give it that group's hashtag. Moving it out removes it. A card may stay ungrouped.",
}

const LABEL_HINTS: Record<LabelView, string> = {
  spheres: "Select cards, then switch on a life sphere in the window. A sphere is a hashtag. A card may have none.",
  happiness:
    "Select cards, then switch on a happiness component in the window. A component is a hashtag. A card may have none.",
  budget:
    "Drop a card in Investment for #investment or in Expense for #expense. Each drop removes the other hashtag. A card may stay outside both.",
}

const IKIGAI_HINT = "Pick a step or a circle, then drop cards on it to add its hashtag. Cards stay where they are."

const MARKERS_HINT =
  "Pick a marker, then drop cards on it to add its hashtag. Cards stay where they are. Ten markers do not write the sentence by themselves."

const GOAL_HINTS: Record<GoalView, string> = {
  needs:
    "Drop a card in Need, Dream, or Want to set its level. A new level replaces the previous one. Cards stay where they are.",
  life: "Drop a card in the window to make it a life goal. A new level replaces the previous one. Cards stay where they are.",
  project:
    "Drop a card in the window to make it a project goal. A new level replaces the previous one. Cards stay where they are.",
  tasks: "Drop a card in the window to make it a task. A new level replaces the previous one. Cards stay where they are.",
  map: "The rings and how many cards sit on each. A card does not need a parent.",
  graph:
    "Each Map ring is a cluster. A card with that ring's hashtag sits inside it; a card with none sits alone. Drag a vertex, or right-click empty canvas to add a card.",
}

export function ModeBar({
  mode,
  notes,
  clusterView,
  missionView,
  goalView,
  labelView,
  missionText,
  onMissionButton,
}: {
  mode: ModeInfo
  notes: Note[]
  clusterView: ClusterView
  missionView: MissionView
  goalView: GoalView
  labelView: LabelView
  missionText: string
  onMissionButton: () => void
}) {
  const { t } = useLanguage()
  const isMission = mode.id === "mission"
  const saved = missionText.length > 0

  let hint: string = t(mode.hint)
  if (mode.id === "clusters") hint = CLUSTER_HINTS[clusterView]
  if (mode.id === "goals") hint = GOAL_HINTS[goalView]
  if (mode.id === "labels") hint = LABEL_HINTS[labelView]
  if (isMission) {
    if (missionView === "ikigai") hint = IKIGAI_HINT
    else if (missionView === "markers") hint = MARKERS_HINT
    else if (saved) hint = "Mark each card Keep or Release against this sentence. To change it, choose Sentence."
    else hint = "No mission sentence yet. Choose Sentence to write one in the window."
  }

  const kept = notes.filter((n) => n.mission === "keep").length
  const released = notes.filter((n) => n.mission === "release").length
  const open = notes.length - kept - released

  return (
    <CornerCard
      name={t(mode.name)}
      tone={isMission ? "mission" : "plain"}
      action={
        mode.id === "goals" && goalView !== "map" && goalView !== "graph" ? (
          <button
            type="button"
            onClick={onMissionButton}
            aria-label={saved ? "Show the mission sentence" : "Write the mission sentence"}
            title={saved ? "Show the mission sentence" : "Write the mission sentence"}
            className="flex items-center gap-1.5 rounded-lg border border-accent/40 bg-accent-soft px-2.5 py-1 text-sm font-medium text-ink transition-colors hover:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <Quote className="size-4" aria-hidden="true" />
            Mission
          </button>
        ) : null
      }
    >
      {isMission && saved ? (
        <blockquote className="mt-1 line-clamp-3 font-serif text-xl leading-snug italic text-ink text-pretty break-words">
          {`\u201C${missionText}\u201D`}
        </blockquote>
      ) : null}
      <Explanation>
        <p className="text-sm text-ink-soft text-pretty">{hint}</p>
        <p className="mt-1.5 text-sm text-ink-soft tabular-nums">
          {isMission && saved && missionView === "sentence" ? (
            <>
              {kept} kept <span aria-hidden="true">·</span> {released} released <span aria-hidden="true">·</span> {open}{" "}
              open
            </>
          ) : (
            <>{notes.length} cards</>
          )}
        </p>
      </Explanation>
    </CornerCard>
  )
}

function CornerCard({
  name,
  tone,
  action,
  children,
}: {
  name: string
  tone: "plain" | "mission"
  action: React.ReactNode
  children: React.ReactNode
}) {
  const [expanded, setExpanded] = useState(true)
  const regionId = useId()

  useEffect(() => {
    if (!expanded) return
    const timer = window.setTimeout(() => setExpanded(false), HINT_VISIBLE_MS)
    return () => window.clearTimeout(timer)
  }, [expanded])

  return (
    <ExplanationContext.Provider value={{ expanded, regionId }}>
      <section
        aria-label={`${name} mode`}
        className={clsx(
          "pointer-events-auto w-fit max-w-md rounded-2xl border px-4 py-3 shadow-[0_12px_32px_-14px_rgba(35,39,43,0.45)] backdrop-blur",
          tone === "mission" ? "max-w-xl border-accent/30 bg-accent-soft/95" : "border-line bg-board/95",
        )}
      >
        <div className="flex items-center gap-3">
          <h1 className="font-serif text-3xl leading-tight font-medium tracking-tight">
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={regionId}
              onClick={() => setExpanded((value) => !value)}
              className="rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {name}
            </button>
          </h1>
          {action}
        </div>
        {children}
      </section>
    </ExplanationContext.Provider>
  )
}

const ExplanationContext = createContext<{ expanded: boolean; regionId: string }>({ expanded: true, regionId: "" })

function Explanation({ children }: { children: React.ReactNode }) {
  const { expanded, regionId } = useContext(ExplanationContext)
  return (
    <div
      id={regionId}
      inert={!expanded}
      className={clsx(
        "mt-1 transition-[opacity,display] duration-500 transition-discrete motion-reduce:transition-none",
        expanded ? "block opacity-100 starting:opacity-0" : "hidden opacity-0",
      )}
    >
      {children}
    </div>
  )
}
