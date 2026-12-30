import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from '@/components/ui/shadcn-io/combobox'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'

export function RecordPicker({
  id,
  label,
  options,
  value,
  onChange,
  loading = false,
  error = false,
  onRetry,
}: {
  id: string
  label: string
  options: { value: string; label: string }[]
  value: string
  onChange: (value: string) => void
  loading?: boolean
  error?: boolean
  onRetry?: () => void
}) {
  const t = useTranslations()
  return (
    <div className="min-w-0 space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Combobox data={options} type={label} value={value} onValueChange={onChange}>
        <ComboboxTrigger
          id={id}
          type="button"
          className="w-full text-start"
          placeholder={t('transfers.chooseRecord')}
        />
        <ComboboxContent>
          <ComboboxInput placeholder={t('transfers.search')} aria-label={t('transfers.search')} />
          <ComboboxList>
            <ComboboxEmpty>{t(loading ? 'common.loading' : 'transfers.noResults')}</ComboboxEmpty>
            {options.map((option) => (
              <ComboboxItem key={option.value} value={option.value} keywords={[option.label]}>
                <span className="min-w-0 break-words">{option.label}</span>
              </ComboboxItem>
            ))}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {t('transfers.pickerError')}{' '}
          <Button type="button" variant="link" size="sm" onClick={onRetry}>
            {t('common.retry')}
          </Button>
        </p>
      )}
      <details className="text-xs text-muted-foreground">
        <summary className="w-fit cursor-pointer rounded-sm focus-visible:outline-ring">
          {t('transfers.useId')}
        </summary>
        <div className="mt-2 space-y-2">
          <Label htmlFor={`${id}-manual`}>{t('transfers.recordId')}</Label>
          <Input
            id={`${id}-manual`}
            value={value}
            pattern="[a-fA-F0-9]{24}"
            className="font-mono"
            onChange={(event) => onChange(event.target.value.trim())}
          />
        </div>
      </details>
    </div>
  )
}
