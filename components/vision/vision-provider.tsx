"use client"

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react"
import { useGoals } from "@/components/goals-provider"
import { useKanban } from "@/components/kanban/kanban-provider"
import { useWorkspace, useWorkspaceSlice } from "@/components/workspace-provider"
import {
  addImage,
  followCard,
  moveEntry,
  placeMissing,
  pruneVision,
  qualifiesForVision,
  removeEntry,
  reorderLayer,
  resizeEntry,
  restoreCard,
  trimImages,
  trimVision,
  type NewVisionImage,
  type VisionBoard,
  type VisionImage,
  type VisionItem,
  type VisionRef,
} from "@/lib/vision"
import { liveCardIds, newId } from "@/lib/workspace"

type VisionState = {
  /** Every saved place of a card, including those of cards that do not qualify or are hidden right now. */
  items: VisionItem[]
  /** The free pictures. They are not cards, so no other screen sees them. */
  images: VisionImage[]
  /** The ids of the cards that belong on the board now: they have an image and #dream or #want. */
  qualifying: Set<string>
  move: (ref: VisionRef, x: number, y: number) => void
  resize: (ref: VisionRef, width: number) => void
  layer: (ref: VisionRef, where: "front" | "back") => void
  /** Deletes a free picture, or hides a card. A card is never deleted from here. */
  remove: (ref: VisionRef) => void
  restore: (itemId: string) => void
  /** Adds one free picture, centred on a point of the board. `index` shifts each of several added together. */
  addImage: (spec: Omit<NewVisionImage, "id">, center: { x: number; y: number }, index?: number) => void
  /** Called when a card is deleted for good, so no place is left pointing at nothing. */
  removeCard: (cardId: string) => void
  /** Called when a card and a task are turned into each other, so the place follows the card. */
  followCard: (fromId: string, toId: string) => void
}

const VisionContext = createContext<VisionState | null>(null)

/**
 * Holds the Vision board above the pages. Which cards show is not stored: a card shows when it exists, has an image,
 * and has #dream or #want. Only its place is saved, apart from the Whiteboard and the Kanban. The free pictures are
 * saved here too, in the person's workspace, so they follow the person to every device.
 */
export function VisionProvider({ children }: { children: React.ReactNode }) {
  const { doc } = useWorkspace()
  const { notes } = useGoals()
  const { cards } = useKanban()
  const [board, setBoard] = useState<VisionBoard>(() => ({
    items: trimVision(pruneVision(doc.vision ?? [], liveCardIds(doc))),
    images: trimImages(doc.visionImages ?? []),
  }))
  const { items, images } = board
  const savedItems = useMemo(() => (items.length > 0 ? items : undefined), [items])
  const savedImages = useMemo(() => (images.length > 0 ? images : undefined), [images])
  useWorkspaceSlice("vision", savedItems)
  useWorkspaceSlice("visionImages", savedImages)

  const qualifyingList = useMemo(
    () => [
      ...notes.filter((note) => qualifiesForVision(note.hashtags, note.image)).map((note) => note.id),
      ...cards.filter((card) => qualifiesForVision(card.hashtags, card.image)).map((card) => card.id),
    ],
    [notes, cards],
  )
  const qualifyingKey = qualifyingList.join("|")
  const qualifying = useMemo(() => new Set(qualifyingList), [qualifyingList])

  useEffect(() => {
    setBoard((previous) => placeMissing(previous, qualifyingList, () => newId("vision")))
    // The key stands for the list; the list itself changes identity on every card edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qualifyingKey])

  const move = useCallback((ref: VisionRef, x: number, y: number) => setBoard((previous) => moveEntry(previous, ref, x, y)), [])
  const resize = useCallback((ref: VisionRef, width: number) => setBoard((previous) => resizeEntry(previous, ref, width)), [])
  const layer = useCallback(
    (ref: VisionRef, where: "front" | "back") => setBoard((previous) => reorderLayer(previous, ref, where)),
    [],
  )
  const remove = useCallback((ref: VisionRef) => setBoard((previous) => removeEntry(previous, ref)), [])
  const restore = useCallback((itemId: string) => setBoard((previous) => restoreCard(previous, itemId)), [])

  const add = useCallback(
    (spec: Omit<NewVisionImage, "id">, center: { x: number; y: number }, index = 0) =>
      setBoard((previous) => addImage(previous, { ...spec, id: newId("vision-image") }, center, index)),
    [],
  )

  const removeCard = useCallback((cardId: string) => {
    setBoard((previous) =>
      previous.items.some((item) => item.cardId === cardId)
        ? { ...previous, items: previous.items.filter((item) => item.cardId !== cardId) }
        : previous,
    )
  }, [])

  const follow = useCallback((fromId: string, toId: string) => {
    setBoard((previous) => {
      const next = followCard(previous.items, fromId, toId)
      return next === previous.items ? previous : { ...previous, items: next }
    })
  }, [])

  const value = useMemo<VisionState>(
    () => ({
      items,
      images,
      qualifying,
      move,
      resize,
      layer,
      remove,
      restore,
      addImage: add,
      removeCard,
      followCard: follow,
    }),
    [items, images, qualifying, move, resize, layer, remove, restore, add, removeCard, follow],
  )

  return <VisionContext.Provider value={value}>{children}</VisionContext.Provider>
}

export function useVision() {
  const value = useContext(VisionContext)
  if (!value) throw new Error("useVision must be used inside VisionProvider")
  return value
}
