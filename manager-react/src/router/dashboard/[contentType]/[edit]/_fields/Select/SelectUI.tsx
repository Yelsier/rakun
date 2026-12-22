'use client'

import { X } from 'lucide-react'

import { useStringFieldValues } from '../StringField'
import { FieldWrapper } from '../shared/FieldWrapper'
import type { SelectPropsRef } from '.'
import SegmentedOptions from './SegmentedOptions'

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
import { useTranslations } from '@/i18n'

const SelectUI: React.FC<SelectPropsRef> = ({ id, ref, ...props }) => {
  const t = useTranslations()
  const { value, errors, onValueChange, getValue, getState } = useStringFieldValues({
    id,
    ...props,
  })

  return (
    <FieldWrapper id={id} errors={errors} getValue={getValue} getState={getState} ref={ref}>
      {props.segmented ? (
        <SegmentedOptions
          type="single"
          options={props.options}
          value={value}
          onValueChange={(next) => {
            if (next || !props.isRequired) onValueChange(next)
          }}
        />
      ) : (
        <div className="flex gap-2">
          {!props.isRequired && value && (
            <Button
              onClick={() => onValueChange('')}
              aria-label={t('common.clear')}
              variant={'ghost'}
              size={'icon'}
            >
              <X />
            </Button>
          )}
          <Select value={value} onValueChange={onValueChange}>
            <SelectTrigger className="w-full">
              <SelectValue
                placeholder={props.dynamicFallbackPlaceholder ?? t('contentEdit.selectAnOption')}
              />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectLabel>{t('common.options')}</SelectLabel>
                {props.options.map((option) => (
                  <SelectItem key={option} value={option}>
                    {option}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
      )}
    </FieldWrapper>
  )
}

export default SelectUI
