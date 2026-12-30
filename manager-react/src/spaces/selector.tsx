import { useId } from 'react'
import { confirm } from '@/components/confirm'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useTranslations } from '@/i18n'
import { useManagerSpace } from './context'

export const SpaceSelector = () => {
  const space = useManagerSpace()
  const t = useTranslations()
  const id = useId()
  if (!space?.data.enabled) return null
  return (
    <div className="min-w-0 space-y-1 px-2 pb-2">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {t('spaces.active')}
      </Label>
      <Select
        value={space.tenantId ?? 'personal'}
        onValueChange={(value) => {
          void confirm({
            title: t('spaces.switchTitle'),
            description: t('spaces.switchDescription'),
            confirmLabel: t('spaces.switch'),
            onConfirm: () => space.switchSpace(value === 'personal' ? undefined : value),
          })
        }}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="personal">{t('spaces.personal')}</SelectItem>
          {space.data.spaces.map((item) => (
            <SelectItem key={item.id} value={item.id}>
              {item.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
