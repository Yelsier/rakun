'use client'

import { useFieldAccessibility } from '@/components/field-accessibility'
import { useTranslations } from '@/i18n'

import type { BooleanPropsRef } from '.'
import { useBooleanFieldValues } from '.'
import { FieldWrapper } from '../shared/FieldWrapper'

import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'

const BooleanUI: React.FC<BooleanPropsRef> = ({ id, ref, ...props }) => {
  const t = useTranslations()
  const accessibility = useFieldAccessibility()
  const controlId = accessibility.id ?? `${id}-switch`
  const { value, translatesStore, errors, onValueChange, getState } = useBooleanFieldValues({
    id,
    ...props,
  })

  return (
    <FieldWrapper
      id={id}
      errors={errors}
      getValue={() => (props.isTranslatable ? translatesStore : value)}
      getState={getState}
      ref={ref}
    >
      <div className="flex items-center gap-2">
        <Switch {...accessibility} id={controlId} checked={value} onCheckedChange={onValueChange} />
        <Label htmlFor={controlId}>{value ? t('common.on') : t('common.off')}</Label>
      </div>
    </FieldWrapper>
  )
}

export default BooleanUI
