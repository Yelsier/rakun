'use client'

import { forwardRef, useImperativeHandle, useState } from 'react'

import { useTranslations } from '@/i18n'
import { cn } from '@/lib/utils'

export type EditableCodeBlockRef = {
  getValue: () => string
}

export const EditableCodeBlock = forwardRef<
  EditableCodeBlockRef,
  {
    children?: string
    className?: string
  }
>(function EditableCodeBlock({ children = '', className }, ref) {
  const t = useTranslations()
  const [value, setValue] = useState(children)

  useImperativeHandle(
    ref,
    () => ({
      getValue: () => value,
    }),
    [value]
  )

  return (
    <textarea
      aria-label={t('apiRoutes.inputSchema')}
      className={cn(
        'bg-muted/40 min-h-64 w-full resize-y rounded-xl border p-4 font-mono text-xs leading-6 outline-none focus-visible:ring-2 focus-visible:ring-ring',
        className
      )}
      spellCheck={false}
      value={value}
      onChange={(event) => setValue(event.target.value)}
    />
  )
})
