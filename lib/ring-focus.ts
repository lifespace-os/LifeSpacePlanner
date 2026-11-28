import { goalRingOf, type GoalRing, type Note } from "@/lib/board-data"

/** The cards that hold a goal level, from the level nearest the mission outward. */
export function ringCardsOf(notes: Note[], rings: GoalRing[]): Note[] {
  return notes
    .filter((note) => goalRingOf(note, rings) >= 0)
    .sort((a, b) => goalRingOf(a, rings) - goalRingOf(b, rings) || a.z - b.z)
}

/**
 * A ring card and the cards below it. Card-to-card links no longer exist, so only the card itself is in the set.
 */
export function belowIds(focusId: string, _notes?: Note[], _rings?: GoalRing[]): Set<string> {
  return new Set([focusId])
}
