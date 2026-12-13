import { useFieldAccessibility } from '@/components/field-accessibility'
import type { JSX } from 'react'
import { ContentEditable as LexicalContentEditable } from '@lexical/react/LexicalContentEditable'

type Props = {
  placeholder: string
}

export function ContentEditable({ placeholder }: Props): JSX.Element {
  const accessibility = useFieldAccessibility()
  return (
    <LexicalContentEditable
      {...accessibility}
      className="ContentEditable__root relative block min-h-[min(18rem,40dvh)] max-h-[min(30rem,55dvh)] overflow-auto px-4 py-4 focus:outline-none sm:px-8"
      aria-placeholder={placeholder}
      placeholder={
        <div className="pointer-events-none absolute inset-x-0 top-0 px-4 py-[18px] text-muted-foreground select-none sm:px-8">
          {placeholder}
        </div>
      }
    />
  )
}
