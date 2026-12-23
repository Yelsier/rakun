'use client'

import { useTranslations } from '@/i18n'

import { X } from 'lucide-react'
import { ContentOptionLabel } from '@/components/content-option-label'

import { useFieldValues, type DefaultDataTypes } from '../shared'
import { FieldWrapper } from '../shared/FieldWrapper'
import type { ContentReferencePropsRef } from '.'
import { useContentReferenceOptions } from '.'

import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

const ContentReferenceSelectUI: React.FC<ContentReferencePropsRef> = ({
  id,
  defaultData,
  ref,
  contentType,
  ...props
}) => {
  const t = useTranslations()
  const { value, errors, onValueChange, getValue, getState } =
    useFieldValues<string>({
      id,
      isRequired: props.isRequired,
      isTranslatable: props.isTranslatable,
      defaultData: defaultData as DefaultDataTypes<string>,
      defaultValue: '',
    })
  const { options, hasThumbnail } = useContentReferenceOptions(contentType)
  const selected = options.find((option) => option.value === value)

  return (
    <FieldWrapper
      id={id}
      errors={errors}
      getValue={getValue}
      getState={getState}
      ref={ref}
    >
      <div className='flex items-center gap-2'>
        {!props.isRequired && value && (
          <Button
            onClick={() => onValueChange('')}
            variant={'ghost'}
            size={'icon'}
            aria-label={t('common.clear')}
          >
            <X />
          </Button>
        )}
        <Select value={value} onValueChange={onValueChange}>
          <SelectTrigger className={hasThumbnail ? 'w-full data-[size=default]:h-11' : 'w-full'}>
            <SelectValue
              placeholder={
                props.dynamicFallbackPlaceholder ?? `Select ${contentType.name}`
              }
            >
              {value ? <ContentOptionLabel option={selected} label={value} hasThumbnail={hasThumbnail} /> : null}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectLabel>{contentType.name}</SelectLabel>
              {options.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  <ContentOptionLabel option={option} />
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>
    </FieldWrapper>
  )
}

export default ContentReferenceSelectUI
