import { Bar, BarChart, CartesianGrid, LabelList, Line, LineChart, XAxis, YAxis } from "recharts"

import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart"
import { formatNumber } from "@/lib/format"

import { shortDay, type BreakdownRow, type ChartRow, type CountRow, type TrendRow } from "./analytics"

const labelOf = (rows: ChartRow[], date: unknown) => rows.find((r) => r.date === date)?.label ?? String(date)

function TooltipValue({ name, value }: { name: string; value: string }) {
  return (
    <div className="flex w-full justify-between gap-4">
      <span className="text-muted-foreground">{name}</span>
      <span className="font-medium text-foreground tabular-nums">{value}</span>
    </div>
  )
}

export function CountChart({ name, summary, rows, max }: { name: string; summary: string; rows: CountRow[]; max: number }) {
  const config = {
    full: { label: name, color: "var(--chart-1)" },
    running: { label: `${name} so far`, color: "var(--chart-1)" },
  } satisfies ChartConfig
  return (
    <ChartContainer config={config} role="group" aria-label={summary} className="aspect-auto h-48 w-full">
      <BarChart accessibilityLayer data={rows}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="date" tickFormatter={shortDay} tickLine={false} axisLine={false} tickMargin={8} minTickGap={32} />
        <YAxis domain={[0, max]} tickCount={5} allowDecimals={false} tickLine={false} axisLine={false} width={36} />
        <ChartTooltip
          content={
            <ChartTooltipContent
              labelFormatter={(date) => labelOf(rows, date)}
              formatter={(value) => <TooltipValue name={name} value={formatNumber(Number(value))} />}
            />
          }
        />
        <Bar dataKey="full" stackId="count" fill="var(--color-full)" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
        <Bar dataKey="running" stackId="count" fill="var(--color-running)" fillOpacity={0.4} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
      </BarChart>
    </ChartContainer>
  )
}

interface TrendChartProps {
  name: string
  summary: string
  rows: TrendRow[]
  domain?: [number, number]
  formatTick: (value: number) => string
  formatValue: (value: number) => string
}

// A line with gaps. Every value has a dot, because a value between two gaps has no line at all.
export function TrendChart({ name, summary, rows, domain, formatTick, formatValue }: TrendChartProps) {
  const config = { value: { label: name, color: "var(--chart-1)" } } satisfies ChartConfig
  return (
    <ChartContainer config={config} role="group" aria-label={summary} className="aspect-auto h-56 w-full">
      <LineChart accessibilityLayer data={rows} margin={{ top: 8, right: 12 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="date" tickFormatter={shortDay} tickLine={false} axisLine={false} tickMargin={8} minTickGap={32} />
        <YAxis domain={domain ?? [0, "auto"]} tickFormatter={(value: number) => formatTick(value)} tickLine={false} axisLine={false} width={52} />
        <ChartTooltip
          filterNull={false}
          content={
            <ChartTooltipContent
              labelFormatter={(date) => labelOf(rows, date)}
              formatter={(value) => <TooltipValue name={name} value={typeof value === "number" ? formatValue(value) : "No data"} />}
            />
          }
        />
        <Line
          dataKey="value"
          type="linear"
          stroke="var(--color-value)"
          strokeWidth={2}
          connectNulls={false}
          isAnimationActive={false}
          activeDot={{ r: 5 }}
          dot={({ cx, cy, index, payload }) =>
            payload?.value == null ? (
              <g key={index} />
            ) : (
              <circle key={index} cx={cx} cy={cy} r={payload.partial ? 4 : 3} strokeWidth={2} stroke="var(--color-value)" fill={payload.partial ? "var(--card)" : "var(--color-value)"} />
            )
          }
        />
      </LineChart>
    </ChartContainer>
  )
}

const breakdownConfig = { count: { label: "Tasks", color: "var(--chart-1)" } } satisfies ChartConfig

// Every bar carries its name and number, so one colour is enough.
export function BreakdownChart({ summary, rows }: { summary: string; rows: BreakdownRow[] }) {
  return (
    <ChartContainer config={breakdownConfig} role="group" aria-label={summary} className="aspect-auto w-full" style={{ height: rows.length * 32 }}>
      <BarChart accessibilityLayer data={rows} layout="vertical" margin={{ right: 48 }}>
        <XAxis type="number" dataKey="count" allowDecimals={false} hide />
        <YAxis type="category" dataKey="label" interval={0} tickLine={false} axisLine={false} width={104} />
        <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
        <Bar dataKey="count" fill="var(--color-count)" radius={[0, 4, 4, 0]} maxBarSize={20} isAnimationActive={false}>
          <LabelList dataKey="count" position="right" className="fill-foreground" />
        </Bar>
      </BarChart>
    </ChartContainer>
  )
}
