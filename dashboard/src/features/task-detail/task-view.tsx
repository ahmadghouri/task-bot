import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"

import { ChecklistCard, DescriptionCard } from "./content-cards"
import { FactsCard } from "./facts-card"
import { HistoryTab } from "./history-tab"
import { MemoryTab } from "./memory-tab"
import { NotificationsCard } from "./notifications-card"
import { Problems } from "./problems"
import { RelatedCard } from "./related-card"
import { TestRunsTab } from "./test-runs-tab"
import type { TaskDetail } from "./types"
import { useTaskTabs } from "./use-task-tabs"

export function TaskView({ task }: { task: TaskDetail }) {
  const tabs = useTaskTabs()

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <Problems task={task} />
      <FactsCard task={task} />
      <div className="grid gap-6 lg:grid-cols-2">
        <DescriptionCard task={task} />
        <ChecklistCard task={task} />
        <RelatedCard task={task} />
        <NotificationsCard notifications={task.notifications} />
      </div>
      <Tabs value={tabs.tab} onValueChange={tabs.openTab}>
        <TabsList>
          <TabsTrigger value="history">History</TabsTrigger>
          <TabsTrigger value="test-runs">Test runs</TabsTrigger>
          <TabsTrigger value="memory">Memory</TabsTrigger>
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
