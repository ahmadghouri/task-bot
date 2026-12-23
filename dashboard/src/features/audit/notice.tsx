import type { ReactNode } from "react"
import { CircleAlert, Info } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"

export function Notice({ title, problem = false, children }: { title: string; problem?: boolean; children: ReactNode }) {
  return (
    <Alert variant={problem ? "destructive" : "default"}>
      {problem ? <CircleAlert aria-hidden /> : <Info aria-hidden />}
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  )
}
