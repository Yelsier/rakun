import { useTranslations } from '@/i18n'
import { Check, X } from 'lucide-react'

import { cn } from '@/lib/utils'

type BooleanIndicatorProps = {
  value: boolean
  className?: string
}

export function BooleanIndicator({ value, className }: BooleanIndicatorProps) {
  const t = useTranslations()
  const Icon = value ? Check : X
  const label = value ? t('common.yes') : t('common.no')

  return (
    <span className={cn('ml-2 flex items-center', className)} title={label}>
      <span className="sr-only">{label}</span>
      <span
        className={cn(
          'rounded-full border p-1',
          value ? 'border-primary text-primary' : 'border-destructive text-destructive'
        )}
      >
        <Icon aria-hidden="true" size={12} />
      </span>
    </span>
  )
}
