"use client"

import { useMemo } from "react"
import clsx from "clsx"
import { Check } from "lucide-react"
import { useGoals } from "@/components/goals-provider"
import { useLanguage } from "@/components/language-provider"
import { useKanban } from "@/components/kanban/kanban-provider"
import { todayTasks } from "@/lib/today"
import { todayIso } from "@/lib/repeat"

/** A read-only list of what is planned for today: the same tasks the desktop Todo list shows. Nothing here can be edited. */
export function MobileToday() {
  const { t, tn, locale } = useLanguage()
  const { cards, columnsByBoard } = useKanban()
  const { notes } = useGoals()
  const today = todayIso()
  const tasks = useMemo(() => todayTasks(cards, columnsByBoard, notes, today), [cards, columnsByBoard, notes, today])
  const heading = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" }).format(
    new Date(`${today}T12:00:00`),
  )

  return (
    <div className="h-full overflow-y-auto overscroll-contain px-4 py-5">
      <header className="mb-4">
        <h1 className="font-serif text-3xl font-medium capitalize leading-tight text-ink">
          <time dateTime={today}>{heading}</time>
        </h1>
        <p className="mt-1 text-sm text-ink-soft">
          {tn("mobile.today.tasks", tasks.length)}. {t("mobile.today.readOnly")}
        </p>
      </header>

      {tasks.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line px-4 py-10 text-center text-base text-ink-soft">
          {t("mobile.today.empty")}
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {tasks.map((task) => (
            <li key={task.id} className="flex min-h-16 items-start gap-3 rounded-xl border border-line bg-card px-4 py-4">
              <span
                aria-hidden="true"
                className={clsx(
                  "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border",
                  task.done ? "border-accent bg-accent text-board" : "border-line",
                )}
              >
                {task.done && <Check className="size-4" />}
              </span>
              <div className="min-w-0 flex-1">
                <p className={clsx("text-pretty text-base font-medium leading-snug", task.done ? "text-ink-soft line-through" : "text-ink")}>
                  {task.title}
                </p>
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
          ))}
        </ul>
      )}
    </div>
  )
}
