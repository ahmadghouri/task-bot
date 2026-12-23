import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"

import type { KeyCount } from "./overview-data"

export function KeyCounts({ counts }: { counts: KeyCount[] }) {
  return (
    <section aria-label="Key counts" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {counts.map(({ label, value, hint }) => (
        <Card key={label}>
          <CardHeader>
            <CardDescription>{label}</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{value}</CardTitle>
          </CardHeader>
          <CardFooter className="text-sm text-muted-foreground">{hint}</CardFooter>
        </Card>
      ))}
    </section>
  )
}
