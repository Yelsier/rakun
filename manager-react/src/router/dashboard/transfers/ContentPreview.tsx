import type { ReactNode } from 'react'
import { ExternalLink } from 'lucide-react'
import { useTranslations, translateFieldLabel } from '@/i18n'
import { useLanguage } from '@/state/language'
import { Button } from '@/components/ui/button'

function PreviewValue({ value, depth = 0 }: { value: unknown; depth?: number }): ReactNode {
  const t = useTranslations()
  if (value === null || value === undefined || value === '')
    return <span className="text-muted-foreground">—</span>
  if (typeof value === 'boolean') return t(value ? 'common.yes' : 'common.no')
  if (typeof value !== 'object')
    return (
      <span className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
        {String(value)}
      </span>
    )
  if (depth >= 2)
    return (
      <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-all text-xs">
        {JSON.stringify(value, null, 2)}
      </pre>
    )
  if (Array.isArray(value))
    return (
      <ol className="list-inside list-decimal space-y-2">
        {value.map((item, index) => (
          <li key={index}>
            <PreviewValue value={item} depth={depth + 1} />
          </li>
        ))}
      </ol>
    )
  return (
    <dl className="space-y-2">
      {Object.entries(value).map(([key, item]) => (
        <div key={key}>
          <dt className="text-xs text-muted-foreground">{translateFieldLabel(t, key)}</dt>
          <dd>
            <PreviewValue value={item} depth={depth + 1} />
          </dd>
        </div>
      ))}
    </dl>
  )
}

export function ContentPreview({
  document,
  typeLabel,
}: {
  document: Record<string, unknown>
  typeLabel: string
}) {
  const t = useTranslations()
  const { getTranslation } = useLanguage()
  const candidate = getTranslation(document.title ?? document.name ?? document.originalName)
  const title = typeof candidate === 'string' && candidate.trim() ? candidate : typeLabel
  const fields = Object.entries(document).filter(
    ([key]) =>
      !key.startsWith('_') && !['owner', 'createdBy', 'createdAt', 'updatedAt'].includes(key)
  )
  return (
    <details className="min-w-0 border-t py-3" open>
      <summary className="cursor-pointer rounded-sm text-sm font-medium focus-visible:outline-ring">
        {title}
      </summary>
      <div className="mt-4 space-y-4">
        {document._type === 'Media' && typeof document.url === 'string' && (
          <Button variant="outline" size="sm" asChild>
            <a href={document.url} target="_blank" rel="noreferrer">
              <ExternalLink />
              {t('transfers.openFile')}
            </a>
          </Button>
        )}
        <dl className="space-y-3 text-sm">
          {fields.map(([key, value]) => (
            <div
              key={key}
              className="grid min-w-0 gap-1 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-4"
            >
              <dt className="break-words text-muted-foreground">{translateFieldLabel(t, key)}</dt>
              <dd className="min-w-0">
                <PreviewValue value={value} />
              </dd>
            </div>
          ))}
        </dl>
        <details className="text-xs text-muted-foreground">
          <summary className="w-fit cursor-pointer rounded-sm focus-visible:outline-ring">
            {t('transfers.savedData')}
          </summary>
          <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap break-all rounded-md bg-muted p-3">
            {JSON.stringify(document, null, 2)}
          </pre>
        </details>
      </div>
    </details>
  )
}
