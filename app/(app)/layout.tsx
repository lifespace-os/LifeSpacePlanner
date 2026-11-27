import { ResponsiveShell } from "@/components/mobile/responsive-shell"
import { GoalsProvider } from "@/components/goals-provider"
import { KanbanProvider } from "@/components/kanban/kanban-provider"
import { LanguageProvider } from "@/components/language-provider"
import { MissionProvider } from "@/components/mission-provider"
import { NudgeRunner } from "@/components/nudge-runner"
import { ThemeApplier } from "@/components/theme-applier"
import { TrashProvider } from "@/components/trash-provider"
import { VisionProvider } from "@/components/vision/vision-provider"
import { WorkspaceProvider } from "@/components/workspace-provider"

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <WorkspaceProvider>
      <LanguageProvider>
        <ThemeApplier />
        <MissionProvider>
          <GoalsProvider>
            <KanbanProvider>
              <VisionProvider>
                <TrashProvider>
                  <NudgeRunner />
                  <ResponsiveShell>{children}</ResponsiveShell>
                </TrashProvider>
              </VisionProvider>
            </KanbanProvider>
          </GoalsProvider>
        </MissionProvider>
      </LanguageProvider>
    </WorkspaceProvider>
  )
}
