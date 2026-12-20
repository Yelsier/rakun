'use client'

import { Box, GripVertical, Plus, Trash } from 'lucide-react'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import type { EncodedRelationField } from '@rakun-kit/core/client'

import type { SimpleListProps } from './SimpleListUI'
import { fieldsMap, type FieldRef } from '../../ContentTypeEdit'
import type { FieldValue } from '../shared'
import { useFieldValues } from '../shared'
import { FieldWrapper } from '../shared/FieldWrapper'
import { ItemLimitStatus } from '../shared/ItemLimitStatus'
import { useConditionFieldState } from '../shared/condition-state'
import {
  snapshotSimpleListOrder,
  snapshotSimpleListValues,
  type SimpleListItem,
} from './simpleListItems'
import { getIteratorModuleDisplay } from './IteratorModulePicker'
import { getModuleDistinguishingLabel } from './moduleItemLabel'
import {
  VisualModule,
  VisualModuleHeaderSlot,
  useVisualRegistry,
  useVisualScope,
  useVisualSurface,
} from '../../_context/VisualEditorContext'
import type { VisualModuleItem } from '../../_context/visual-editor-store'
import { VisualModuleLink } from '../../_components/VisualModuleLink'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Sortable,
  SortableContent,
  SortableItem,
  SortableItemHandle,
} from '@/components/ui/sortable'
import { useLanguage } from '@/lib/providers/language/LanguageClientProvider'
import { useTranslations } from '@/i18n'

const GenericSimpleListUI: React.FC<SimpleListProps> = ({ id, ref, ...props }) => {
  const t = useTranslations()
  const refs = useRef<Record<string, FieldRef | null>>({})
  const valueRef = useRef<SimpleListItem<FieldValue>[]>([])
  const { language, getTranslation } = useLanguage()
  const scope = useVisualScope()
  const registry = useVisualRegistry()
  const visual = scope.parentId ? registry : null
  const select = useVisualSurface()?.select
  const [addedUid, setAddedUid] = useState<string | null>(null)
  // Nested fields publish their live values through the owning form context.
  useConditionFieldState()

  const { value, errors, onValueChange, getValue, getState } = useFieldValues<
    SimpleListItem<FieldValue>[]
  >({
    id,
    isRequired: props.isRequired,
    isTranslatable: props.isTranslatable,
    defaultData: Array.isArray(props.defaultData)
      ? props.defaultData.map((item) => ({
          uid: crypto.randomUUID(),
          value: item as FieldValue,
        }))
      : undefined,
    defaultValue: [],
    validateValue: (value) => {
      if (props.minItems !== undefined && value.length < props.minItems) {
        return t('contentEdit.minimumItemsError', { count: props.minItems })
      }
      if (props.maxItems !== undefined && value.length > props.maxItems) {
        return t('contentEdit.maximumItemsError', { count: props.maxItems })
      }
      const values = value.map((item) => refs.current[item.uid]?.getValue())
      if (values.some((v) => typeof v === 'object' && v && '_error' in v)) {
        return t('contentEdit.fixFixErrors')
      }
      return null
    },
  })

  useEffect(() => {
    valueRef.current = value
  }, [value])

  const getValueWithNested = () => {
    const values = getValue()
    if (!values || (typeof values === 'object' && '_error' in values)) {
      return values
    }

    return (values as SimpleListItem<FieldValue>[])
      .map((item) => refs.current[item.uid]?.getValue())
      .filter((v) => v !== undefined && v !== null && v !== '')
  }

  const getStateWithNested = () => {
    const states = getState()
    if (!states) return states
    return snapshotSimpleListValues(
      states as SimpleListItem<FieldValue>[],
      (uid) => refs.current[uid]?.getState() as FieldValue | undefined
    )
  }

  const handleDelete = useCallback(
    (uid: string) => {
      onValueChange(
        value
          .filter((item) => item.uid !== uid)
          .map((item) => ({
            uid: item.uid,
            value: (refs.current[item.uid]?.getState() as FieldValue | undefined) ?? item.value,
          }))
      )
      delete refs.current[uid]
    },
    [onValueChange, value]
  )

  const handleAddItem = useCallback(() => {
    const currentValue = valueRef.current
    if (props.maxItems !== undefined && currentValue.length >= props.maxItems) return
    const uid = crypto.randomUUID()
    onValueChange([
      ...(currentValue?.map((item) => ({
        uid: item.uid,
        value: (refs.current[item.uid]?.getState() as FieldValue | undefined) ?? item.value,
      })) || []),
      {
        uid,
        value: undefined,
      },
    ])
    return uid
  }, [onValueChange, props.maxItems])

  const handleSort = useCallback(
    (items: SimpleListItem<FieldValue>[]) => {
      const reordered = snapshotSimpleListOrder(
        items,
        (uid) => refs.current[uid]?.getState() as FieldValue | undefined
      )
      valueRef.current = reordered
      onValueChange(reordered)
    },
    [onValueChange]
  )

  useEffect(() => {
    const currentValue = valueRef.current
    onValueChange(
      currentValue?.map((item) => ({
        uid: item.uid,
        value: (refs.current[item.uid]?.getState() as FieldValue | undefined) ?? item.value,
      }))
    )
    // Keep in sync only when changing language, matching ListUI behavior.
  }, [language.code])

  const FieldComponent = fieldsMap[props.field.config.type]
  const display = getIteratorModuleDisplay({
    name:
      props.field.config.type === 'Relation'
        ? (props.field as EncodedRelationField).contentType.name
        : t('common.item'),
    field: props.field,
  })
  const typeTitle = t(display.title)
  const addLabel = `${t('common.add')} ${typeTitle}`
  const ModuleIcon = display.icon ?? Box
  const canAdd = props.maxItems === undefined || value.length < props.maxItems
  const visualItems: VisualModuleItem[] = value.map((item, index) => ({
    id: `${id}.${item.uid}`,
    uid: item.uid,
    typeTitle,
    title:
      getModuleDistinguishingLabel(
        props.field,
        refs.current[item.uid]?.getState() ?? item.value,
        getTranslation
      ) ?? `${typeTitle} ${index + 1}`,
  }))
  const signature = JSON.stringify(visualItems)
  const handlers = useRef({ handleAddItem, handleDelete, handleSort })
  handlers.current = { handleAddItem, handleDelete, handleSort }
  useEffect(() => {
    if (!visual) return
    const items = JSON.parse(signature) as VisualModuleItem[]
    visual.register({
      id,
      parentId: scope.parentId,
      source: scope.source,
      items,
      canAdd,
      addLabel,
      add: () => {
        const uid = handlers.current.handleAddItem()
        if (uid) setAddedUid(uid)
      },
      remove: (uid) => handlers.current.handleDelete(uid),
      reorder: (uids) => {
        const byUid = new Map(valueRef.current.map((item) => [item.uid, item]))
        const next = uids.map((uid) => byUid.get(uid))
        if (next.length === byUid.size && next.every((item) => item !== undefined)) {
          handlers.current.handleSort(next)
        }
      },
    })
  }, [visual, id, scope.parentId, scope.source, signature, canAdd, addLabel])
  useEffect(() => () => visual?.unregister(id), [visual, id])
  useEffect(() => {
    if (!visual || !addedUid) return
    // Select after the new item has registered its inspector and tree entry.
    const frame = window.requestAnimationFrame(() => {
      select?.(`${id}.${addedUid}`)
      setAddedUid(null)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [visual, id, addedUid, select])

  return (
    <FieldWrapper
      id={id}
      errors={errors}
      getValue={getValueWithNested}
      getState={getStateWithNested}
      ref={ref}
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <Button
            disabled={!canAdd}
            onClick={handleAddItem}
            type="button"
            variant="outline"
            className="max-w-full text-primary hover:bg-muted hover:text-primary dark:hover:bg-muted"
          >
            <Plus /> <span className="truncate">{addLabel}</span>
          </Button>
          <ItemLimitStatus
            count={value.length}
            minItems={props.minItems}
            maxItems={props.maxItems}
          />
        </div>
        {value.length > 0 ? (
          <Sortable value={value} onValueChange={handleSort} getItemValue={(item) => item.uid}>
            <SortableContent className="flex flex-col gap-2">
              {value.map((item, index) => {
                const entry = visualItems[index]
                const editor = (
                  <FieldComponent
                    id={entry.id}
                    ref={(fieldRef) => {
                      refs.current[item.uid] = fieldRef
                    }}
                    defaultData={item.value}
                    {...props.field}
                  />
                )
                return (
                  <React.Fragment key={item.uid}>
                    {visual ? (
                      <VisualModule id={entry.id}>
                        <VisualModuleHeaderSlot id={entry.id} slot="icon">
                          <ModuleIcon className="size-4 text-muted-foreground" aria-hidden />
                        </VisualModuleHeaderSlot>
                        <VisualModuleHeaderSlot id={entry.id} slot="actions">
                          <Button
                            size="icon"
                            variant="ghost"
                            className="size-8 text-destructive hover:text-destructive"
                            aria-label={t('common.delete')}
                            onClick={() => handleDelete(item.uid)}
                            type="button"
                          >
                            <Trash />
                          </Button>
                        </VisualModuleHeaderSlot>
                        {editor}
                      </VisualModule>
                    ) : null}
                    <SortableItem value={item.uid} asChild>
                      {visual ? (
                        <div className="flex min-w-0 items-center gap-1">
                          <SortableItemHandle asChild>
                            <Button
                              aria-label={t('contentEdit.reorderItem')}
                              size="icon"
                              type="button"
                              variant="ghost"
                              className="size-7 shrink-0"
                            >
                              <GripVertical className="size-3" />
                            </Button>
                          </SortableItemHandle>
                          <VisualModuleLink item={entry} />
                        </div>
                      ) : (
                        <Card>
                          <CardHeader className="flex flex-row items-center justify-between">
                            <div className="flex min-w-0 items-center gap-1">
                              <SortableItemHandle asChild>
                                <Button
                                  aria-label={t('contentEdit.reorderItem')}
                                  size="icon"
                                  type="button"
                                  variant="ghost"
                                >
                                  <GripVertical />
                                </Button>
                              </SortableItemHandle>
                              <CardTitle className="truncate">{entry.title}</CardTitle>
                            </div>
                            <Button
                              size="icon"
                              variant="destructive"
                              aria-label={t('common.delete')}
                              onClick={() => handleDelete(item.uid)}
                              type="button"
                            >
                              <Trash />
                            </Button>
                          </CardHeader>
                          <CardContent>{editor}</CardContent>
                        </Card>
                      )}
                    </SortableItem>
                  </React.Fragment>
                )
              })}
            </SortableContent>
          </Sortable>
        ) : null}
      </div>
    </FieldWrapper>
  )
}

export default GenericSimpleListUI
