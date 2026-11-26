"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import clsx from "clsx"
import useSWRImmutable from "swr/immutable"
import { Check, LoaderCircle, Wand2, X } from "lucide-react"
import { useLanguage } from "@/components/language-provider"
import { requestSuggestions, type SuggestOutcome } from "@/lib/assistant/client"
import type { Suggestion } from "@/lib/assistant/suggest-tags"

export type SuggestTarget = { id: string; text: string; hashtags: string[] }

type Decision = "accepted" | "rejected"

const ERROR_KEY = {
  rate: "wand.error.rate",
  off: "wand.error.off",
  partial: "wand.error.partial",
  generic: "wand.error.generic",
} as const

function Chip({
  tag,
  isNew,
  structural,
  onRemove,
  disabled,
}: {
  tag: string
  isNew: boolean
  structural: boolean
  onRemove?: () => void
  disabled?: boolean
}) {
  const { t } = useLanguage()
  return (
    <li
      className={clsx(
        "inline-flex items-center gap-1 rounded-full border py-0.5 pl-2 text-xs font-medium",
        onRemove ? "pr-0.5" : "pr-2",
        structural ? "border-dashed border-ink/50 bg-desk text-ink" : "border-line bg-board text-ink",
      )}
    >
      <span>#{tag}</span>
      {structural ? <span className="text-[10px] font-normal uppercase tracking-wide text-ink-soft">{t("wand.chip.structural")}</span> : null}
      {isNew ? <span className="rounded-full bg-accent px-1.5 text-[10px] font-semibold uppercase tracking-wide text-board">{t("wand.chip.new")}</span> : null}
      {onRemove ? (
        <button
          type="button"
          onClick={onRemove}
          disabled={disabled}
          aria-label={t("wand.chip.remove", { tag })}
          className="inline-flex size-5 items-center justify-center rounded-full text-ink-soft hover:bg-line/50 hover:text-release focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40"
        >
          <X className="size-3" aria-hidden="true" />
        </button>
      ) : null}
    </li>
  )
}

/** The review window. Each card shows its suggested hashtags; nothing is written until Accept. */
export function TagSuggestionsDialog({
  targets,
  structural,
  onAccept,
  onClose,
}: {
  targets: SuggestTarget[]
  /** Lower-case structural hashtags, so their chips look different. */
  structural: Set<string>
  onAccept: (id: string, tags: string[]) => void
  onClose: () => void
}) {
  const { t, tn, lang } = useLanguage()
  const [runId] = useState(() => Math.random().toString(36).slice(2))
  const [decisions, setDecisions] = useState<Record<string, Decision>>({})
  const [removed, setRemoved] = useState<Record<string, string[]>>({})
  const closeRef = useRef<HTMLButtonElement>(null)

  const { data, isValidating, mutate } = useSWRImmutable<SuggestOutcome>(
    ["suggest-tags", runId],
    () =>
      requestSuggestions(
        targets.map((target) => ({ id: target.id, text: target.text, tags: target.hashtags })),
        lang,
      ),
    { shouldRetryOnError: false },
  )

  useEffect(() => {
    closeRef.current?.focus()
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [onClose])

  const rows = useMemo(() => {
    const byId = new Map(targets.map((target) => [target.id, target]))
    return (data?.suggestions ?? []).flatMap((suggestion: Suggestion) => {
      const target = byId.get(suggestion.id)
      return target ? [{ target, suggestion }] : []
    })
  }, [data, targets])

  const loading = data === undefined || isValidating
  const kept = (suggestion: Suggestion) => suggestion.add.filter((tag) => !(removed[suggestion.id] ?? []).includes(tag))
  const pending = rows.filter((row) => !decisions[row.suggestion.id])
  const acceptable = pending.filter((row) => kept(row.suggestion).length > 0)

  function accept(suggestion: Suggestion) {
    const tags = kept(suggestion)
    if (tags.length === 0) return
    onAccept(suggestion.id, tags)
    setDecisions((prev) => ({ ...prev, [suggestion.id]: "accepted" }))
  }

  function reject(id: string) {
    setDecisions((prev) => ({ ...prev, [id]: "rejected" }))
  }

  function retry() {
    setDecisions({})
    setRemoved({})
    void mutate(undefined, { revalidate: true })
  }

  const structuralTags = useMemo(() => structural, [structural])

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center bg-ink/40 p-4" onPointerDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="tag-suggestions-title"
        onPointerDown={(event) => event.stopPropagation()}
        className="flex max-h-[min(40rem,calc(100dvh-2rem))] w-full max-w-xl flex-col rounded-2xl border border-line bg-card text-ink shadow-[0_24px_60px_-20px_rgba(35,39,43,0.55)]"
      >
        <header className="flex items-start gap-3 border-b border-line px-5 py-4">
          <Wand2 className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <h2 id="tag-suggestions-title" className="text-base font-semibold">
              {t("wand.title")}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-ink-soft">{t("wand.note")}</p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label={t("wand.close")}
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-ink-soft hover:bg-desk hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4" aria-live="polite">
          {loading ? (
            <p role="status" className="flex items-center gap-2 text-sm text-ink-soft">
              <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
              {t("wand.loading")}
            </p>
          ) : (
            <>
              {data?.error ? (
                <div role="alert" className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-release/40 bg-release/10 px-3 py-2 text-sm">
                  <span className="min-w-0">{t(ERROR_KEY[data.error])}</span>
                  {data.error !== "off" ? (
                    <button
                      type="button"
                      onClick={retry}
                      className="shrink-0 rounded-md border border-line bg-board px-2.5 py-1 text-xs font-medium hover:bg-desk focus-visible:outline-2 focus-visible:outline-accent"
                    >
                      {t("wand.retry")}
                    </button>
                  ) : null}
                </div>
              ) : null}
              {rows.length === 0 && !data?.error ? <p className="text-sm text-ink-soft">{t("wand.empty")}</p> : null}
              <ul className="flex flex-col gap-3">
                {rows.map(({ target, suggestion }) => {
                  const decision = decisions[suggestion.id]
                  const tags = kept(suggestion)
                  const newSet = new Set(suggestion.newTags.map((tag) => tag.toLowerCase()))
                  return (
                    <li
                      key={suggestion.id}
                      className={clsx("rounded-xl border border-line bg-board p-3", decision && "opacity-60")}
                    >
                      <p className="line-clamp-3 break-words text-sm">{target.text.trim() || t("wand.untitled")}</p>
                      {target.hashtags.length > 0 ? (
                        <p className="mt-1 break-words text-xs text-ink-soft">{target.hashtags.map((tag) => `#${tag}`).join(" ")}</p>
                      ) : null}
                      <ul className="mt-2 flex flex-wrap gap-1.5">
                        {suggestion.add.map((tag) => {
                          const gone = (removed[suggestion.id] ?? []).includes(tag)
                          if (gone) return null
                          return (
                            <Chip
                              key={tag}
                              tag={tag}
                              isNew={newSet.has(tag.toLowerCase())}
                              structural={structuralTags.has(tag.toLowerCase())}
                              disabled={Boolean(decision)}
                              onRemove={decision ? undefined : () => setRemoved((prev) => ({ ...prev, [suggestion.id]: [...(prev[suggestion.id] ?? []), tag] }))}
                            />
                          )
                        })}
                      </ul>
                      {suggestion.reason ? <p className="mt-2 text-xs leading-relaxed text-ink-soft">{suggestion.reason}</p> : null}
                      <div className="mt-3 flex items-center gap-2">
                        {decision ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-ink-soft">
                            {decision === "accepted" ? <Check className="size-3.5" aria-hidden="true" /> : <X className="size-3.5" aria-hidden="true" />}
                            {t(decision === "accepted" ? "wand.accepted" : "wand.rejected")}
                          </span>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={tags.length === 0}
                              onClick={() => accept(suggestion)}
                              className="h-8 rounded-md bg-ink px-3 text-xs font-medium text-board hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-40"
                            >
                              {t("wand.accept")}
                            </button>
                            <button
                              type="button"
                              onClick={() => reject(suggestion.id)}
                              className="h-8 rounded-md border border-line px-3 text-xs font-medium hover:bg-desk focus-visible:outline-2 focus-visible:outline-accent"
                            >
                              {t("wand.reject")}
                            </button>
                          </>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>
              {rows.length > 0 ? <p className="mt-4 text-xs leading-relaxed text-ink-soft">{t("wand.legend")}</p> : null}
            </>
          )}
        </div>

        <footer className="flex items-center justify-between gap-3 border-t border-line px-5 py-3">
          <span className="text-xs text-ink-soft">{rows.length > 0 ? tn("wand.remaining", pending.length) : null}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading || acceptable.length === 0}
              onClick={() => acceptable.forEach((row) => accept(row.suggestion))}
              className="h-8 rounded-md bg-accent px-3 text-xs font-medium text-board hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-40"
            >
              {t("wand.acceptAll")}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="h-8 rounded-md border border-line px-3 text-xs font-medium hover:bg-desk focus-visible:outline-2 focus-visible:outline-accent"
            >
              {t("wand.close")}
            </button>
          </div>
        </footer>
      </div>
    </div>
  )
}
