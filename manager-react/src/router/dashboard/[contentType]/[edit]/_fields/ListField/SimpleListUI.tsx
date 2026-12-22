'use client'

import { getListField } from '@rakun-kit/core/client'

import { CheckIcon } from 'lucide-react'
import React, { useMemo, useState } from 'react'
import type { EncodedSimpleListField } from '@rakun-kit/core/client'
import type { EncodedRelationField } from '@rakun-kit/core/client'
import type { TranslatableValue } from '@rakun-kit/core/types'
import { toast } from 'sonner'

import type { FieldRef } from '../../ContentTypeEdit'
import { type FieldValue, useFieldValues } from '../shared'
import { FieldWrapper } from '../shared/FieldWrapper'
import { ItemLimitStatus } from '../shared/ItemLimitStatus'
import GenericSimpleListUI from './GenericSimpleListUI'
import { useTranslations } from '@/i18n'

import { useLanguage } from '@/lib/providers/language/LanguageClientProvider'
import { useManagerQuery } from '@/client/react'
import { useEditErrorStore } from '@/hooks/app-store'
import {
  Tags,
  TagsContent,
  TagsEmpty,
  TagsGroup,
  TagsInput,
  TagsItem,
  TagsList,
  TagsTrigger,
  TagsValue,
} from '@/components/ui/shadcn-io/tags'

export type SimpleListProps = EncodedSimpleListField & {
  id: string
  defaultData?: FieldValue
  dynamicFallbackPlaceholder?: string
  ref?: React.Ref<FieldRef>
}

type ExistingRelationValue = {
  type: 'existing'
  _id: string
  contentType: string
}

const isExistingRelation = (value: unknown): value is ExistingRelationValue =>
  !!value &&
  typeof value === 'object' &&
  'type' in value &&
  value.type === 'existing' &&
  '_id' in value &&
  typeof value._id === 'string' &&
  'contentType' in value &&
  typeof value.contentType === 'string'

const isTranslatable = (
  value: unknown,
): value is TranslatableValue<unknown> =>
  !!value &&
  typeof value === 'object' &&
  '_tag' in value &&
  value._tag === 'Translatable'

const mapRelationsToIds = (value: unknown): string[] => {
  if (!Array.isArray(value)) return []
  return value.filter(isExistingRelation).map((item) => item._id)
}

const mapDefaultDataToIds = (
  value: unknown,
  isTranslatableField: boolean,
): unknown => {
  if (isTranslatableField && isTranslatable(value)) {
    const mapped = Object.fromEntries(
      Object.entries(value).map(([lang, langValue]) =>
        lang === '_tag' ? [lang, 'Translatable'] : [lang, mapRelationsToIds(langValue)],
      ),
    )
    return mapped as TranslatableValue<string[]>
  }
  return mapRelationsToIds(value)
}

const mapPrimitiveValuesToStrings = (value: unknown): string[] => {
  if (!Array.isArray(value)) return []
  return value
    .map((item) => {
      if (typeof item === 'string') return item
      if (typeof item === 'number') return String(item)
      return null
    })
    .filter((item): item is string => item !== null)
}

const mapPrimitiveDefaultDataToStrings = (
  value: unknown,
  isTranslatableField: boolean,
): unknown => {
  if (isTranslatableField && isTranslatable(value)) {
    const mapped = Object.fromEntries(
      Object.entries(value).map(([lang, langValue]) =>
        lang === '_tag'
          ? [lang, 'Translatable']
          : [lang, mapPrimitiveValuesToStrings(langValue)],
      ),
    )
    return mapped as TranslatableValue<string[]>
  }
  return mapPrimitiveValuesToStrings(value)
}

const RelationSimpleListUI: React.FC<SimpleListProps> = ({ id, ref, ...props }) => {
  const t = useTranslations()
  const relationField = props.field as EncodedRelationField
  const { getTranslation } = useLanguage()
  const { removeRelatedErrors } = useEditErrorStore()
  const labelField = relationField.contentType.listFields?.[0] || '_id'

  const defaultIds = useMemo(
    () => mapDefaultDataToIds(props.defaultData, props.isTranslatable),
    [props.defaultData, props.isTranslatable],
  )

  const { value, getValue, getState, errors, onValueChange, cleanErrors } =
    useFieldValues<string[]>({
      id,
      isRequired: props.isRequired,
      isTranslatable: props.isTranslatable,
      defaultData: defaultIds as never,
      defaultValue: [],
      validateValue: (nextValue) => {
        if (props.minItems !== undefined && nextValue.length < props.minItems) {
          return t('contentEdit.minimumItemsError', { count: props.minItems })
        }
        if (props.maxItems !== undefined && nextValue.length > props.maxItems) {
          return t('contentEdit.maximumItemsError', { count: props.maxItems })
        }
        if (props.isRequired && nextValue.length === 0) {
          return 'This field is required'
        }
        return null
      },
    })

  const { data } = useManagerQuery({
    name: 'manager.list',
    input: {
      contentType: relationField.contentType.name,
      query: {
        options: {
          limit: 'all',
          fields: [labelField],
        },
      },
    },
  })

  const queryData = data as
    | { items?: Array<Record<string, unknown> & { _id: string }> }
    | undefined
  const options = useMemo(() => {
    const items = (queryData?.items ?? []) as Array<Record<string, unknown> & { _id: string }>
    return items.map((item) => ({
      value: item._id,
      label: String(getTranslation(getListField(item, [labelField])) || item._id),
    }))
  }, [queryData?.items, getTranslation, labelField])

  const labelsById = useMemo(
    () => new Map(options.map((option) => [option.value, option.label])),
    [options],
  )

  const mapIdsToExistingRelations = (ids: string[]) =>
    ids.map(
      (_id): ExistingRelationValue => ({
        type: 'existing',
        _id,
        contentType: relationField.contentType.name,
      }),
    )

  const getRelationValue = () => {
    const idsValue = getValue()
    if (idsValue && typeof idsValue === 'object' && '_error' in idsValue) {
      return idsValue
    }

    if (props.isTranslatable && idsValue && typeof idsValue === 'object') {
      const mapped = Object.fromEntries(
        Object.entries(idsValue).map(([lang, langValue]) =>
          lang === '_tag'
            ? [lang, 'Translatable']
            : [lang, Array.isArray(langValue) ? mapIdsToExistingRelations(langValue) : null],
        ),
      )
      return mapped
    }

    return Array.isArray(idsValue) ? mapIdsToExistingRelations(idsValue) : null
  }

  const getRelationState = () => {
    const idsState = getState()
    if (props.isTranslatable && idsState && typeof idsState === 'object') {
      return Object.fromEntries(
        Object.entries(idsState).map(([lang, langValue]) =>
          lang === '_tag'
            ? [lang, 'Translatable']
            : [lang, Array.isArray(langValue) ? mapIdsToExistingRelations(langValue) : null],
        ),
      )
    }
    return Array.isArray(idsState) ? mapIdsToExistingRelations(idsState) : idsState
  }

  const handleRemove = (removeId: string) => {
    if (!value.includes(removeId)) return
    onValueChange(value.filter((id) => id !== removeId))
    cleanErrors()
    removeRelatedErrors(id)
  }

  const handleToggle = (toggleId: string) => {
    if (value.includes(toggleId)) {
      handleRemove(toggleId)
      return
    }
    if (props.maxItems !== undefined && value.length >= props.maxItems) return
    onValueChange([...value, toggleId])
    cleanErrors()
    removeRelatedErrors(id)
  }

  return (
    <FieldWrapper
      id={id}
      errors={errors}
      getValue={getRelationValue}
      getState={getRelationState}
      ref={ref}
    >
      <div className='grid gap-1.5'>
        <Tags>
          <TagsTrigger>
            {value.map((selectedId) => (
              <TagsValue key={selectedId} onRemove={() => handleRemove(selectedId)}>
                {labelsById.get(selectedId) || selectedId}
              </TagsValue>
            ))}
          </TagsTrigger>
          <TagsContent>
            <TagsInput
              placeholder={
                props.dynamicFallbackPlaceholder ??
                `Search ${relationField.contentType.name}...`
              }
            />
            <TagsList>
              <TagsEmpty />
              <TagsGroup>
                {options.map((option) => (
                  <TagsItem
                    disabled={
                      !value.includes(option.value) &&
                      props.maxItems !== undefined &&
                      value.length >= props.maxItems
                    }
                    key={option.value}
                    value={option.value}
                    onSelect={handleToggle}
                  >
                    {option.label}
                    {value.includes(option.value) ? (
                      <CheckIcon className='text-muted-foreground' size={14} />
                    ) : null}
                  </TagsItem>
                ))}
              </TagsGroup>
            </TagsList>
          </TagsContent>
        </Tags>
        <ItemLimitStatus
          count={value.length}
          minItems={props.minItems}
          maxItems={props.maxItems}
        />
      </div>
    </FieldWrapper>
  )
}

const PrimitiveSimpleListUI: React.FC<SimpleListProps> = ({ id, ref, ...props }) => {
  const t = useTranslations()
  const { removeRelatedErrors } = useEditErrorStore()
  const [query, setQuery] = useState('')
  const isNumberField = props.field.config.type === 'Number'

  const defaultValues = useMemo(
    () => mapPrimitiveDefaultDataToStrings(props.defaultData, props.isTranslatable),
    [props.defaultData, props.isTranslatable],
  )

  const { value, getValue, getState, errors, onValueChange, cleanErrors } =
    useFieldValues<string[]>({
      id,
      isRequired: props.isRequired,
      isTranslatable: props.isTranslatable,
      defaultData: defaultValues as never,
      defaultValue: [],
      validateValue: (nextValue) => {
        if (props.minItems !== undefined && nextValue.length < props.minItems) {
          return t('contentEdit.minimumItemsError', { count: props.minItems })
        }
        if (props.maxItems !== undefined && nextValue.length > props.maxItems) {
          return t('contentEdit.maximumItemsError', { count: props.maxItems })
        }
        if (props.isRequired && nextValue.length === 0) {
          return 'This field is required'
        }
        return null
      },
    })

  const normalizeToken = (
    raw: string,
    options?: { silent?: boolean },
  ): string | null => {
    const trimmed = raw.trim()
    if (!trimmed) return null

    if (!isNumberField) return trimmed

    const parsed = Number(trimmed)
    if (!Number.isFinite(parsed)) {
      if (!options?.silent) {
        toast.error(t('contentEdit.invalidNumber'))
      }
      return null
    }
    return String(parsed)
  }

  const toOutput = (values: string[]): Array<string | number> => {
    if (!isNumberField) return values
    return values
      .map((item) => Number(item))
      .filter((item) => Number.isFinite(item))
  }

  const getPrimitiveValue = () => {
    const rawValue = getValue()
    if (rawValue && typeof rawValue === 'object' && '_error' in rawValue) {
      return rawValue
    }

    if (props.isTranslatable && rawValue && typeof rawValue === 'object') {
      return Object.fromEntries(
        Object.entries(rawValue).map(([lang, langValue]) =>
          lang === '_tag'
            ? [lang, 'Translatable']
            : [lang, Array.isArray(langValue) ? toOutput(langValue) : null],
        ),
      )
    }

    return Array.isArray(rawValue) ? toOutput(rawValue) : null
  }

  const getPrimitiveState = () => {
    const rawState = getState()
    if (props.isTranslatable && rawState && typeof rawState === 'object') {
      return Object.fromEntries(
        Object.entries(rawState).map(([lang, langValue]) =>
          lang === '_tag'
            ? [lang, 'Translatable']
            : [lang, Array.isArray(langValue) ? toOutput(langValue) : null],
        ),
      )
    }

    return Array.isArray(rawState) ? toOutput(rawState) : rawState
  }

  const handleRemove = (removeValue: string) => {
    if (!value.includes(removeValue)) return
    onValueChange(value.filter((item) => item !== removeValue))
    cleanErrors()
    removeRelatedErrors(id)
  }

  const handleAdd = (raw: string) => {
    const token = normalizeToken(raw)
    if (!token) return
    if (value.includes(token)) {
      setQuery('')
      return
    }
    if (props.maxItems !== undefined && value.length >= props.maxItems) return
    onValueChange([...value, token])
    cleanErrors()
    removeRelatedErrors(id)
    setQuery('')
  }

  const filteredExisting = value.filter((item) =>
    item.toLowerCase().includes(query.toLowerCase()),
  )
  const normalizedQuery = normalizeToken(query, { silent: true })
  const canCreate =
    !!normalizedQuery &&
    !value.includes(normalizedQuery) &&
    (props.maxItems === undefined || value.length < props.maxItems)

  return (
    <FieldWrapper
      id={id}
      errors={errors}
      getValue={getPrimitiveValue}
      getState={getPrimitiveState}
      ref={ref}
    >
      <div className='grid gap-1.5'>
        <Tags value={query} setValue={setQuery}>
          <TagsTrigger>
            {value.map((item) => (
              <TagsValue key={item} onRemove={() => handleRemove(item)}>
                {item}
              </TagsValue>
            ))}
          </TagsTrigger>
          <TagsContent>
            <TagsInput
              placeholder={
                props.dynamicFallbackPlaceholder ??
                `Add ${isNumberField ? 'number' : 'value'}...`
              }
              value={query}
              onValueChange={setQuery}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return
                event.preventDefault()
                handleAdd(query)
              }}
            />
            <TagsList>
              <TagsEmpty />
              <TagsGroup>
                {canCreate ? (
                  <TagsItem value={query} onSelect={() => handleAdd(query)}>
                    {t('contentEdit.createQuoted', { query: query.trim() })}
                  </TagsItem>
                ) : null}
                {filteredExisting.map((item) => (
                  <TagsItem key={item} value={item} onSelect={() => handleRemove(item)}>
                    {item}
                    <CheckIcon className='text-muted-foreground' size={14} />
                  </TagsItem>
                ))}
              </TagsGroup>
            </TagsList>
          </TagsContent>
        </Tags>
        <ItemLimitStatus
          count={value.length}
          minItems={props.minItems}
          maxItems={props.maxItems}
        />
      </div>
    </FieldWrapper>
  )
}

const SimpleListUI: React.FC<SimpleListProps> = (props) => {
  const isExistingRelationList =
    props.field.config.ui === 'ContentType' &&
    (props.field as EncodedRelationField).only === 'existing'
  const isPrimitiveList =
    props.field.config.type === 'String' || props.field.config.type === 'Number'

  if (isExistingRelationList) {
    return <RelationSimpleListUI {...props} />
  }

  if (isPrimitiveList) {
    return <PrimitiveSimpleListUI {...props} />
  }

  return <GenericSimpleListUI {...props} />
}

export default SimpleListUI
