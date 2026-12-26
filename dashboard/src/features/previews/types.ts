// Responses of /api/tasks/:id/preview and /api/previews (src/dashboard/data/preview.js).

export interface PreviewSettings {
  hash: string // sent back at the start: only what was shown is started
  commit: string
  folder: string
  setup: string | null
  services: {
    name: string
    command: string | null
    folder: string | null
    path: string
  }[]
  env_file: string | null
  idle_minutes: number
  max_minutes: number
  allow_public: boolean
  changed: boolean
}

export interface Preview {
  state: "requested" | "starting" | "running" | "stopped" | "failed"
  live: boolean
  stopping: boolean
  phase: string | null
  commit: string | null
  changed_since: boolean
  urls: { local: string | null; phone: string | null; public: string | null }
  started_at: string | null
  last_used_at: string | null
  ends_at: string | null
  finished_at: string | null
  code: string | null
  message: string | null
  note: string | null
  attention: string | null
  services: {
    name: string | null
    port: number | null
    output: string | null
  }[]
}

export interface PreviewDetail {
  settings: PreviewSettings | null
  problem: { code: string; message: string | null } | null
  preview: Preview | null
}

export type LivePreview = Preview & { task: string }
