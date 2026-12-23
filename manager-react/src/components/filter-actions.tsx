import { Filter, RotateCcw } from 'lucide-react'
import { useTranslations } from '@/i18n'
import { Button } from '@/components/ui/button'

/** Shared action row for filter forms. The form owns onSubmit and onReset. */
export function FilterActions({ error }: { error?: string }) {
  const t = useTranslations()
  return (
    <div className="space-y-3">
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div data-slot="filter-actions" className="flex flex-wrap items-center justify-end gap-2">
        <Button type="submit">
          <Filter aria-hidden="true" />
          {t('filters.apply')}
        </Button>
        <Button type="reset" variant="outline">
          <RotateCcw aria-hidden="true" />
          {t('common.reset')}
        </Button>
      </div>
    </div>
  )
}
