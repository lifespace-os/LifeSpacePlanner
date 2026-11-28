import { SECTOR_COLORS } from "@/lib/board-data"
import type { MessageKey } from "@/lib/i18n"

/** Cyrillic letters that look like a Latin one. A word typed with a mix of the two scripts is read as Latin. */
const LOOKALIKES: Readonly<Record<string, string>> = {
  а: "a",
  в: "b",
  е: "e",
  ё: "e",
  к: "k",
  м: "m",
  н: "h",
  о: "o",
  р: "p",
  с: "c",
  т: "t",
  у: "y",
  х: "x",
  і: "i",
  ѕ: "s",
  ј: "j",
}

const INVISIBLE = /[\u00ad\u200b-\u200d\u2060\ufeff]/g

/**
 * One key per tag, so every way of writing it is the same tag: "#Health", "health " and "ＨＥＡＬＴＨ" match, "life goal",
 * "life_goal" and "Life-Goal" match, and "wаnt" typed with a Cyrillic "а" matches "want". A word written fully in
 * Cyrillic is left as it is, so Russian tags keep their own letters.
 */
export function tagKey(tag: string): string {
  const base = tag
    .normalize("NFKC")
    .replace(INVISIBLE, "")
    .trim()
    .replace(/^#+/, "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
  if (!/[a-z]/.test(base) || !/[\u0400-\u04ff]/.test(base)) return base
  return base.replace(/[\u0400-\u04ff]/g, (letter) => LOOKALIKES[letter] ?? letter)
}

export type KaizenGroupId = "planning" | "ikigai" | "mission"

export type KaizenTagGroup = {
  id: KaizenGroupId
  labelKey: MessageKey
  /** Swatch in the settings panel, and the color of this group's hubs. Taken from the end of the sector palette so it never clashes with a life sphere. */
  color: string
  tags: readonly string[]
}

/** The primary layer: named groups of Kaizen tags, like the groups of an Obsidian graph. A tag may sit in several groups. */
export const KAIZEN_TAG_GROUPS: readonly KaizenTagGroup[] = [
  {
    id: "planning",
    labelKey: "graph.group.planning",
    color: SECTOR_COLORS[8]!,
    tags: [
      "want",
      "must",
      "need",
      "problems",
      "obligations",
      "ideas",
      "business",
      "health",
      "work",
      "dreams",
      "goals",
      "task",
      "dream",
      "life-goal",
      "project-goal",
    ],
  },
  {
    id: "ikigai",
    labelKey: "graph.group.ikigai",
    color: SECTOR_COLORS[9]!,
    tags: [
      "love",
      "good-at",
      "passion",
      "income",
      "profession",
      "need",
      "work",
      "vocation",
      "could-help",
      "beloved-from-list",
      "skill-to-grow",
      "could-earn",
    ],
  },
  {
    id: "mission",
    labelKey: "graph.group.mission",
    color: SECTOR_COLORS[7]!,
    tags: [
      "mission",
      "love-this",
      "comes-easily",
      "easy-despite-difficulty",
      "luck",
      "energy",
      "rather-do-it",
      "joy",
      "process",
      "mastery",
      "flow",
    ],
  },
]

export const KAIZEN_GROUP_IDS: readonly KaizenGroupId[] = KAIZEN_TAG_GROUPS.map((group) => group.id)

/** Every Kaizen tag, once: the union of the groups. */
export const KAIZEN_TAGS: readonly string[] = [...new Set(KAIZEN_TAG_GROUPS.flatMap((group) => group.tags.map(tagKey)))]

/** High-frequency base tags. They are Kaizen tags too, but stay hidden unless the person asks for them. */
export const SERVICE_TAGS = ["want", "must", "need", "task"] as const

const KAIZEN_KEYS: ReadonlySet<string> = new Set(KAIZEN_TAGS)
const SERVICE_KEYS: ReadonlySet<string> = new Set(SERVICE_TAGS)
const GROUPS_OF_TAG: ReadonlyMap<string, KaizenGroupId[]> = (() => {
  const map = new Map<string, KaizenGroupId[]>()
  for (const group of KAIZEN_TAG_GROUPS) {
    for (const tag of group.tags) {
      const key = tagKey(tag)
      const list = map.get(key)
      if (list) list.push(group.id)
      else map.set(key, [group.id])
    }
  }
  return map
})()

export const isKaizenTag = (tag: string): boolean => KAIZEN_KEYS.has(tagKey(tag))

export const isServiceTag = (tag: string): boolean => SERVICE_KEYS.has(tagKey(tag))

/** AUXILIARY_TAGS is every tag that is not a Kaizen tag, so it is a test and not a list. */
export const isAuxiliaryTag = (tag: string): boolean => !KAIZEN_KEYS.has(tagKey(tag))

/** The groups a tag belongs to, in group order. Empty for an auxiliary tag. */
export const groupsOfTag = (tag: string): readonly KaizenGroupId[] => GROUPS_OF_TAG.get(tagKey(tag)) ?? []

export type GraphFilterId = "project" | "mission" | "ikigai" | "spheres"

/** The default filters. A card passes one when it carries one of its tags; "spheres" is decided by the life spheres instead. */
export const GRAPH_FILTERS: readonly { id: GraphFilterId; labelKey: MessageKey; tags: readonly string[] }[] = [
  { id: "project", labelKey: "graph.filter.project", tags: ["project-goal"] },
  { id: "mission", labelKey: "graph.filter.mission", tags: KAIZEN_TAG_GROUPS.find((group) => group.id === "mission")!.tags },
  { id: "ikigai", labelKey: "graph.filter.ikigai", tags: KAIZEN_TAG_GROUPS.find((group) => group.id === "ikigai")!.tags },
  { id: "spheres", labelKey: "graph.filter.spheres", tags: [] },
]

/** The default balance-wheel spheres. An active sector with the same name keeps its own name and color. */
export const LIFE_SPHERES: readonly { label: string; labelKey: MessageKey }[] = [
  { label: "Health", labelKey: "graph.sphere.health" },
  { label: "Family & Relationships", labelKey: "graph.sphere.family" },
  { label: "Career & Projects", labelKey: "graph.sphere.career" },
  { label: "Finance & Business", labelKey: "graph.sphere.finance" },
  { label: "Growth & Learning", labelKey: "graph.sphere.growth" },
  { label: "Home & Environment", labelKey: "graph.sphere.home" },
  { label: "Leisure & Experiences", labelKey: "graph.sphere.leisure" },
]

/** Topic tags that are not sphere names, and the sphere each one belongs to. Used only when no active sector tag matches. */
export const LIFE_SPHERE_TOPIC_MAP: Readonly<Record<string, string>> = {
  здоровье: "Health",
  спорт: "Health",
  пептиды: "Health",
  семья: "Family & Relationships",
  отношения: "Family & Relationships",
  аня: "Family & Relationships",
  работа: "Career & Projects",
  разработка: "Career & Projects",
  lifespace: "Career & Projects",
  ai: "Career & Projects",
  telegram: "Career & Projects",
  бизнес: "Finance & Business",
  финансы: "Finance & Business",
  обучение: "Growth & Learning",
  исследование: "Growth & Learning",
  дом: "Home & Environment",
  авто: "Home & Environment",
  путешествия: "Leisure & Experiences",
  ритуал: "Leisure & Experiences",
}
