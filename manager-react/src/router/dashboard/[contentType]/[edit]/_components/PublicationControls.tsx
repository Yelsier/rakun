import { ChevronDown, Eye, EyeOff } from 'lucide-react'

import { useEditPageContext } from '../_context/EditPageContext'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { confirm } from '@/components/confirm'
import { useTranslations } from '@/i18n'
import { cn } from '@/lib/utils'

export function PublicationControls({ disabled }: { disabled: boolean }) {
  const t = useTranslations()
  const {
    contentTypeId,
    documentActions,
    editableVisibility,
    handleVisibilityChange,
    hasVisibility,
    isTrashed,
  } = useEditPageContext()
  if (!hasVisibility || isTrashed) return null

  const unavailable = disabled || documentActions.publicationLoading
  const Icon = editableVisibility === 'draft' ? EyeOff : Eye
  const visibilityLabel = {
    draft: t('visibility.draft'),
    hidden: t('visibility.hidden'),
    published: t('visibility.published'),
  }[editableVisibility]
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          disabled={unavailable || !contentTypeId}
          className={cn('manager-status max-lg:w-9 max-lg:px-0! max-[360px]:w-7', {
            'manager-status-draft': editableVisibility === 'draft',
            'manager-status-hidden': editableVisibility === 'hidden',
            'manager-status-published': editableVisibility === 'published',
          })}
          aria-label={`${t('contentEdit.publication')}: ${visibilityLabel}`}
          title={visibilityLabel}
          data-tour="content-edit-visibility"
        >
          <Icon />
          <span aria-live="polite" className="max-lg:sr-only">
            {visibilityLabel}
          </span>
          <ChevronDown className="max-lg:hidden" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 max-w-[calc(100vw-2rem)] space-y-4">
        <div className="space-y-1">
          <p className="text-sm font-medium">{t('contentEdit.publication')}</p>
          <p className="text-sm text-muted-foreground">{t('contentEdit.publicationHint')}</p>
        </div>
        <div className="flex flex-col gap-2">
          {editableVisibility !== 'published' ? (
            <Button disabled={unavailable} onClick={() => handleVisibilityChange('published')}>
              <Eye />
              {t('contentEdit.publishSaved')}
            </Button>
          ) : null}
          {editableVisibility !== 'draft' ? (
            <Button
              variant="outline"
              disabled={unavailable}
              onClick={() =>
                void confirm({
                  title: t('contentEdit.unpublish'),
                  description: t('contentEdit.unpublishHint'),
                  confirmLabel: t('contentEdit.unpublish'),
                  variant: 'destructive',
                  onConfirm: async () => {
                    await documentActions.handleVisibilityChange('draft')
                  },
                })
              }
            >
              <EyeOff />
              {t('contentEdit.unpublish')}
            </Button>
          ) : null}
          {editableVisibility === 'published' ? (
            <Button
              variant="outline"
              disabled={unavailable}
              onClick={() => handleVisibilityChange('hidden')}
            >
              <Eye />
              {t('contentEdit.hideContent')}
            </Button>
          ) : null}
          <p className="text-xs text-muted-foreground">{t('contentEdit.hiddenHint')}</p>
        </div>
      </PopoverContent>
    </Popover>
  )
}
