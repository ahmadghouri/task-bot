import { statusLabel } from "@/components/status"
import { Field, FieldLabel } from "@/components/ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { totalLabel } from "./board"
import type { Board } from "./types"

type Props = { board: Board; value: string; onChange: (status: string) => void }

// Phones show one column at a time.
export function ColumnPicker({ board, value, onChange }: Props) {
  return (
    <Field className="md:hidden">
      <FieldLabel htmlFor="board-column">Column</FieldLabel>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id="board-column" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {board.columns.map((c) => (
            <SelectItem key={c.status} value={c.status}>
              {statusLabel(c.status)} ({totalLabel(c.total, board.truncated)})
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  )
}
