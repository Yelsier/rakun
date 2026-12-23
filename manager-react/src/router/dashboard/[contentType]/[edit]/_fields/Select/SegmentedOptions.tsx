'use client'

import { useFieldAccessibility } from '@/components/field-accessibility'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'

type SegmentedOptionsProps = {
  options: string[]
  maxItems?: number
} & (
  | { type: 'single'; value: string; onValueChange: (value: string) => void }
  | { type: 'multiple'; value: string[]; onValueChange: (value: string[]) => void }
)

export default function SegmentedOptions({ options, maxItems, ...props }: SegmentedOptionsProps) {
  const accessibility = useFieldAccessibility()
  const selected = typeof props.value === 'string' ? [props.value] : props.value

  return (
    <div className="min-w-0 overflow-x-auto p-1 -m-1">
      <ToggleGroup
        {...props}
        {...accessibility}
        className="w-full min-w-max gap-1 rounded-lg bg-muted p-1"
      >
        {options.map((option) => (
          <ToggleGroupItem
            key={option}
            value={option}
            disabled={
              props.type === 'multiple' &&
              !selected.includes(option) &&
              maxItems !== undefined &&
              selected.length >= maxItems
            }
            className="h-8 min-w-max flex-1 rounded-md px-3 first:rounded-s-md last:rounded-e-md data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-sm"
          >
            {option}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  )
}
