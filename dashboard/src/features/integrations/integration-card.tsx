import { TriangleAlert } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"

import { describeIntegration } from "./describe"
import type { Integration } from "./types"

export function IntegrationCard({ integration }: { integration: Integration }) {
  const view = describeIntegration(integration)

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{view.title}</h2>
        </CardTitle>
        <CardDescription>{view.description}</CardDescription>
        <CardAction>
          <Badge variant={integration.configured ? "secondary" : "outline"}>
            {integration.configured ? "Configured" : "Not configured"}
          </Badge>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-4">
        {view.problem && (
          <Alert variant="destructive">
            <TriangleAlert aria-hidden="true" />
            <AlertTitle>Needs attention</AlertTitle>
            <AlertDescription>{view.problem}</AlertDescription>
          </Alert>
        )}
        <dl className="grid gap-2 text-sm">
          {view.facts.map((fact) => (
            <div
              key={fact.label}
              className="flex flex-wrap justify-between gap-x-4"
            >
              <dt className="text-muted-foreground">{fact.label}</dt>
              <dd className="break-words">{fact.value}</dd>
            </div>
          ))}
        </dl>
        {view.note && (
          <p className="text-sm text-muted-foreground">{view.note}</p>
        )}
      </CardContent>
      <CardFooter className="flex-col items-start gap-2 text-sm">
        <h3 className="font-medium">Set in the local .env file</h3>
        <ul className="grid gap-1">
          {view.settings.map((name) => (
            <li key={name}>
              <code className="break-all">{name}</code>
            </li>
          ))}
        </ul>
        <p className="text-muted-foreground">{view.setup}</p>
        <p className="text-muted-foreground">
          Guide: <code className="break-all">{view.guide}</code>
        </p>
      </CardFooter>
    </Card>
  )
}
