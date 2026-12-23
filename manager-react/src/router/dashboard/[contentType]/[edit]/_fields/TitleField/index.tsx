'use client'

import type { EncodedTitleField, TitleValue } from '@rakun-kit/core/client'
import { HeadingLevelSchema } from '@rakun-kit/core/client'
import { useId, type RefAttributes } from 'react'

import type { FieldRef } from '../../ContentTypeEdit'
import {
  isTranslatableData,
  useFieldValues,
  type DefaultProps,
  type DefaultDataTypes,
} from '../shared'
import { FieldWrapper } from '../shared/FieldWrapper'

import { Input } from '@/components/ui/input'
import { useFieldAccessibility } from '@/components/field-accessibility'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useTranslations } from '@/i18n'

export default function TitleField({
  id,
  ref,
  ...props
}: EncodedTitleField & DefaultProps & RefAttributes<FieldRef>) {
  const t = useTranslations()
  const limitsId = useId()
  const accessibility = useFieldAccessibility()
  const minLength = typeof props.config.minLength === 'number' ? props.config.minLength : undefined
  const maxLength = typeof props.config.maxLength === 'number' ? props.config.maxLength : undefined
  const hasLimits = minLength !== undefined || maxLength !== undefined
  const defaultLevel = HeadingLevelSchema.safeParse(props.config.defaultLevel).data ?? 'h2'
  const emptyTitle: TitleValue = { text: '', headingLevel: defaultLevel }

  const normalize = (value: unknown): TitleValue => {
    if (typeof value === 'string') return { text: value, headingLevel: defaultLevel }
    if (
      value &&
      typeof value === 'object' &&
      'text' in value &&
      typeof value.text === 'string' &&
      'headingLevel' in value
    ) {
      return {
        text: value.text,
        headingLevel: HeadingLevelSchema.safeParse(value.headingLevel).data ?? defaultLevel,
      }
    }
    return emptyTitle
  }
  const defaultData = isTranslatableData(props.defaultData)
    ? ({
        _tag: 'Translatable' as const,
        ...Object.fromEntries(
          Object.entries(props.defaultData)
            .filter(([key]) => key !== '_tag')
            .map(([key, value]) => [key, normalize(value)])
        ),
      } as DefaultDataTypes<TitleValue>)
    : normalize(props.defaultData)

  const { value, errors, onValueChange, getState, addError } = useFieldValues<TitleValue>({
    id,
    isRequired: props.isRequired,
    isTranslatable: props.isTranslatable,
    defaultData,
    defaultValue: emptyTitle,
  })
  const error = errors.find((item) => item.id === id)?.error

  const getFilledState = () => {
    const state = getState()
    if (isTranslatableData(state)) {
      const entries = Object.entries(state).filter(
        ([key, item]) => key !== '_tag' && normalize(item).text.trim()
      )
      return entries.length ? { _tag: 'Translatable', ...Object.fromEntries(entries) } : null
    }
    return normalize(state).text.trim() ? state : null
  }
  const count = value.text.trim().length
  const getLengthError = (text: string) => {
    const length = text.trim().length
    if (minLength !== undefined && length < minLength) {
      return t('titleField.tooShort', { count: minLength })
    }
    if (maxLength !== undefined && length > maxLength) {
      return t('titleField.tooLong', { count: maxLength })
    }
    return null
  }
  const lengthError = count > 0 || props.isRequired ? getLengthError(value.text) : null

  const getValue = () => {
    const state = getFilledState()
    if (!state && props.isRequired) {
      const message = t('contentEdit.requiredField')
      addError(id, message)
      return { _error: message }
    }
    const titles = isTranslatableData<unknown>(state)
      ? Object.entries(state)
          .filter(([key]) => key !== '_tag')
          .map(([, item]) => normalize(item))
      : state
        ? [normalize(state)]
        : []
    const message = titles.map((title) => getLengthError(title.text)).find(Boolean)
    if (message) {
      addError(id, message)
      return { _error: message }
    }
    return state
  }

  return (
    <FieldWrapper id={id} errors={errors} getValue={getValue} getState={getFilledState} ref={ref}>
      {hasLimits ? (
        <p
          id={limitsId}
          className={
            lengthError ? 'mb-1.5 text-xs text-destructive' : 'mb-1.5 text-xs text-muted-foreground'
          }
        >
          {t('titleField.characterCount', { count })}
          {minLength !== undefined
            ? ` · ${t('titleField.minimumLength', { count: minLength })}`
            : null}
          {maxLength !== undefined
            ? ` · ${t('titleField.maximumLength', { count: maxLength })}`
            : null}
        </p>
      ) : null}
      <div
        aria-invalid={Boolean(error || lengthError)}
        className="flex h-9 min-w-0 rounded-md border border-input shadow-xs aria-invalid:border-destructive dark:bg-input/30"
      >
        <Input
          type="text"
          minLength={minLength}
          aria-describedby={
            [accessibility['aria-describedby'], hasLimits ? limitsId : undefined]
              .filter(Boolean)
              .join(' ') || undefined
          }
          aria-invalid={Boolean(error || lengthError)}
          required={props.isRequired}
          className="h-full flex-1 rounded-r-none border-0 shadow-none focus-visible:ring-inset dark:bg-transparent"
          placeholder={props.dynamicFallbackPlaceholder}
          value={value.text}
          onChange={(event) => onValueChange({ ...value, text: event.target.value })}
        />
        <Select
          value={value.headingLevel}
          onValueChange={(level) =>
            onValueChange({ ...value, headingLevel: HeadingLevelSchema.parse(level) })
          }
        >
          <SelectTrigger
            aria-label={t('titleField.headingLevel')}
            className="h-full shrink-0 rounded-l-none border-0 border-l border-input px-2 shadow-none focus-visible:ring-inset dark:bg-transparent"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            {HeadingLevelSchema.options.map((level) => (
              <SelectItem key={level} value={level}>
                {level.toUpperCase()}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </FieldWrapper>
  )
}
