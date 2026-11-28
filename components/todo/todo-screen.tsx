"use client"

import { useMemo, useState } from "react"
import clsx from "clsx"
import { Check } from "lucide-react"
import { useGoals } from "@/components/goals-provider"
import { useKanban } from "@/components/kanban/kanban-provider"
import { useLanguage } from "@/components/language-provider"
import { moveStatus } from "@/lib/kanban-move"
import { todayIso } from "@/lib/repeat"
import { dailyTasks, toggleDaily, type DailyTask } from "@/lib/todo-list"
import { newId } from "@/lib/workspace"

export function TodoScreen() {
  const { cards, columnsByBoard, setCards } = useKanban()
  const { notes } = useGoals()
  const { t, locale } = useLanguage()
  const [status, setStatus] = useState("")
  const today = todayIso()

  const { open, done } = useMemo(() => dailyTasks(cards, columnsByBoard, notes, today), [cards, columnsByBoard, notes, today])
  const heading = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" }).format(
    new Date(`${today}T12:00:00`),
  )

  const toggle = (task: DailyTask) => {
    const result = toggleDaily(cards, columnsByBoard, task, today, () => newId("card"))
    if (result.kind === "full") {
      setStatus(moveStatus(t, result.plan, task.title))
      return
    }
    if (result.kind === "none") return
    setCards(result.cards)
    setStatus(t(task.done ? "todo.reopened" : "todo.finished", { title: task.title }))
  }

  return (
    <main className="mx-auto flex w-full max-w-[720px] flex-col gap-6 px-4 py-6 sm:px-6">
      <header>
        <p className="text-sm text-ink-soft">{t("todo.title")}</p>
        <h1 className="font-serif text-3xl font-medium capitalize leading-tight tracking-tight text-ink">
          <time dateTime={today}>{heading}</time>
        </h1>
      </header>

      {open.length === 0 && done.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line px-4 py-10 text-center text-base text-ink-soft">
          {t("todo.empty")}
        </p>
      ) : (
        <>
          <TaskSection id="todo-open" title={t("todo.section.open")} tasks={open} emptyText={t("todo.openEmpty")} onToggle={toggle} />
          <TaskSection id="todo-done" title={t("todo.section.done")} tasks={done} emptyText={t("todo.doneEmpty")} onToggle={toggle} />
        </>
      )}

      <p role="status" aria-live="polite" className="sr-only">
        {status}
      </p>
    </main>
  )
}

function TaskSection({
  id,
  title,
  tasks,
  emptyText,
  onToggle,
}: {
  id: string
  title: string
  tasks: DailyTask[]
  emptyText: string
  onToggle: (task: DailyTask) => void
}) {
  const { t } = useLanguage()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="flex items-center gap-2 text-lg font-medium text-ink">
        {title}
        <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-sm font-medium tabular-nums text-accent">{tasks.length}</span>
      </h2>
      {tasks.length === 0 ? (
        <p className="text-sm text-ink-soft">{emptyText}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {tasks.map((task) => {
            const { done } = task
            const onWhiteboard = task.source === "note"
            return (
              <li key={task.id} className="flex items-start gap-3 rounded-xl border border-line bg-card px-4 py-3">
                {onWhiteboard ? (
                  <span aria-hidden="true" className="mt-0.5 size-6 shrink-0 rounded-full border border-dashed border-line" />
                ) : (
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={done}
                    aria-label={t(done ? "todo.untick" : "todo.tick", { title: task.title })}
                    onClick={() => onToggle(task)}
                    className={clsx(
                      "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent",
                      done ? "border-accent bg-accent text-board" : "border-line hover:border-accent",
                    )}
                  >
                    {done && <Check aria-hidden="true" className="size-4" />}
                  </button>
                )}
                <div className="min-w-0 flex-1">
                  <p className={clsx("text-pretty text-base font-medium leading-snug", done ? "text-ink-soft line-through" : "text-ink")}>
                    {task.title}
                  </p>
                  {onWhiteboard && <p className="mt-1 text-sm text-ink-soft">{t("todo.onWhiteboard")}</p>}
                  {task.startTime && (
                    <p className="mt-1 text-sm text-ink-soft">
                      <time>{task.endTime ? `${task.startTime}\u2013${task.endTime}` : task.startTime}</time>
                    </p>
                  )}
                  {task.hashtags.length > 0 && (
                    <ul className="mt-2 flex flex-wrap gap-1.5">
                      {task.hashtags.map((tag) => (
                        <li key={tag} className="rounded-full bg-accent-soft px-2.5 py-1 text-xs font-medium text-accent">
                          #{tag}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
