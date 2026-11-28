"use client"

import { useCallback, useEffect, useId, useRef, useState } from "react"
import clsx from "clsx"
import { ChevronLeft, ChevronRight, ListPlus, Plus, X } from "lucide-react"
import { useLanguage } from "@/components/language-provider"
import { QUICK_TITLE_MAX } from "@/lib/quick-add"

const HIDDEN_COOKIE = "kaizen_add_button_hidden"
const ONE_YEAR = 60 * 60 * 24 * 365

/**
 * Whether the person tucked the add button away. It is a screen preference, not workspace data, so it
 * stays out of the stored document: a plain cookie remembers it in this browser.
 */
export function useAddButtonHidden() {
  const [hidden, setHiddenState] = useState(false)

  useEffect(() => {
    setHiddenState(document.cookie.split("; ").includes(`${HIDDEN_COOKIE}=1`))
  }, [])

  const setHidden = useCallback((next: boolean) => {
    setHiddenState(next)
    document.cookie = `${HIDDEN_COOKIE}=${next ? 1 : 0}; path=/; max-age=${ONE_YEAR}; samesite=lax`
  }, [])

  return [hidden, setHidden] as const
}

export type AddResult = { ok: boolean; message: string }

type Props = {
  hidden: boolean
  onHiddenChange: (hidden: boolean) => void
  /** Makes a task in the Backlog column. Null when this board has no Backlog column. */
  onAddToBacklog: ((title: string) => AddResult) | null
}

/** Round "+" at the bottom-left of the board with a small speed-dial menu. It can tuck into a slim edge tab. */
export function AddCardFab({ hidden, onHiddenChange, onAddToBacklog }: Props) {
  const { t } = useLanguage()
  const menuId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<"menu" | "backlog">("menu")
  const [draft, setDraft] = useState("")
  const [feedback, setFeedback] = useState<AddResult | null>(null)

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false)
    setMode("menu")
    setDraft("")
    setFeedback(null)
    if (returnFocus) buttonRef.current?.focus()
  }, [])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) close(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      event.stopPropagation()
      close(true)
    }
    document.addEventListener("pointerdown", onPointerDown)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("pointerdown", onPointerDown)
      document.removeEventListener("keydown", onKey)
    }
  }, [open, close])

  useEffect(() => {
    if (open && mode === "backlog") inputRef.current?.focus()
  }, [open, mode])

  if (hidden) {
    return (
      <button
        type="button"
        onClick={() => onHiddenChange(false)}
        aria-label={t("fab.show")}
        title={t("fab.show")}
        className="absolute bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-0 z-30 flex h-14 w-5 items-center justify-center rounded-r-lg bg-accent text-board shadow-md transition-[width] hover:w-7 focus-visible:w-7 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
      >
        <ChevronRight aria-hidden="true" className="size-4" />
      </button>
    )
  }

  const submit = () => {
    const title = draft.trim()
    if (!title || !onAddToBacklog) return
    const result = onAddToBacklog(title)
    setFeedback(result)
    if (result.ok) setDraft("")
    inputRef.current?.focus()
  }

  return (
    <div
      ref={rootRef}
      className="absolute bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-4 z-30 flex items-end gap-1.5 sm:left-6"
    >
      <div className="relative">
        {open && (
          <div
            id={menuId}
            role="group"
            aria-label={t("fab.menuLabel")}
            className="absolute bottom-full left-0 mb-3 w-[min(20rem,calc(100vw-2rem))] rounded-xl border border-line bg-card p-2 shadow-lg"
          >
            {mode === "menu" ? (
              <ul className="flex flex-col">
                <li>
                  <button
                    type="button"
                    disabled={!onAddToBacklog}
                    onClick={() => setMode("backlog")}
                    className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium text-ink transition-colors hover:bg-line/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:text-ink-soft/60 disabled:hover:bg-transparent"
                  >
                    <ListPlus aria-hidden="true" className="size-4 shrink-0 text-accent" />
                    {t("fab.addToBacklog")}
                  </button>
                  {!onAddToBacklog && <p className="px-3 pb-2 text-xs text-ink-soft">{t("fab.noColumn")}</p>}
                </li>
              </ul>
            ) : (
              <div className="flex flex-col gap-2 p-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor={`${menuId}-title`} className="text-sm font-medium text-ink">
                    {t("fab.addToBacklog")}
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setMode("menu")
                      setFeedback(null)
                    }}
                    aria-label={t("fab.back")}
                    title={t("fab.back")}
                    className="flex size-8 items-center justify-center rounded-md text-ink-soft hover:bg-line/50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                  >
                    <ChevronLeft aria-hidden="true" className="size-4" />
                  </button>
                </div>
                <input
                  id={`${menuId}-title`}
                  ref={inputRef}
                  type="text"
                  value={draft}
                  maxLength={QUICK_TITLE_MAX}
                  onChange={(event) => {
                    setDraft(event.target.value)
                    setFeedback(null)
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter" || event.nativeEvent.isComposing || event.keyCode === 229) return
                    event.preventDefault()
                    submit()
                  }}
                  placeholder={t("fab.titlePlaceholder")}
                  aria-label={t("fab.titleLabel")}
                  aria-describedby={`${menuId}-hint`}
                  enterKeyHint="done"
                  autoComplete="off"
                  className="min-h-11 w-full rounded-md border border-line bg-board px-3 text-base text-ink placeholder:text-ink-soft focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent sm:text-sm"
                />
                <p id={`${menuId}-hint`} className="text-xs text-ink-soft">
                  {t("fab.titleHint")}
                </p>
                <p role="status" aria-live="polite" className={clsx("text-xs empty:hidden", feedback?.ok ? "text-ink-soft" : "text-release")}>
                  {feedback?.message}
                </p>
              </div>
            )}
          </div>
        )}

        <button
          ref={buttonRef}
          type="button"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          aria-label={open ? t("fab.close") : t("fab.open")}
          title={open ? t("fab.close") : t("fab.open")}
          onClick={() => (open ? close(false) : setOpen(true))}
          className="flex size-14 items-center justify-center rounded-full bg-accent text-board shadow-lg transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
        >
          {open ? <X aria-hidden="true" className="size-6" /> : <Plus aria-hidden="true" className="size-6" />}
        </button>
      </div>

      {!open && (
        <button
          type="button"
          onClick={() => onHiddenChange(true)}
          aria-label={t("fab.hide")}
          title={t("fab.hide")}
          className="mb-1 flex size-7 items-center justify-center rounded-full border border-line bg-card text-ink-soft shadow-sm hover:bg-line/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <ChevronLeft aria-hidden="true" className="size-4" />
        </button>
      )}
    </div>
  )
}
