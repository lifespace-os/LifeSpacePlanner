import { isMediaId, type StoreFailure, type StoreResult } from "@/lib/media"

/**
 * The saved place of one card on the Vision board. It points at a whiteboard card or a kanban task; the card itself is
 * never copied. The place is kept even while the card does not qualify, so it returns there when it does again.
 */
export type VisionItem = {
  id: string
  /** The id of the whiteboard card or kanban task. A card has at most one place. */
  cardId: string
  x: number
  y: number
  /** How wide the person made the tile. Absent means its usual width. */
  width?: number
  /** The layer, higher is nearer the front. Absent in older files: the place in the list is the layer. */
  z?: number
  /** The person took the card off the board. The card itself is untouched, and it is not put back by itself. */
  hidden?: boolean
}

/**
 * A free picture on the Vision board. It is not a card: it has no words, hashtags or fields, and no other screen
 * knows about it. Only the board keeps it, with its place, size and layer, in the person's workspace.
 */
export type VisionImage = {
  id: string
  /** The id of the picture in the media store. */
  image: string
  x: number
  y: number
  width: number
  height: number
  z: number
}

export type VisionRef = { kind: "card" | "image"; id: string }

/** A card belongs on the board when it has an image and either of these hashtags. */
export const VISION_TAGS = ["dream", "want"] as const

/** The room one card takes when a new card is placed in open space. */
export const VISION_SLOT = { width: 224, height: 300 }
export const VISION_GAP = 24

/** The usual width of a tile, by what the card is. */
export const VISION_CARD_WIDTH = { note: 196, task: 224 }

export const CARD_MIN_WIDTH = 140
export const CARD_MAX_WIDTH = 720
export const IMAGE_MIN_WIDTH = 48
export const IMAGE_MAX_WIDTH = 2400
/** The long side a new picture starts at, in board units. The person can make it larger or smaller. */
export const IMAGE_START_SIDE = 320
/** How far each of several pictures added at once is shifted from the one before. */
export const IMAGE_CASCADE = 28

export function qualifiesForVision(hashtags: readonly string[] | undefined, image: string | undefined) {
  if (!image) return false
  return (hashtags ?? []).some((tag) => (VISION_TAGS as readonly string[]).includes(tag.toLowerCase()))
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value)
}

/** Accepts files saved before the board became infinite: their size and words flag are simply ignored. */
export function isVisionList(value: unknown): value is VisionItem[] {
  if (!Array.isArray(value)) return false
  const cards = new Set<string>()
  for (const item of value) {
    if (typeof item !== "object" || item === null) return false
    const entry = item as Record<string, unknown>
    if (typeof entry.id !== "string" || typeof entry.cardId !== "string") return false
    if (!isFiniteNumber(entry.x) || !isFiniteNumber(entry.y)) return false
    if (entry.width !== undefined && (!isFiniteNumber(entry.width) || entry.width <= 0)) return false
    if (entry.z !== undefined && !isFiniteNumber(entry.z)) return false
    if (entry.hidden !== undefined && typeof entry.hidden !== "boolean") return false
    if (cards.has(entry.cardId)) return false
    cards.add(entry.cardId)
  }
  return true
}

export function isVisionImageList(value: unknown): value is VisionImage[] {
  if (!Array.isArray(value)) return false
  const ids = new Set<string>()
  for (const item of value) {
    if (typeof item !== "object" || item === null) return false
    const entry = item as Record<string, unknown>
    if (typeof entry.id !== "string" || !isMediaId(entry.image)) return false
    if (!isFiniteNumber(entry.x) || !isFiniteNumber(entry.y) || !isFiniteNumber(entry.z)) return false
    if (!isFiniteNumber(entry.width) || entry.width <= 0 || !isFiniteNumber(entry.height) || entry.height <= 0) return false
    if (ids.has(entry.id)) return false
    ids.add(entry.id)
  }
  return true
}

/** Keeps only what a place needs, dropping what older files carried. A place with nothing new stays as it was. */
export function trimVision(items: VisionItem[]): VisionItem[] {
  return items.map(({ id, cardId, x, y, width, z, hidden }) => ({
    id,
    cardId,
    x: Math.round(x),
    y: Math.round(y),
    ...(width !== undefined ? { width: Math.round(width) } : {}),
    ...(z !== undefined ? { z: Math.round(z) } : {}),
    ...(hidden ? { hidden: true } : {}),
  }))
}

export function trimImages(images: VisionImage[]): VisionImage[] {
  return images.map(({ id, image, x, y, width, height, z }) => ({
    id,
    image,
    x: Math.round(x),
    y: Math.round(y),
    width: Math.max(1, Math.round(width)),
    height: Math.max(1, Math.round(height)),
    z: Math.round(z),
  }))
}

/** Drops the places whose card is gone for good. A card in the trash or the archive is still alive. */
export function pruneVision(items: VisionItem[], liveCardIds: Set<string>) {
  return items.filter((item) => liveCardIds.has(item.cardId))
}

/** Moves a place to the card that replaced the old one, when a card and a task are turned into each other. */
export function followCard(items: VisionItem[], fromId: string, toId: string) {
  if (fromId === toId || items.some((item) => item.cardId === toId)) return items
  if (!items.some((item) => item.cardId === fromId)) return items
  return items.map((item) => (item.cardId === fromId ? { ...item, cardId: toId } : item))
}

type Rect = { x: number; y: number; width: number; height: number }

/** The first free slot, reading left to right, that touches no saved place, including those of cards not shown now. */
export function nextSpot(items: VisionItem[], columns = 5, others: Rect[] = []) {
  const stepX = VISION_SLOT.width + VISION_GAP
  const stepY = VISION_SLOT.height + VISION_GAP
  const taken: Rect[] = [
    ...items.map((item) => ({ x: item.x, y: item.y, width: Math.max(VISION_SLOT.width, item.width ?? 0), height: VISION_SLOT.height })),
    ...others,
  ]
  for (let index = 0; index < 600; index += 1) {
    const x = (index % columns) * stepX
    const y = Math.floor(index / columns) * stepY
    const blocked = taken.some(
      (rect) =>
        x < rect.x + rect.width &&
        x + VISION_SLOT.width > rect.x &&
        y < rect.y + rect.height &&
        y + VISION_SLOT.height > rect.y,
    )
    if (!blocked) return { x, y }
  }
  return { x: 0, y: 0 }
}

export type VisionBoard = { items: VisionItem[]; images: VisionImage[] }

export function layerOf(item: { z?: number }, index: number) {
  return item.z ?? index + 1
}

/** The layer of every thing on the board, cards and pictures together. */
function layers(board: VisionBoard) {
  return [
    ...board.items.map((item, index) => ({ kind: "card" as const, id: item.id, z: layerOf(item, index) })),
    ...board.images.map((image) => ({ kind: "image" as const, id: image.id, z: image.z })),
  ]
}

export function topLayer(board: VisionBoard) {
  return layers(board).reduce((top, entry) => Math.max(top, entry.z), 0)
}

function setLayer(board: VisionBoard, ref: VisionRef, z: number): VisionBoard {
  if (ref.kind === "card") {
    return { ...board, items: board.items.map((item) => (item.id === ref.id ? { ...item, z } : item)) }
  }
  return { ...board, images: board.images.map((image) => (image.id === ref.id ? { ...image, z } : image)) }
}

/** Puts one thing in front of, or behind, everything else. It stays as it is when it is already there. */
export function reorderLayer(board: VisionBoard, ref: VisionRef, where: "front" | "back"): VisionBoard {
  const all = layers(board)
  const own = all.find((entry) => entry.kind === ref.kind && entry.id === ref.id)
  if (!own) return board
  const others = all.filter((entry) => entry !== own)
  if (others.length === 0) return board
  if (where === "front") {
    const highest = Math.max(...others.map((entry) => entry.z))
    return own.z > highest ? board : setLayer(board, ref, highest + 1)
  }
  const lowest = Math.min(...others.map((entry) => entry.z))
  return own.z < lowest ? board : setLayer(board, ref, lowest - 1)
}

export function moveEntry(board: VisionBoard, ref: VisionRef, x: number, y: number): VisionBoard {
  const nextX = Math.round(x)
  const nextY = Math.round(y)
  if (ref.kind === "card") {
    return { ...board, items: board.items.map((item) => (item.id === ref.id ? { ...item, x: nextX, y: nextY } : item)) }
  }
  return { ...board, images: board.images.map((image) => (image.id === ref.id ? { ...image, x: nextX, y: nextY } : image)) }
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

/** Sets the width of one thing. A picture keeps its shape, so its height follows. */
export function resizeEntry(board: VisionBoard, ref: VisionRef, width: number): VisionBoard {
  if (ref.kind === "card") {
    const next = Math.round(clamp(width, CARD_MIN_WIDTH, CARD_MAX_WIDTH))
    return { ...board, items: board.items.map((item) => (item.id === ref.id ? { ...item, width: next } : item)) }
  }
  return {
    ...board,
    images: board.images.map((image) => {
      if (image.id !== ref.id) return image
      const next = Math.round(clamp(width, IMAGE_MIN_WIDTH, IMAGE_MAX_WIDTH))
      return { ...image, width: next, height: Math.max(1, Math.round((next * image.height) / image.width)) }
    }),
  }
}

/** Takes one thing off the board. A picture is deleted. A card is only hidden, and the card itself is never touched. */
export function removeEntry(board: VisionBoard, ref: VisionRef): VisionBoard {
  if (ref.kind === "image") return { ...board, images: board.images.filter((image) => image.id !== ref.id) }
  return { ...board, items: board.items.map((item) => (item.id === ref.id ? { ...item, hidden: true } : item)) }
}

/** Puts a hidden card back where it was. */
export function restoreCard(board: VisionBoard, itemId: string): VisionBoard {
  if (!board.items.some((item) => item.id === itemId && item.hidden)) return board
  return {
    ...board,
    items: board.items.map((item) => {
      if (item.id !== itemId) return item
      const { hidden: _hidden, ...rest } = item
      return rest
    }),
  }
}

/** Gives a place to each card that belongs on the board and has none yet, in the first free room. */
export function placeMissing(board: VisionBoard, qualifyingIds: string[], makeId: () => string): VisionBoard {
  const placed = new Set(board.items.map((item) => item.cardId))
  const missing = qualifyingIds.filter((id) => !placed.has(id))
  if (missing.length === 0) return board
  const items = [...board.items]
  let top = topLayer(board)
  const taken: Rect[] = board.images.map(({ x, y, width, height }) => ({ x, y, width, height }))
  for (const cardId of missing) {
    top += 1
    items.push({ id: makeId(), cardId, ...nextSpot(items, 5, taken), z: top })
  }
  return { ...board, items }
}

/** The size a new picture starts at: its own shape, with the long side at most IMAGE_START_SIDE. */
export function startSize(naturalWidth: number, naturalHeight: number) {
  if (!isFiniteNumber(naturalWidth) || !isFiniteNumber(naturalHeight) || naturalWidth <= 0 || naturalHeight <= 0) {
    return { width: IMAGE_START_SIDE, height: Math.round((IMAGE_START_SIDE * 3) / 4) }
  }
  const scale = Math.min(1, IMAGE_START_SIDE / Math.max(naturalWidth, naturalHeight))
  const width = Math.max(IMAGE_MIN_WIDTH, Math.round(naturalWidth * scale))
  return { width, height: Math.max(1, Math.round((width * naturalHeight) / naturalWidth)) }
}

export type NewVisionImage = { id: string; image: string; width: number; height: number }

/** Adds one free picture, centred on a point, in front of everything. There is no limit on how many. */
export function addImage(board: VisionBoard, spec: NewVisionImage, center: { x: number; y: number }, index = 0): VisionBoard {
  const size = startSize(spec.width, spec.height)
  const image: VisionImage = {
    id: spec.id,
    image: spec.image,
    x: Math.round(center.x - size.width / 2 + index * IMAGE_CASCADE),
    y: Math.round(center.y - size.height / 2 + index * IMAGE_CASCADE),
    width: size.width,
    height: size.height,
    z: topLayer(board) + 1,
  }
  return { ...board, images: [...board.images, image] }
}

type FileLike = { type: string }

/** The pictures among some files. Anything else a person drops or pastes is left alone. */
export function imageFiles<F extends FileLike>(files: ArrayLike<F> | null | undefined): F[] {
  return Array.from(files ?? []).filter((file) => file.type.startsWith("image/"))
}

type ClipboardLike<F extends FileLike> = {
  files?: ArrayLike<F> | null
  items?: ArrayLike<{ kind: string; type: string; getAsFile: () => F | null }> | null
}

/** The pictures on the clipboard: screenshots and copied files arrive as files, some browsers only as items. */
export function filesFromClipboard<F extends FileLike>(data: ClipboardLike<F> | null | undefined): F[] {
  const direct = imageFiles(data?.files)
  if (direct.length > 0) return direct
  const found: F[] = []
  for (const item of Array.from(data?.items ?? [])) {
    if (item.kind !== "file" || !item.type.startsWith("image/")) continue
    const file = item.getAsFile()
    if (file) found.push(file)
  }
  return found
}

export type ImportDeps<F> = {
  store: (file: F) => Promise<StoreResult>
  measure: (file: F) => Promise<{ width: number; height: number }>
  /** Called once per stored picture, in the order given, with its place in this batch. */
  add: (spec: { image: string; width: number; height: number }, index: number) => void
}

/**
 * Stores each picture and adds it to the board. Dropping, picking and pasting all end here. A picture that cannot be
 * stored is skipped and the rest go on. The count is not limited.
 */
export async function importImages<F extends FileLike>(
  files: readonly F[],
  deps: ImportDeps<F>,
): Promise<{ added: number; failure: StoreFailure | null }> {
  let added = 0
  let failure: StoreFailure | null = null
  for (const file of files) {
    const stored = await deps.store(file)
    if (!stored.ok) {
      failure ??= stored.reason
      continue
    }
    const size = await deps.measure(file).catch(() => ({ width: 0, height: 0 }))
    deps.add({ image: stored.id, width: size.width, height: size.height }, added)
    added += 1
  }
  return { added, failure }
}
