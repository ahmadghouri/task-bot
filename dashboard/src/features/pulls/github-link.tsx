import { ExternalLink } from "@/components/links"

type Props = { kind: "Pull request" | "Issue"; item: { number: number | null; url: string | null } | null }

export function GithubLink({ kind, item }: Props) {
  if (!item) return <span className="text-muted-foreground">—</span>
  const label = item.number ? `#${item.number}` : "No number"
  if (!item.url) return <span>{label}</span>
  return (
    <ExternalLink href={item.url}>
      <span className="sr-only">{kind} </span>
      {label}
    </ExternalLink>
  )
}
