"use client"

import { Fragment, createContext, useCallback, useContext, useEffect, useRef, useState } from "react"
import { WORKSPACE_URL, emptyWorkspace, parseWorkspace, type WorkspaceDoc, type WorkspaceSliceKey } from "@/lib/workspace"

const SAVE_DELAY = 500
const LOAD_TIMEOUT_MS = 20_000
const TOUCH_EVENTS = ["pointerdown", "keydown", "input", "change", "paste", "drop"] as const

export type SaveStatus = "saving" | "saved" | "error" | "conflict" | null

type WorkspaceContextValue = {
  doc: WorkspaceDoc
  status: SaveStatus
  report: <K extends WorkspaceSliceKey>(key: K, value: WorkspaceDoc[K]) => void
  /** Swaps the whole workspace, saves it, and rebuilds every page from it. False when it could not be saved. */
  replace: (next: WorkspaceDoc) => Promise<boolean>
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null)

/** Loads the workspace before the pages mount, then writes later edits back to it. */
export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [phase, setPhase] = useState<"loading" | "ready" | "invalid">("loading")
  const [error, setError] = useState("")
  const [doc, setDoc] = useState<WorkspaceDoc | null>(null)
  const [status, setStatus] = useState<SaveStatus>(null)
  const docRef = useRef<WorkspaceDoc | null>(null)
  const savedRevision = useRef(0)
  const pending = useRef<WorkspaceDoc | null>(null)
  const timer = useRef<number | null>(null)
  const blocked = useRef(false)
  const unsaved = useRef(false)
  const touched = useRef(false)
  const startingJson = useRef("")
  const flushRef = useRef<(keepalive: boolean) => void>(() => {})
  const inflight = useRef<Promise<void>>(Promise.resolve())
  const [epoch, setEpoch] = useState(0)
  const [loadAttempt, setLoadAttempt] = useState(0)

  const flushNow = useCallback(async (keepalive: boolean) => {
    if (blocked.current || !pending.current) return
    const body = pending.current
    pending.current = null
    if (timer.current !== null) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
    setStatus("saving")
    try {
      const response = await sendWorkspace(body, savedRevision.current, keepalive)
      if (response.status === 409) {
        blocked.current = true
        pending.current = null
        setStatus("conflict")
        return
      }
      if (!response.ok) {
        pending.current = docRef.current
        setStatus("error")
        return
      }
      const payload = (await response.json()) as { revision?: unknown }
      if (typeof payload.revision !== "number") {
        pending.current = docRef.current
        setStatus("error")
        return
      }
      savedRevision.current = payload.revision
      unsaved.current = false
      const current = docRef.current
      if (current) {
        const saved = { ...current, revision: payload.revision }
        docRef.current = saved
        setDoc(saved)
      }
      setStatus(pending.current ? "saving" : "saved")
    } catch {
      pending.current = docRef.current
      setStatus("error")
    }
  }, [])

  const flush = useCallback(
    (keepalive: boolean) => {
      const run = flushNow(keepalive)
      inflight.current = run
      return run
    },
    [flushNow],
  )

  flushRef.current = (keepalive) => {
    void flush(keepalive)
  }

  const replace = useCallback(
    async (next: WorkspaceDoc) => {
      if (blocked.current) return false
      if (timer.current !== null) {
        window.clearTimeout(timer.current)
        timer.current = null
      }
      pending.current = null
      await inflight.current
      if (blocked.current) return false
      const incoming = { ...next, revision: savedRevision.current }
      unsaved.current = false
      docRef.current = incoming
      pending.current = incoming
      setDoc(incoming)
      setEpoch((value) => value + 1)
      await flush(false)
      return !blocked.current && pending.current === null
    },
    [flush],
  )

  const schedule = useCallback((next: WorkspaceDoc) => {
    if (blocked.current) return
    // A person with no saved file starts from an empty workspace. Nothing is written until they have
    // touched the page and changed something, so load-time effects can never create the file.
    if (unsaved.current && (!touched.current || JSON.stringify(next) === startingJson.current)) return
    pending.current = next
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => flushRef.current(false), SAVE_DELAY)
  }, [])

  const report = useCallback(
    <K extends WorkspaceSliceKey>(key: K, value: WorkspaceDoc[K]) => {
      const current = docRef.current
      if (!current || same(current[key], value)) return
      const next = { ...current, [key]: value }
      docRef.current = next
      setDoc(next)
      schedule(next)
    },
    [schedule],
  )

  useEffect(() => {
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), LOAD_TIMEOUT_MS)
    let cancel = false
    fetch(WORKSPACE_URL, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body = (await response.json()) as { doc?: unknown; error?: unknown }
        if (cancel) return
        if (!response.ok) {
          setError(typeof body.error === "string" ? body.error : "Could not read the workspace file.")
          setPhase("invalid")
          return
        }
        if (body.doc == null) {
          const empty = emptyWorkspace()
          docRef.current = empty
          savedRevision.current = 0
          unsaved.current = true
          touched.current = false
          startingJson.current = JSON.stringify(empty)
          setDoc(empty)
          setPhase("ready")
          return
        }
        unsaved.current = false
        const parsed = parseWorkspace(body.doc)
        if (!parsed.ok) {
          setError(parsed.reason)
          setPhase("invalid")
          return
        }
        docRef.current = parsed.doc
        savedRevision.current = parsed.doc.revision
        setDoc(parsed.doc)
        setStatus("saved")
        setPhase("ready")
      })
      .catch(() => {
        if (cancel) return
        setError("Could not read the workspace file.")
        setPhase("invalid")
      })
    return () => {
      cancel = true
      window.clearTimeout(timeout)
      controller.abort()
    }
  }, [loadAttempt])

  useEffect(() => {
    if (phase !== "ready") return
    const flushNow = () => flushRef.current(true)
    const onHide = () => {
      if (document.visibilityState === "hidden") flushNow()
    }
    const onTouch = (event: Event) => {
      if (event.isTrusted) touched.current = true
    }
    for (const name of TOUCH_EVENTS) window.addEventListener(name, onTouch, true)
    window.addEventListener("pagehide", flushNow)
    document.addEventListener("visibilitychange", onHide)
    return () => {
      for (const name of TOUCH_EVENTS) window.removeEventListener(name, onTouch, true)
      window.removeEventListener("pagehide", flushNow)
      document.removeEventListener("visibilitychange", onHide)
      if (timer.current !== null) window.clearTimeout(timer.current)
    }
  }, [phase])

  if (phase === "loading") {
    return <p className="flex min-h-dvh items-center justify-center text-sm text-ink-soft">Loading your cards…</p>
  }
  if (phase === "invalid" || !doc) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="text-sm text-ink-soft">{error}</p>
        <button
          type="button"
          onClick={() => {
            setError("")
            setPhase("loading")
            setLoadAttempt((attempt) => attempt + 1)
          }}
          className="rounded-md bg-ink px-4 py-2 text-sm text-board hover:opacity-90"
        >
          Retry
        </button>
      </div>
    )
  }

  return (
    <WorkspaceContext.Provider value={{ doc, status, report, replace }}>
      <Fragment key={epoch}>{children}</Fragment>
    </WorkspaceContext.Provider>
  )
}

export function useWorkspace() {
  const value = useContext(WorkspaceContext)
  if (!value) throw new Error("useWorkspace must be used inside WorkspaceProvider")
  return value
}

/** Writes one part of the workspace when it differs from the loaded document. */
export function useWorkspaceSlice<K extends WorkspaceSliceKey>(key: K, value: WorkspaceDoc[K]) {
  const { report } = useWorkspace()
  useEffect(() => {
    report(key, value)
  }, [key, report, value])
}

function same(left: unknown, right: unknown) {
  return JSON.stringify(left) === JSON.stringify(right)
}

async function sendWorkspace(doc: WorkspaceDoc, baseRevision: number, keepalive: boolean) {
  const init: RequestInit = {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ doc, baseRevision }),
    keepalive,
  }
  try {
    return await fetch(WORKSPACE_URL, init)
  } catch (error) {
    if (!keepalive) throw error
    return fetch(WORKSPACE_URL, { ...init, keepalive: false })
  }
}
