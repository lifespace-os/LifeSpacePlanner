import { clampMinShared, type CustomGroup } from "@/lib/graph-clusters"
import { GRAPH_FILTERS, KAIZEN_GROUP_IDS, tagKey, type GraphFilterId, type GraphMode, type KaizenGroupId } from "@/lib/tag-graph"

/** What colors a card node: the first tag, the column the card sits in, or its life sphere. */
export type NodeColorMode = "default" | "column" | "sphere"

export type GraphSettings = {
  /** The "Kaizen tags" layer. The Kaizen subgroups live inside it and cannot be on without it. */
  kaizen: boolean
  auxiliary: boolean
  /** Show the high-frequency base tags (want, must, need, task). */
  service: boolean
  /**
   * The Kaizen subgroups (Kaizen planning, Ikigai, Mission markers) as the person set them. This is what comes
   * back when the "Kaizen tags" layer is switched on again; use `effectiveGroups` for what is really on.
   */
  groups: Record<KaizenGroupId, boolean>
  /** Default filters; a card is shown when it passes any chosen one. Empty means all. */
  filters: GraphFilterId[]
  mode: GraphMode
  showShared: boolean
  /** Direct mode: draw a line between two cards only when they share at least this many visible tags (1 to 6). */
  minShared: number
  nodeColor: NodeColorMode
  sizeByDegree: boolean
  hoverHighlight: boolean
  collapsed: boolean
}

export type FlagKey = "kaizen" | "auxiliary" | "service" | "showShared" | "sizeByDegree" | "hoverHighlight" | "collapsed"

export const allGroups = (on: boolean): Record<KaizenGroupId, boolean> =>
  Object.fromEntries(KAIZEN_GROUP_IDS.map((id) => [id, on])) as Record<KaizenGroupId, boolean>

export const DEFAULT_SETTINGS: GraphSettings = {
  kaizen: true,
  auxiliary: false,
  service: false,
  groups: allGroups(true),
  filters: [],
  mode: "hub",
  showShared: true,
  minShared: 3,
  nodeColor: "default",
  sizeByDegree: true,
  hoverHighlight: true,
  collapsed: false,
}

export const SETTINGS_STORAGE_KEY = "kaizen.graph.settings"

export function sanitizeSettings(raw: unknown): GraphSettings {
  const value = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>
  const flag = (key: FlagKey) => (typeof value[key] === "boolean" ? (value[key] as boolean) : DEFAULT_SETTINGS[key])
  // Older saves had a single "color by column" switch.
  const nodeColor: NodeColorMode =
    value.nodeColor === "column" || value.nodeColor === "sphere" || value.nodeColor === "default"
      ? value.nodeColor
      : value.colorByColumn === true
        ? "column"
        : "default"
  const savedGroups = (value.groups && typeof value.groups === "object" ? value.groups : {}) as Record<string, unknown>
  const groups = Object.fromEntries(
    KAIZEN_GROUP_IDS.map((id) => [id, typeof savedGroups[id] === "boolean" ? savedGroups[id] : true]),
  ) as Record<KaizenGroupId, boolean>
  const filterIds = new Set<string>(GRAPH_FILTERS.map((filter) => filter.id))
  const filters = Array.isArray(value.filters)
    ? (value.filters.filter((id): id is GraphFilterId => typeof id === "string" && filterIds.has(id)) as GraphFilterId[])
    : []
  return {
    kaizen: flag("kaizen"),
    auxiliary: flag("auxiliary"),
    service: flag("service"),
    groups,
    filters,
    mode: value.mode === "direct" ? "direct" : "hub",
    showShared: flag("showShared"),
    minShared: clampMinShared(value.minShared),
    nodeColor,
    sizeByDegree: flag("sizeByDegree"),
    hoverHighlight: flag("hoverHighlight"),
    collapsed: flag("collapsed"),
  }
}

/**
 * The Kaizen subgroups that are really on. With the "Kaizen tags" layer off they are all off, whatever was saved;
 * the saved choices stay in `settings.groups`, so switching the layer back on restores each one as it was.
 */
export function effectiveGroups(settings: Pick<GraphSettings, "kaizen" | "groups">): Record<KaizenGroupId, boolean> {
  return settings.kaizen ? settings.groups : allGroups(false)
}

/** The subgroup switches and "All on / All off" cannot be used while the "Kaizen tags" layer is off. */
export const subgroupsLocked = (settings: Pick<GraphSettings, "kaizen">) => !settings.kaizen

export const CUSTOM_GROUP_LIMIT = 24
export const CUSTOM_GROUP_NAME_MAX = 40
export const CUSTOM_GROUP_TAG_MAX = 200

/** Swatches offered for a custom group; the first one not used yet is the default. */
export const CUSTOM_GROUP_COLORS = [
  "#6fa8d6",
  "#e3a07a",
  "#a58bd6",
  "#8fc98f",
  "#e0c26a",
  "#d98aa8",
  "#6fc2b8",
  "#a89c8c",
] as const

export const customGroupsStorageKey = (workspaceKey: string) => `kaizen.graph.customGroups:${workspaceKey || "local"}`

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/

export function sanitizeCustomGroups(raw: unknown): CustomGroup[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const groups: CustomGroup[] = []
  for (const item of raw) {
    if (groups.length >= CUSTOM_GROUP_LIMIT) break
    if (!item || typeof item !== "object") continue
    const value = item as Record<string, unknown>
    const id = typeof value.id === "string" ? value.id : ""
    const name = typeof value.name === "string" ? value.name.trim().slice(0, CUSTOM_GROUP_NAME_MAX) : ""
    if (!id || !name || seen.has(id)) continue
    const color = typeof value.color === "string" && HEX_COLOR.test(value.color) ? value.color : CUSTOM_GROUP_COLORS[0]
    const tags = Array.isArray(value.tags)
      ? [...new Set(value.tags.filter((tag): tag is string => typeof tag === "string").map(tagKey).filter(Boolean))].slice(0, CUSTOM_GROUP_TAG_MAX)
      : []
    seen.add(id)
    groups.push({ id, name, color, tags })
  }
  return groups
}

export function nextCustomGroupColor(groups: readonly CustomGroup[]): string {
  const used = new Set(groups.map((group) => group.color.toLowerCase()))
  return CUSTOM_GROUP_COLORS.find((color) => !used.has(color)) ?? CUSTOM_GROUP_COLORS[groups.length % CUSTOM_GROUP_COLORS.length]!
}

/** Adds the group, or replaces the one with the same id. Never changes more than that one entry. */
export function upsertCustomGroup(groups: readonly CustomGroup[], group: CustomGroup): CustomGroup[] {
  const index = groups.findIndex((other) => other.id === group.id)
  if (index === -1) return groups.length >= CUSTOM_GROUP_LIMIT ? [...groups] : [...groups, group]
  return groups.map((other, position) => (position === index ? group : other))
}

export const removeCustomGroup = (groups: readonly CustomGroup[], id: string): CustomGroup[] =>
  groups.filter((group) => group.id !== id)
