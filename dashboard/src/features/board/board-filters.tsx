import { FilterBar, SearchFilter, SelectFilter } from "@/components/filters"
import { type BoardFilters, CLOSED_PERIODS, closedPeriod, FILTER_DEFAULTS, isFiltered, kindLabel, toOptions } from "./board"
import type { BoardOptions } from "./types"

type Props = {
  filters: BoardFilters
  options?: BoardOptions
  onChange: (patch: Partial<BoardFilters>) => void
}

export function BoardFilterBar({ filters, options, onChange }: Props) {
  const closed = closedPeriod(filters.closed)
  return (
    <FilterBar
      active={isFiltered(filters) || closed !== FILTER_DEFAULTS.closed}
      onReset={() => onChange(FILTER_DEFAULTS)}
    >
      <SearchFilter label="Search title or number" value={filters.q} onChange={(q) => onChange({ q })} />
      <SelectFilter label="Type" value={filters.kind} options={toOptions(options?.kinds, kindLabel)} onChange={(kind) => onChange({ kind })} />
      <SelectFilter label="Priority" value={filters.priority} options={toOptions(options?.priorities)} onChange={(priority) => onChange({ priority })} />
      <SelectFilter label="Agent" value={filters.agent} options={toOptions(options?.agents, (name) => name)} onChange={(agent) => onChange({ agent })} />
      <SelectFilter label="Closed tasks" allLabel={null} value={closed} options={CLOSED_PERIODS} onChange={(value) => onChange({ closed: value })} />
    </FilterBar>
  )
}
