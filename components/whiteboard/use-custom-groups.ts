"use client"

import { useCallback, useEffect, useState } from "react"
import type { CustomGroup } from "@/lib/graph-clusters"
import {
  customGroupsStorageKey,
  removeCustomGroup,
  sanitizeCustomGroups,
  upsertCustomGroup,
} from "@/lib/graph-settings-model"

const newId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`

/**
 * The user's custom groups, kept in localStorage under the workspace key. The workspace document has no place for
 * view settings, and it is one per account, so the browser store is the per-workspace home for them. Custom groups
 * only decide how the graph groups cards; they never touch a card's tags or content.
 */
export function useCustomGroups(workspaceKey = "") {
  const storageKey = customGroupsStorageKey(workspaceKey)
  const [groups, setGroups] = useState<CustomGroup[]>([])

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(storageKey)
      setGroups(saved ? sanitizeCustomGroups(JSON.parse(saved)) : [])
    } catch {
      setGroups([])
    }
  }, [storageKey])

  const commit = useCallback(
    (change: (previous: CustomGroup[]) => CustomGroup[]) => {
      setGroups((previous) => {
        const next = change(previous)
        try {
          window.localStorage.setItem(storageKey, JSON.stringify(next))
        } catch {
          // A blocked store only means the groups last for this visit.
        }
        return next
      })
    },
    [storageKey],
  )

  /** Adds a group, or replaces the one with the same id. */
  const save = useCallback(
    (input: Omit<CustomGroup, "id"> & { id?: string }) => {
      const id = input.id ?? newId()
      commit((previous) => upsertCustomGroup(previous, { ...input, id }))
      return id
    },
    [commit],
  )

  const remove = useCallback((id: string) => commit((previous) => removeCustomGroup(previous, id)), [commit])

  return { groups, save, remove }
}
