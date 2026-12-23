import { Page } from "@/components/page"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useSession } from "@/hooks/use-session"
import { useUrlState } from "@/hooks/use-url-state"
import { CallsPanel } from "./calls-panel"
import { DiscordPanel } from "./discord-panel"
import { DEFAULT_FILTERS, tabsFor } from "./filters"
import { OperationsPanel } from "./operations-panel"
import { WebhooksPanel } from "./webhooks-panel"

export function ErrorsPage() {
  const { user } = useSession()
  const [filters, setFilters] = useUrlState(DEFAULT_FILTERS)
  const tabs = tabsFor(user.role)
  // A link to a tab this user may not open shows the first one, and requests nothing else.
  const tab = tabs.some(({ value }) => value === filters.tab) ? filters.tab : DEFAULT_FILTERS.tab
  const panel = { filters, setFilters }

  return (
    <Page title="Errors" description="What did not go through, what it means and what happens next.">
      <Tabs value={tab} onValueChange={(value) => setFilters({ ...DEFAULT_FILTERS, tab: value, pageSize: filters.pageSize })} className="gap-4">
        <div className="overflow-x-auto overflow-y-hidden">
          <TabsList>
            {tabs.map(({ value, label }) => (
              <TabsTrigger key={value} value={value}>
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        <TabsContent value="operations">
          <OperationsPanel {...panel} />
        </TabsContent>
        <TabsContent value="discord">
          <DiscordPanel {...panel} />
        </TabsContent>
        <TabsContent value="calls">
          <CallsPanel {...panel} />
        </TabsContent>
        {user.role === "owner" && (
          <TabsContent value="webhooks">
            <WebhooksPanel {...panel} />
          </TabsContent>
        )}
      </Tabs>
    </Page>
  )
}
