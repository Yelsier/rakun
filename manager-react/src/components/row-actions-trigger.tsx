import { MoreHorizontal } from 'lucide-react'

import { useTranslations } from '@/i18n'
import { Button } from './ui/button'
import { DropdownMenuTrigger } from './ui/dropdown-menu'

export function RowActionsTrigger() {
  const t = useTranslations()
  return (
    <DropdownMenuTrigger asChild>
      <Button
        variant="ghost"
        size="icon"
        className="manager-row-actions mx-auto size-[var(--manager-control-height-compact)]"
        aria-label={t('common.openMenu')}
      >
        <MoreHorizontal aria-hidden="true" />
      </Button>
    </DropdownMenuTrigger>
  )
}
