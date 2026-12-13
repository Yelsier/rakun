import { createContext, useContext, useId, type AriaAttributes } from 'react'

type FieldAccessibility = {
  labelId?: string
  descriptionId?: string
  errorId?: string
}

export const FieldAccessibilityContext = createContext<FieldAccessibility>({})

// Explicit names/IDs supplied by compound controls and FormControl take precedence.
export function useFieldAccessibility(
  props: AriaAttributes & { id?: string } = {}
): AriaAttributes & { id?: string } {
  const field = useContext(FieldAccessibilityContext)
  const id = useId()
  return field.labelId
    ? {
        ...(props.id || props['aria-label'] || props['aria-labelledby']
          ? {}
          : { id, 'aria-labelledby': field.labelId }),
        'aria-describedby':
          [field.descriptionId, field.errorId].filter(Boolean).join(' ') || undefined,
        'aria-invalid': Boolean(field.errorId),
      }
    : {}
}
