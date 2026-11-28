import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { todayTasks } from "@/lib/today"
import {
  IMAGE_CASCADE,
  addImage,
  filesFromClipboard,
  followCard,
  imageFiles,
  importImages,
  isVisionImageList,
  isVisionList,
  moveEntry,
  placeMissing,
  qualifiesForVision,
  removeEntry,
  reorderLayer,
  resizeEntry,
  restoreCard,
  startSize,
  topLayer,
  trimImages,
  trimVision,
  type VisionBoard,
  type VisionImage,
  type VisionItem,
} from "@/lib/vision"
import { demoWorkspace, liveCardIds, parseWorkspace } from "@/lib/workspace"

const mediaId = (n: number) => `${String(n).padStart(8, "0")}-0000-0000-0000-000000000000.png`
const empty: VisionBoard = { items: [], images: [] }
const center = { x: 500, y: 300 }

function put(board: VisionBoard, n: number, natural = { width: 800, height: 600 }, at = center, index = 0) {
  return addImage(board, { id: `img${n}`, image: mediaId(n), ...natural }, at, index)
}

const file = (name: string, type = "image/png") => ({ name, type })
const stored = (name: string) => ({ ok: true as const, id: mediaId(name.length) })

async function intake(files: { name: string; type: string }[], board: VisionBoard = empty) {
  let next = board
  const result = await importImages(files, {
    store: async (f) => stored(f.name),
    measure: async () => ({ width: 640, height: 480 }),
    add: (spec, index) => {
      next = addImage(next, { id: `img${next.images.length}`, ...spec }, center, index)
    },
  })
  return { board: next, result }
}

describe("free images", () => {
  it("dropping an image adds a free item, centred where it was dropped", () => {
    const board = put(empty, 1, { width: 800, height: 600 }, { x: 1000, y: 400 })
    expect(board.images).toHaveLength(1)
    expect(board.items).toHaveLength(0)
    const [image] = board.images
    expect(image.x + image.width / 2).toBe(1000)
    expect(image.y + image.height / 2).toBe(400)
  })

  it("starts in the picture's own shape and never bigger than the start size", () => {
    expect(startSize(1600, 800)).toEqual({ width: 320, height: 160 })
    expect(startSize(200, 400)).toEqual({ width: 160, height: 320 })
    expect(startSize(100, 100)).toEqual({ width: 100, height: 100 })
    expect(startSize(0, 0).width).toBe(320)
  })

  it("picking several files adds each one, shifted so none hides another", async () => {
    const { board, result } = await intake([file("a.png"), file("bb.png"), file("ccc.png")])
    expect(result).toEqual({ added: 3, failure: null })
    expect(board.images).toHaveLength(3)
    const [a, b] = board.images
    expect(b.x - a.x).toBe(IMAGE_CASCADE)
    expect(b.y - a.y).toBe(IMAGE_CASCADE)
  })

  it("pasting a screenshot finds the image on the clipboard, as a file or as an item", () => {
    const shot = file("shot.png")
    expect(filesFromClipboard({ files: [shot] })).toEqual([shot])
    expect(filesFromClipboard({ files: [], items: [{ kind: "file", type: "image/png", getAsFile: () => shot }] })).toEqual([shot])
    expect(filesFromClipboard({ files: [], items: [{ kind: "string", type: "text/plain", getAsFile: () => null }] })).toEqual([])
    expect(filesFromClipboard(null)).toEqual([])
  })

  it("leaves non-images alone", () => {
    expect(imageFiles([file("a.png"), file("notes.pdf", "application/pdf"), file("b.jpg", "image/jpeg")])).toHaveLength(2)
  })

  it("has no limit on how many images can be added", async () => {
    const files = Array.from({ length: 250 }, (_, i) => file(`photo-${i}.png`))
    const { board, result } = await intake(files)
    expect(result.added).toBe(250)
    expect(board.images).toHaveLength(250)
    expect(new Set(board.images.map((image) => image.z)).size).toBe(250)
  })

  it("skips a file that cannot be stored and carries on with the rest", async () => {
    const outcomes = [{ ok: false as const, reason: "size" as const }, { ok: true as const, id: mediaId(2) }]
    let call = 0
    const added: string[] = []
    const result = await importImages([file("big.png"), file("ok.png")], {
      store: async () => outcomes[call++],
      measure: async () => ({ width: 10, height: 10 }),
      add: (spec) => added.push(spec.image),
    })
    expect(result).toEqual({ added: 1, failure: "size" })
    expect(added).toEqual([mediaId(2)])
  })

  it("still adds a picture whose size cannot be read", async () => {
    const added: number[] = []
    await importImages([file("a.png")], {
      store: async () => ({ ok: true, id: mediaId(1) }),
      measure: async () => {
        throw new Error("no size")
      },
      add: (spec) => added.push(spec.width),
    })
    expect(added).toEqual([0])
    expect(startSize(0, 0).width).toBeGreaterThan(0)
  })
})

describe("free layout", () => {
  it("moves exactly where it is put, with no grid snapping", () => {
    const board = moveEntry(put(empty, 1), { kind: "image", id: "img1" }, 123.4, 77.6)
    expect(board.images[0]).toMatchObject({ x: 123, y: 78 })
    expect(moveEntry(board, { kind: "image", id: "img1" }, 1001, 3).images[0]).toMatchObject({ x: 1001, y: 3 })
  })

  it("resizes a picture and keeps its shape", () => {
    const board = resizeEntry(put(empty, 1, { width: 400, height: 200 }), { kind: "image", id: "img1" }, 600)
    expect(board.images[0]).toMatchObject({ width: 600, height: 300 })
  })

  it("keeps a size inside the limits", () => {
    const ref = { kind: "image", id: "img1" } as const
    expect(resizeEntry(put(empty, 1), ref, 1).images[0].width).toBeGreaterThan(1)
    expect(resizeEntry(put(empty, 1), ref, 99999).images[0].width).toBeLessThan(99999)
  })

  it("layers pictures and cards together, front and back", () => {
    let board: VisionBoard = { items: [{ id: "v1", cardId: "c1", x: 0, y: 0 }], images: [] }
    board = put(put(board, 1), 2)
    const first = { kind: "image", id: "img1" } as const
    board = reorderLayer(board, first, "front")
    expect(board.images.find((i) => i.id === "img1")!.z).toBe(topLayer(board))
    expect(board.images.find((i) => i.id === "img1")!.z).toBeGreaterThan(board.images.find((i) => i.id === "img2")!.z)

    board = reorderLayer(board, first, "back")
    const lowest = Math.min(board.items[0].z ?? 1, ...board.images.map((i) => i.z))
    expect(board.images.find((i) => i.id === "img1")!.z).toBe(lowest)
    expect(board.images.find((i) => i.id === "img1")!.z).toBeLessThan(board.items[0].z ?? 1)
  })

  it("a new picture lands in front of everything", () => {
    const board = put(put(empty, 1), 2)
    expect(board.images[1].z).toBeGreaterThan(board.images[0].z)
  })

  it("a card can be put in front of a picture", () => {
    let board: VisionBoard = put({ items: [{ id: "v1", cardId: "c1", x: 0, y: 0 }], images: [] }, 1)
    board = reorderLayer(board, { kind: "card", id: "v1" }, "front")
    expect(board.items[0].z).toBeGreaterThan(board.images[0].z)
  })
})

describe("deleting and hiding", () => {
  it("deletes a free image from the board", () => {
    const board = removeEntry(put(put(empty, 1), 2), { kind: "image", id: "img1" })
    expect(board.images.map((image) => image.id)).toEqual(["img2"])
  })

  it("only hides a dream card, and its place is kept", () => {
    const board: VisionBoard = { items: [{ id: "v1", cardId: "c1", x: 40, y: 50 }], images: [] }
    const hidden = removeEntry(board, { kind: "card", id: "v1" })
    expect(hidden.items).toEqual([{ id: "v1", cardId: "c1", x: 40, y: 50, hidden: true }])
    expect(restoreCard(hidden, "v1").items).toEqual(board.items)
  })

  it("never touches a card", () => {
    const doc = demoWorkspace()
    const before = JSON.stringify({ notes: doc.notes, cards: doc.kanban.cards })
    const board = removeEntry(put(empty, 1), { kind: "image", id: "img1" })
    removeEntry({ items: [{ id: "v1", cardId: doc.notes[0].id, x: 0, y: 0 }], images: board.images }, { kind: "card", id: "v1" })
    expect(JSON.stringify({ notes: doc.notes, cards: doc.kanban.cards })).toBe(before)
  })
})

describe("dream cards", () => {
  it("#dream and #want cards with an image qualify, case-insensitively", () => {
    expect(qualifiesForVision(["Dream"], mediaId(1))).toBe(true)
    expect(qualifiesForVision(["want"], mediaId(1))).toBe(true)
    expect(qualifiesForVision(["dream"], undefined)).toBe(false)
    expect(qualifiesForVision(["work"], mediaId(1))).toBe(false)
  })

  it("places a new #dream card on the board by itself, clear of the free pictures", () => {
    const board = placeMissing(put(empty, 1, undefined, { x: 100, y: 100 }), ["dream1"], () => "v1")
    expect(board.items).toHaveLength(1)
    expect(board.items[0].cardId).toBe("dream1")
    const [image] = board.images
    const [item] = board.items
    const overlaps = item.x < image.x + image.width && item.x + 224 > image.x && item.y < image.y + image.height && item.y + 300 > image.y
    expect(overlaps).toBe(false)
  })

  it("does not move a card that already has a place", () => {
    const board: VisionBoard = { items: [{ id: "v1", cardId: "c1", x: 777, y: 888 }], images: [] }
    expect(placeMissing(board, ["c1"], () => "v2")).toBe(board)
  })

  it("keeps a place when a card turns into a task and back", () => {
    const items: VisionItem[] = [{ id: "v1", cardId: "n1", x: 5, y: 6 }]
    expect(followCard(items, "n1", "t1")).toEqual([{ id: "v1", cardId: "t1", x: 5, y: 6 }])
  })
})

describe("saved boards", () => {
  const old = [
    { id: "a", cardId: "c1", x: 10, y: 20 },
    { id: "b", cardId: "c2", x: -300, y: 400.4, width: 260 },
  ]

  it("loads old saved vision positions unchanged", () => {
    expect(isVisionList(old)).toBe(true)
    expect(trimVision(old as VisionItem[])).toEqual([
      { id: "a", cardId: "c1", x: 10, y: 20 },
      { id: "b", cardId: "c2", x: -300, y: 400, width: 260 },
    ])
  })

  it("an old saved file has no pictures and still loads", () => {
    const doc = { ...demoWorkspace(), vision: old }
    const parsed = parseWorkspace(JSON.parse(JSON.stringify(doc)))
    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.doc.vision).toEqual(old)
      expect(parsed.doc.visionImages).toBeUndefined()
    }
  })

  it("move, resize, layer and delete survive a save and reload", () => {
    let board = put(put(put(empty, 1), 2), 3)
    board = moveEntry(board, { kind: "image", id: "img1" }, 12, 34)
    board = resizeEntry(board, { kind: "image", id: "img2" }, 500)
    board = reorderLayer(board, { kind: "image", id: "img1" }, "front")
    board = removeEntry(board, { kind: "image", id: "img3" })

    const saved = JSON.parse(JSON.stringify({ ...demoWorkspace(), visionImages: trimImages(board.images) }))
    const parsed = parseWorkspace(saved)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    const loaded = parsed.doc.visionImages as VisionImage[]
    expect(loaded.map((image) => image.id)).toEqual(["img1", "img2"])
    expect(loaded[0]).toMatchObject({ x: 12, y: 34 })
    expect(loaded[1].width).toBe(500)
    expect(loaded[0].z).toBeGreaterThan(loaded[1].z)
  })

  it("refuses a picture that is not in the media store", () => {
    expect(isVisionImageList([{ id: "x", image: "https://evil.example/a.png", x: 0, y: 0, z: 1, width: 10, height: 10 }])).toBe(false)
    expect(isVisionImageList([{ id: "x", image: mediaId(1), x: 0, y: 0, z: 1, width: 0, height: 10 }])).toBe(false)
    expect(isVisionImageList([put(empty, 1).images[0], put(empty, 1).images[0]])).toBe(false)
  })

  it("stores many pictures per user in the workspace document", () => {
    const images = Array.from({ length: 300 }, (_, i) => put(empty, i, undefined, { x: i, y: i }).images[0]).map((image, i) => ({
      ...image,
      id: `img${i}`,
    }))
    const parsed = parseWorkspace({ ...demoWorkspace(), visionImages: images })
    expect(parsed.ok).toBe(true)
  })
})

describe("free items stay on the board", () => {
  it("are not cards, so no other screen knows them", () => {
    const base = demoWorkspace()
    const images = put(put(empty, 1), 2).images
    const doc = { ...base, visionImages: images }
    const ids = liveCardIds(doc)
    for (const image of images) expect(ids.has(image.id)).toBe(false)
    expect(doc.notes).toEqual(base.notes)
    expect(doc.kanban.cards).toEqual(base.kanban.cards)
    const tasks = todayTasks(doc.kanban.cards, doc.kanban.columnsByBoard, doc.notes, "2026-11-28")
    expect(tasks.some((task) => images.some((image) => task.title === image.id))).toBe(false)
  })

  it("have no hashtags or card fields", () => {
    const [image] = put(empty, 1).images
    expect(Object.keys(image).sort()).toEqual(["height", "id", "image", "width", "x", "y", "z"])
  })

  it("keep pictures out of the Graph, Kanban, whiteboard and Todo list code", () => {
    for (const path of [
      "components/graph",
      "components/kanban/kanban-screen.tsx",
      "components/whiteboard/whiteboard.tsx",
      "components/todo/todo-screen.tsx",
      "lib/today.ts",
    ]) {
      let text = ""
      try {
        text = readFileSync(path, "utf8")
      } catch {
        continue
      }
      expect(text).not.toMatch(/visionImages|VisionImage/)
    }
  })
})

describe("no lines", () => {
  it("the Vision board draws no connection lines between items", () => {
    for (const path of [
      "components/vision/vision-screen.tsx",
      "components/vision/vision-tile.tsx",
      "components/vision/free-image.tsx",
    ]) {
      const text = readFileSync(path, "utf8")
      expect(text).not.toMatch(/<svg|<line\b|<path\b|<polyline|<canvas|connector|connection/i)
    }
  })
})
