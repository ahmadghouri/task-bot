import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxValue,
  useComboboxAnchor,
} from "@/components/ui/combobox"

type ProjectPickerProps = {
  id: string
  names: Map<string, string>
  value: string[]
  onChange: (ids: string[]) => void
  invalid?: boolean
}

export function ProjectPicker({
  id,
  names,
  value,
  onChange,
  invalid,
}: ProjectPickerProps) {
  const anchor = useComboboxAnchor()
  const nameOf = (projectId: string) => names.get(projectId) ?? projectId

  return (
    <Combobox
      multiple
      items={[...names.keys()]}
      itemToStringLabel={nameOf}
      value={value}
      onValueChange={(ids: string[]) => onChange(ids)}
    >
      <ComboboxChips ref={anchor}>
        <ComboboxValue>
          {(ids: string[]) => (
            <>
              {ids.map((projectId) => (
                <ComboboxChip key={projectId}>{nameOf(projectId)}</ComboboxChip>
              ))}
              <ComboboxChipsInput
                id={id}
                placeholder={ids.length ? undefined : "Search projects"}
                aria-invalid={invalid}
              />
            </>
          )}
        </ComboboxValue>
      </ComboboxChips>
      {/* The list opens outside the dialog, which blocks clicks and scrolling there. */}
      <ComboboxContent
        anchor={anchor}
        className="pointer-events-auto"
        onWheel={(event) => event.stopPropagation()}
        onTouchMove={(event) => event.stopPropagation()}
      >
        <ComboboxEmpty>No projects found.</ComboboxEmpty>
        <ComboboxList>
          {(projectId: string) => (
            <ComboboxItem key={projectId} value={projectId}>
              {nameOf(projectId)}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}
