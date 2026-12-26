import { ChevronDownIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { PreviewCard } from "@/features/previews/preview-card"

import { CiCard } from "./ci-card"
import { ChecklistCard, DescriptionCard } from "./content-cards"
import { MainFacts, MoreFacts } from "./facts-card"
import { HistoryTab } from "./history-tab"
import { MemoryTab } from "./memory-tab"
import { NextStepCard } from "./next-step-card"
import { NotificationsCard } from "./notifications-card"
import { Problems } from "./problems"
import { RelatedCard } from "./related-card"
import { TeamCard } from "./team-card"
import { TestRunsTab } from "./test-runs-tab"
import type { TaskDetail } from "./types"
import { useTaskTabs } from "./use-task-tabs"

export function TaskView({ task }: { task: TaskDetail }) {
  const tabs = useTaskTabs()

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <NextStepCard task={task} />
      <Problems task={task} />
      <MainFacts task={task} />
      <CiCard task={task} />
      <PreviewCard taskId={task.id} />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <DescriptionCard task={task} />
        <ChecklistCard task={task} />
      </div>
      {task.team && <TeamCard team={task.team} />}
      <RelatedCard task={task} />
      <Collapsible className="group/details flex flex-col gap-4">
        <CollapsibleTrigger asChild>
          <Button variant="outline" className="self-start">
            Technical details
            <ChevronDownIcon
              data-icon="inline-end"
              className="transition-transform group-data-[state=open]/details:rotate-180"
            />
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="flex flex-col gap-6">
          <MoreFacts task={task} />
          <NotificationsCard notifications={task.notifications} />
        </CollapsibleContent>
      </Collapsible>
      <Tabs value={tabs.tab} onValueChange={tabs.openTab}>
        <TabsList>
          <TabsTrigger value="history">History</TabsTrigger>
          <TabsTrigger value="test-runs">Test runs</TabsTrigger>
          <TabsTrigger value="memory">Agent notes</TabsTrigger>
        </TabsList>
        <TabsContent value="history">
          <HistoryTab taskId={task.id} tabs={tabs} />
        </TabsContent>
        <TabsContent value="test-runs">
          <TestRunsTab taskId={task.id} tabs={tabs} />
        </TabsContent>
        <TabsContent value="memory">
          <MemoryTab taskId={task.id} tabs={tabs} />
        </TabsContent>
      </Tabs>
    </div>
  )
}
