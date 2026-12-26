import { Badge } from "@/components/ui/badge"

import { lookOfPreview } from "./model"
import type { Preview } from "./types"

export function PreviewBadge({ preview }: { preview: Preview }) {
  const { label, variant, icon: Icon } = lookOfPreview(preview)
  return (
    <Badge variant={variant}>
      {Icon && <Icon data-icon="inline-start" />}
      {label}
    </Badge>
  )
}
