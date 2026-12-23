// Shapes that every list endpoint shares.
export type Page<T> = {
  items: T[]
  total: number
  page: number
  pageSize: number
  truncated?: boolean
}
