import { Skeleton } from '@/components/ui/skeleton'
import { ManagerPage } from '@/components/manager-page'
import { PageState } from '@/components/page-state'
import { useTranslations } from '@/i18n'

export default function Loading({
  compact = false,
  variant = 'list',
}: {
  compact?: boolean
  variant?: 'list' | 'form' | 'workspace'
}) {
  const t = useTranslations()
  if (compact)
    return (
      <PageState variant="loading" className="border-0 p-0">
        <span className="sr-only">{t('common.loading')}</span>
        <Skeleton aria-hidden="true" className="h-9 w-full" />
      </PageState>
    )
  return (
    <ManagerPage variant={variant}>
      <PageState variant="loading" className="border-0 p-0">
        <span className="sr-only">{t('common.loading')}</span>
        <div aria-hidden="true" className="grid gap-6">
          <div className="flex items-center justify-between gap-4">
            <Skeleton className="h-8 w-40" />
            <Skeleton className="h-9 w-24" />
          </div>
          <Skeleton className="h-9 w-full max-w-sm" />
          <Skeleton className="h-80 w-full rounded-lg" />
        </div>
      </PageState>
    </ManagerPage>
  )
}
