import { FilterBar, SelectFilter } from "@/components/filters"
import { CodeCalls } from "./code-calls"
import { CodeList } from "./code-list"
import { DAY_OPTIONS, DEFAULT_FILTERS, type PanelProps } from "./filters"

// All error codes, or the single calls behind the chosen one.
export function CallsPanel({ filters, setFilters }: PanelProps) {
  return (
    <div className="flex flex-col gap-4">
      <FilterBar active={filters.days !== DEFAULT_FILTERS.days} onReset={() => setFilters({ days: DEFAULT_FILTERS.days })}>
        <SelectFilter label="Period" allLabel={null} value={filters.days} options={DAY_OPTIONS} onChange={(value) => setFilters({ days: value })} />
      </FilterBar>
      {filters.code ? <CodeCalls filters={filters} setFilters={setFilters} /> : <CodeList filters={filters} setFilters={setFilters} />}
    </div>
  )
}
