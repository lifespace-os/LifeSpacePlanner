import {
  BUDGET_TAGS,
  BUILT_IN_RINGS,
  GOAL_LEVELS,
  GOAL_TAGS,
  IKIGAI_ITEMS,
  MARKERS,
  ZONE_TAGS,
  normalizeHashtag,
  sectorTag,
  type BudgetZoneId,
  type Group,
  type Note,
  type Sector,
  type ZoneId,
} from "@/lib/board-data"
import type { KanbanCard } from "@/lib/kanban-data"
import { collectTags } from "@/lib/tag-suggestions"

/** free: any ordinary tag. sphere: a life sphere or happiness sector. group: a cluster group. system: a tag the app itself reads. */
export type TagKind = "free" | "sphere" | "group" | "system"

export type VocabularyEntry = { tag: string; count: number; kind: TagKind }

export type Vocabulary = {
  /** Most used first, then alphabetical. */
  entries: VocabularyEntry[]
  find: (tag: string) => VocabularyEntry | undefined
}

export const MAX_TAGS_PER_CARD = 8
export const MAX_NEW_TAGS_PER_REQUEST = 3

const ZONE_MEANING: Record<ZoneId, string> = {
  want: "Something the person wants to do for its own sake.",
  must: "Something the person has to do, because of duty or consequence.",
}

const BUDGET_MEANING: Record<BudgetZoneId, string> = {
  investment: "Spending that builds something lasting.",
  expense: "Spending that is used up.",
}

/** Hashtags of the goal levels, including any ring the person added. */
function levelTags(ringTags: string[]) {
  return [...new Set([...GOAL_TAGS, ...BUILT_IN_RINGS.flatMap((ring) => ring.tags), ...ringTags])]
}

type StructuralGroup = { id: "level" | "zone" | "budget" | "ikigai" | "marker"; tags: string[] }

function structuralGroups(ringTags: string[] = []): StructuralGroup[] {
  return [
    { id: "level", tags: levelTags(ringTags) },
    { id: "zone", tags: [...ZONE_TAGS] },
    { id: "budget", tags: [...BUDGET_TAGS] },
    { id: "ikigai", tags: IKIGAI_ITEMS.map((item) => item.tag) },
    { id: "marker", tags: MARKERS.map((item) => item.tag) },
  ]
}

/** Every tag the app itself reads, once each, taken from the constants the screens use. */
export function structuralTags(ringTags: string[] = []): string[] {
  return [...new Set(structuralGroups(ringTags).flatMap((group) => group.tags))]
}

/** A short meaning for each structural tag, for the model. */
export function structuralMeanings(ringTags: string[] = []): { tag: string; meaning: string }[] {
  const meanings = new Map<string, string>()
  for (const level of GOAL_LEVELS) meanings.set(level.tag, `Goal level "${level.name}". ${level.description}`)
  for (const tag of ZONE_TAGS) if (!meanings.has(tag)) meanings.set(tag, ZONE_MEANING[tag as ZoneId])
  for (const tag of BUDGET_TAGS) meanings.set(tag, BUDGET_MEANING[tag as BudgetZoneId])
  for (const item of IKIGAI_ITEMS) meanings.set(item.tag, `Ikigai "${item.name}". ${item.description}`)
  for (const item of MARKERS) meanings.set(item.tag, `Mission marker "${item.name}". ${item.description}`)
  return structuralTags(ringTags).map((tag) => ({ tag, meaning: meanings.get(tag) ?? "Goal level added by the person." }))
}

/** The hashtags of a list of sectors, the same way a card gets them when dropped on a sector. */
export function sectorTags(sectors: Sector[]): string[] {
  return sectors.map((sector) => sectorTag(sector.name))
}

export type VocabularyInput = {
  notes: Note[]
  cards: KanbanCard[]
  /** Hashtags of the current life sphere set. */
  sphereTags: string[]
  /** Hashtags of the happiness set. */
  happinessTags: string[]
  groups?: Group[]
  /** Hashtags of rings the person added to the goal Map. */
  ringTags?: string[]
}

/**
 * Every tag used on a whiteboard card or a kanban task, with how often, plus the sphere, group and structural
 * tags even when nothing uses them yet. One spelling per tag, ignoring case.
 */
export function buildVocabulary(input: VocabularyInput): Vocabulary {
  const counts = new Map<string, number>()
  const countOnce = (tags: string[]) => {
    for (const key of new Set(tags.map((tag) => tag.toLowerCase()))) counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  for (const note of input.notes) countOnce(note.hashtags)
  for (const card of input.cards) countOnce(card.hashtags ?? [])

  const kinds = new Map<string, TagKind>()
  const spelling = new Map<string, string>()
  const mark = (tags: string[], kind: TagKind) => {
    for (const tag of tags) {
      if (!tag) continue
      const key = tag.toLowerCase()
      if (!spelling.has(key)) spelling.set(key, tag)
      if (!kinds.has(key)) kinds.set(key, kind)
    }
  }
  // Order is the order of precedence: a tag that is both a structural tag and a sphere name counts as structural.
  mark(structuralTags(input.ringTags), "system")
  mark([...input.sphereTags, ...input.happinessTags], "sphere")
  mark((input.groups ?? []).map((group) => group.tag), "group")
  mark(collectTags(input.notes, input.cards), "free")

  const entries = [...spelling.entries()]
    .map(([key, tag]) => ({ tag, count: counts.get(key) ?? 0, kind: kinds.get(key) ?? "free" }) satisfies VocabularyEntry)
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
  const byKey = new Map(entries.map((entry) => [entry.tag.toLowerCase(), entry]))
  return { entries, find: (tag) => byKey.get(tag.toLowerCase()) }
}

/**
 * The tag as it should be written. A tag the vocabulary already has keeps its spelling, even a long sphere name.
 * Anything else goes through the hashtag normalizer and is lower-cased. Empty when nothing is left.
 */
export function canonicalTag(raw: string, vocabulary?: Vocabulary): string {
  const loose = raw.trim().replace(/^#+/, "").replace(/\s+/g, "-")
  const known = vocabulary?.find(loose)
  if (known) return known.tag
  const normalized = normalizeHashtag(raw).toLowerCase()
  if (!normalized) return ""
  return vocabulary?.find(normalized)?.tag ?? normalized
}

export type SanitizeContext = {
  /** The tags the card already has. They are never suggested again. */
  own: string[]
  vocabulary: Vocabulary
  /** New tags (not in the vocabulary) already allowed earlier in the same request. Reusing one costs nothing. */
  requestNewTags?: string[]
  maxNew?: number
  ringTags?: string[]
}

export type SanitizedTags = {
  /** Every tag to add, in the order the model gave them. */
  add: string[]
  /** The part of `add` that is not in the vocabulary yet. */
  newTags: string[]
}

/** The kinds of structural tag a card can carry only one of. A card that has one gets no other from the same group. */
const ONE_PER_CARD: StructuralGroup["id"][] = ["level", "zone", "budget"]

/**
 * Applies every rule to what the model said for one card: spelling, duplicates, tags the card has, at most one goal
 * level, zone and budget tag, at most three new tags per request, and at most eight tags, where sphere tags
 * are kept first and ordinary and new tags are trimmed first.
 */
export function sanitizeSuggestedTags(raw: unknown, context: SanitizeContext): SanitizedTags {
  const list = Array.isArray(raw) ? raw : []
  const { vocabulary } = context
  const own = new Set(context.own.map((tag) => tag.toLowerCase()))
  const maxNew = context.maxNew ?? MAX_NEW_TAGS_PER_REQUEST
  const requestNew = new Set((context.requestNewTags ?? []).map((tag) => tag.toLowerCase()))
  const groups = structuralGroups(context.ringTags)
  const groupOf = (tag: string) => groups.filter((group) => group.tags.includes(tag.toLowerCase()))

  const takenGroups = new Set<string>()
  for (const tag of context.own) for (const group of groupOf(tag)) if (ONE_PER_CARD.includes(group.id)) takenGroups.add(group.id)

  const seen = new Set<string>()
  const candidates: { tag: string; kind: TagKind | "new" }[] = []
  for (const item of list) {
    if (typeof item !== "string") continue
    const tag = canonicalTag(item, vocabulary)
    const key = tag.toLowerCase()
    if (!tag || own.has(key) || seen.has(key)) continue
    seen.add(key)
    const entry = vocabulary.find(tag)
    if (entry?.kind === "system") {
      const exclusive = groupOf(tag).filter((group) => ONE_PER_CARD.includes(group.id))
      if (exclusive.some((group) => takenGroups.has(group.id))) continue
      for (const group of exclusive) takenGroups.add(group.id)
    }
    candidates.push({ tag, kind: entry ? entry.kind : "new" })
  }

  const newAllowed = new Set<string>()
  const withNewLimit = candidates.filter((candidate) => {
    if (candidate.kind !== "new") return true
    const key = candidate.tag.toLowerCase()
    if (requestNew.has(key) || newAllowed.has(key)) return true
    if (requestNew.size + newAllowed.size >= maxNew) return false
    newAllowed.add(key)
    return true
  })

  const spheres = withNewLimit.filter((candidate) => candidate.kind === "sphere")
  const room = Math.max(0, MAX_TAGS_PER_CARD - spheres.length)
  const rank = (kind: TagKind | "new") => (kind === "system" ? 0 : kind === "group" ? 1 : kind === "free" ? 2 : 3)
  const others = withNewLimit
    .filter((candidate) => candidate.kind !== "sphere")
    .map((candidate, index) => ({ candidate, index }))
    .sort((a, b) => rank(a.candidate.kind) - rank(b.candidate.kind) || a.index - b.index)
    .slice(0, room)
    .map((item) => item.candidate)

  const kept = new Set([...spheres, ...others].map((candidate) => candidate.tag))
  const add = withNewLimit.filter((candidate) => kept.has(candidate.tag)).map((candidate) => candidate.tag)
  const newTags = withNewLimit.filter((candidate) => kept.has(candidate.tag) && candidate.kind === "new").map((candidate) => candidate.tag)
  return { add, newTags }
}

/** Adds the tags a card does not have yet, ignoring case. The card is returned unchanged when there is nothing to add. */
export function applyTags(note: Note, tags: string[]): Note {
  const have = new Set(note.hashtags.map((tag) => tag.toLowerCase()))
  const added: string[] = []
  for (const tag of tags) {
    const key = tag.toLowerCase()
    if (!tag || have.has(key)) continue
    have.add(key)
    added.push(tag)
  }
  if (added.length === 0) return note
  return { ...note, hashtags: [...note.hashtags, ...added] }
}
