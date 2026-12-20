'use client'

import { getScrollBehavior } from '@/lib/motion'

import {
  Box,
  ChevronsUpDown,
  Eye,
  GripVertical,
  Lock,
  MoreVertical,
  Plus,
  Save,
  Trash,
  Unlink,
} from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type {
  EncodedRelationField,
  IteratorItemVisibilityCondition,
  ListFieldValueItem,
  RelationFieldValue,
} from '@rakun-kit/core/client'
import {
  composeTemplateModules,
  getTemplateModuleKey,
  isIteratorItemVisible,
} from '@rakun-kit/core/client'
import { toast } from 'sonner'

import type { ListPropsRef } from '.'
import { TemplateModulesContext, TemplateOrderContext } from './templateModules'
import { getContentModuleOrder, getTemplatePromotionOrder } from './templateModuleOrder'
import { fieldsMap, type FieldRef } from '../../ContentTypeEdit'
import { type FieldValue, useFieldValues } from '../shared'
import { useConditionFieldState } from '../shared/condition-state'
import { FieldWrapper } from '../shared/FieldWrapper'

import { useManagerClient, useManagerMutation } from '@/client/react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { getActionErrorMessage } from '@/helpers/get-action-error-message'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  Sortable,
  SortableContent,
  SortableItem,
  SortableItemHandle,
} from '@/components/ui/sortable'
import { useLanguage } from '@/lib/providers/language/LanguageClientProvider'
import {
  getIteratorModuleDisplay,
  isApiOnlyNewRelationField,
  IteratorModulePickerDialog,
} from './IteratorModulePicker'
import { IteratorVisibilityDialog } from './IteratorVisibilityDialog'
import { getModuleDistinguishingLabel, resolveModuleItemTitle } from './moduleItemLabel'
import {
  REORDER_MODULES_EVENT,
  type ReorderModulesDetail,
} from '../../_components/module-navigation-reorder'
import {
  captureModuleCardPositions,
  MODULE_REORDER_FLIP_MS,
  playModuleCardFlip,
  reorderModuleCardElements,
} from '../../_components/module-reorder-animation'
import { useSession } from '@/state/session'
import { getEncodedContentPermissions } from '@/state/permissions'
import { cn } from '@/lib/utils'
import { useTranslations } from '@/i18n'
import {
  VisualModule,
  VisualModuleHeaderSlot,
  useVisualRegistry,
  useVisualSnapshot,
  useVisualScope,
  useVisualSurface,
} from '../../_context/VisualEditorContext'
import type { VisualModuleItem, VisualModuleGroup } from '../../_context/visual-editor-store'
import { SelectedSharedModuleEditor } from '../../_components/SharedLayoutEditor'
import { VisualModuleLink } from '../../_components/VisualModuleLink'

const EMPTY_TEMPLATE_MODULES: ListFieldValueItem<FieldValue>[] = []

type ListFieldValues = (ListFieldValueItem<FieldValue> & { uid: string })[]

const reconcileListValueRef = (
  current: ListFieldValues,
  incoming: ListFieldValues
): ListFieldValues => {
  if (
    current.length === incoming.length &&
    current.length > 0 &&
    current.every((item) => incoming.some((other) => other.uid === item.uid))
  ) {
    const byUid = new Map(incoming.map((item) => [item.uid, item] as const))
    return current.map((item) => byUid.get(item.uid) ?? item)
  }

  return incoming
}

type RelationExistingValue = Extract<RelationFieldValue, { type: 'existing' }>
type RelationNewValue = Extract<RelationFieldValue, { type: 'new' }>

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object')

const hasNestedError = (value: unknown): boolean => {
  if (!isRecord(value)) return false
  if ('_error' in value) return true
  if (Array.isArray(value)) return value.some(hasNestedError)
  return Object.values(value).some(hasNestedError)
}

const isRelationValue = (value: unknown): value is RelationFieldValue =>
  isRecord(value) && 'type' in value && (value.type === 'new' || value.type === 'existing')

const isRelationNewValue = (value: unknown): value is RelationNewValue =>
  isRelationValue(value) && value.type === 'new'

const isRelationExistingValue = (value: unknown): value is RelationExistingValue =>
  isRelationValue(value) && value.type === 'existing'

const getRelationField = (
  field: ListPropsRef['fields'][number]['field']
): EncodedRelationField | undefined =>
  field.config.type === 'Relation' ? (field as EncodedRelationField) : undefined

const getCreatedId = (result: unknown) =>
  isRecord(result) && typeof result._id === 'string' ? result._id : undefined

const documentMetadataKeys = new Set([
  '_id',
  '_revision',
  '_schemaVersion',
  '_trashed',
  '_visibility',
  '_visibilityBeforeTrash',
  'createdAt',
  'createdBy',
  'trashedAt',
  'trashedBy',
  'updatedAt',
  'updatedBy',
])

const copyDocumentAsNewModuleData = (document: Record<string, unknown>, contentType: string) => ({
  ...Object.fromEntries(Object.entries(document).filter(([key]) => !documentMetadataKeys.has(key))),
  _type: contentType,
})

const isManagerListQueryForContentType = (queryKey: readonly unknown[], contentType: string) => {
  const [prefix, name, input] = queryKey

  return (
    prefix === 'rakun-manager' &&
    name === 'manager.list' &&
    isRecord(input) &&
    input.contentType === contentType
  )
}

const getCreatePermissions = (contentType: EncodedRelationField['contentType']) =>
  getEncodedContentPermissions(contentType, ['own'])

const canSaveAsGlobalModule = (contentType: EncodedRelationField['contentType']) =>
  Boolean(contentType.menu?.title || contentType.modulePicker)

const canUsePermissions = (
  permissions: ReturnType<typeof getEncodedContentPermissions>,
  hasAnyPermission: (permissions: ReturnType<typeof getEncodedContentPermissions>) => boolean
) => permissions.length === 0 || hasAnyPermission(permissions)

type ManagerListData = {
  totalItems?: number
  items?: Array<Record<string, unknown> & { _id: string }>
}

const appendCreatedModuleToListData =
  (created: Record<string, unknown> & { _id: string }) => (data: ManagerListData | undefined) => {
    if (!data?.items || data.items.some((item) => item._id === created._id)) {
      return data
    }

    return {
      ...data,
      totalItems: typeof data.totalItems === 'number' ? data.totalItems + 1 : data.totalItems,
      items: [created, ...data.items],
    }
  }

const getModuleId = (item: ListFieldValues[number]) => {
  const value = item.value

  if (!isRecord(value)) return undefined

  const record = value as Record<string, unknown>

  if (typeof record._id === 'string') {
    return record._id
  }

  if (isRecord(record.data) && typeof record.data._id === 'string') {
    return record.data._id
  }

  return undefined
}

const getApiOnlyNewRelationValue = (field: EncodedRelationField): RelationNewValue => ({
  type: 'new',
  data: {
    _type: field.contentType.name,
  },
})

const AddListButtons = React.memo(
  ({ fields, onAdd }: { fields: ListPropsRef['fields']; onAdd: (fieldName: string) => void }) => {
    const t = useTranslations()

    return (
      <div className="flex flex-wrap gap-2">
        {fields.map((field) => {
          const label = t(getIteratorModuleDisplay(field).title)

          return (
            <Button
              onClick={() => onAdd(field.name)}
              key={field.name}
              variant="outline"
              className="max-w-full text-primary hover:bg-muted hover:text-primary dark:hover:bg-muted"
            >
              <Plus />{' '}
              <span className="truncate">
                {t('common.add')} {label}
              </span>
            </Button>
          )
        })}
      </div>
    )
  }
)

AddListButtons.displayName = 'AddListButtons'

const ModuleCardTrigger = ({
  visual,
  disabled,
  children,
}: {
  visual: boolean
  disabled: boolean
  children: React.ReactElement
}) =>
  visual ? (
    children
  ) : (
    <CollapsibleTrigger asChild disabled={disabled}>
      {children}
    </CollapsibleTrigger>
  )

const ListUI: React.FC<ListPropsRef> = ({ id, ref, ...props }) => {
  const t = useTranslations()
  const registry = useVisualRegistry()
  const visualSnapshot = useVisualSnapshot(true)
  const visualScope = useVisualScope()
  const visualRegistry = props.config.ui === 'Iterator' || visualScope.parentId ? registry : null
  const visualSurface = useVisualSurface()
  const visualSelect = useRef(visualSurface?.select)
  visualSelect.current = visualSurface?.select
  const pickerTrigger = useRef<HTMLDivElement>(null)
  const templateContext = useContext(TemplateModulesContext)
  const templateOrder = useContext(TemplateOrderContext)
  const templateGroup = visualSnapshot.groups.find(
    (group) => group.source === 'template' && !group.parentId
  )
  const sharedModules =
    templateContext?.fieldId === id
      ? ((templateGroup?.getModules?.() as ListFieldValueItem<FieldValue>[] | undefined) ??
        templateContext.modules)
      : EMPTY_TEMPLATE_MODULES
  const lockedModules = useMemo(
    () =>
      sharedModules.map((module, index) => ({
        ...module,
        uid: `template:${getTemplateModuleKey(module, index)}`,
      })),
    [sharedModules]
  )
  const isLocked = useCallback(
    (item: ListFieldValues[number]) => lockedModules.some((module) => module.uid === item.uid),
    [lockedModules]
  )
  const refs = useRef<Record<string, FieldRef | null>>({})
  const valueRef = useRef<ListFieldValues>([])
  const [addedModuleUid, setAddedModuleUid] = useState<string | null>(null)
  const [savingUid, setSavingUid] = useState<string | null>(null)
  const [unlinkingUid, setUnlinkingUid] = useState<string | null>(null)
  const [visibilityUid, setVisibilityUid] = useState<string | null>(null)
  const setRef = useCallback(
    (uid: string) => (fieldRef: FieldRef | null) => {
      refs.current[uid] = fieldRef
    },
    []
  )
  const { language, getTranslation } = useLanguage()
  const conditionFieldState = useConditionFieldState()
  const { hasAnyPermission } = useSession()
  const queryClient = useQueryClient()
  const managerClient = useManagerClient()
  const { mutateAsync: createModule } = useManagerMutation('manager.create')

  const { value, errors, onValueChange, getValue, getState } = useFieldValues<ListFieldValues>({
    id,
    isRequired: props.isRequired,
    isTranslatable: props.isTranslatable,
    defaultData: (
      props.defaultData as (ListFieldValueItem<FieldValue> & {
        uid?: string
      })[]
    )?.map((item, index) => ({
      ...item,
      uid:
        item.uid ||
        (visualScope.source === 'template'
          ? getTemplateModuleKey(item, index)
          : crypto.randomUUID()),
    })),
    defaultValue: [],
    validateValue: (value) => {
      const values = value.map((item) => refs.current[item.uid]?.getValue())

      if (values.some((v) => typeof v === 'object' && v && '_error' in v)) {
        return t('contentEdit.fixFixErrors')
      }

      return null
    },
  })

  // Keep valueRef ordered ahead of React during DOM-first nav reorders. Same
  // membership refreshes payloads without resetting that optimistic order.
  valueRef.current = reconcileListValueRef(valueRef.current, value)
  const listItems = composeTemplateModules(
    sharedModules,
    valueRef.current,
    templateOrder?.order
  ).map((entry) => (entry.source === 'template' ? lockedModules[entry.index] : entry.module))

  useEffect(() => {
    if (!addedModuleUid) return
    if (visualRegistry) {
      // Wait until this commit has registered the new instance with the tree.
      const frame = window.requestAnimationFrame(() => {
        visualSelect.current?.(`${id}.${addedModuleUid}`)
        setAddedModuleUid(null)
      })
      return () => window.cancelAnimationFrame(frame)
    }

    let nextFrame = 0
    const frame = window.requestAnimationFrame(() => {
      nextFrame = window.requestAnimationFrame(() => {
        const navigationId = `${id}.${addedModuleUid}`
        const target = Array.from(
          document.querySelectorAll<HTMLElement>('[data-rakun-manager-module-navigation-id]')
        ).find((element) => element.dataset.rakunManagerModuleNavigationId === navigationId)

        if (!target) return

        const scrollArea = document.querySelector<HTMLElement>(
          '[data-rakun-manager-edit-scroll-area]'
        )
        const viewport = scrollArea?.querySelector<HTMLElement>(
          '[data-slot="scroll-area-viewport"]'
        )

        if (viewport?.contains(target)) {
          const viewportRect = viewport.getBoundingClientRect()
          const targetRect = target.getBoundingClientRect()
          const top =
            viewport.scrollTop +
            targetRect.top -
            viewportRect.top -
            (viewport.clientHeight - targetRect.height) / 2

          viewport.scrollTo({ top, behavior: getScrollBehavior() })
        }

        target.focus({ preventScroll: true })
        target.classList.remove('rakun-manager-preview-selected')
        void target.offsetWidth
        target.classList.add('rakun-manager-preview-selected')
        setAddedModuleUid(null)

        window.setTimeout(() => {
          target.classList.remove('rakun-manager-preview-selected')
        }, 2200)
      })
    })

    return () => {
      window.cancelAnimationFrame(frame)
      window.cancelAnimationFrame(nextFrame)
    }
  }, [addedModuleUid, id, visualRegistry])

  const getItemFallbackValue = useCallback(
    (item: ListFieldValues[number]) => {
      const fieldConfig = props.fields.find((config) => config.name === item.name)

      if (fieldConfig && isApiOnlyNewRelationField(fieldConfig.field)) {
        return getApiOnlyNewRelationValue(fieldConfig.field) as FieldValue
      }

      return item.value
    },
    [props.fields]
  )

  const getItemStateValue = useCallback(
    (item: ListFieldValues[number]) => {
      const stateValue = refs.current[item.uid]?.getState()

      return stateValue === undefined ? getItemFallbackValue(item) : (stateValue as FieldValue)
    },
    [getItemFallbackValue]
  )

  const getCurrentListState = useCallback(
    (): ListFieldValues =>
      valueRef.current.map((item) => ({
        ...item,
        value: getItemStateValue(item),
      })),
    [getItemStateValue]
  )

  const getValueWithNested = () => {
    const values = getValue()

    if (!values || '_error' in values) {
      return values
    }

    // Prefer valueRef order so a deferred DOM reorder stays consistent if save
    // happens before React commits.
    const ordered = valueRef.current.length ? valueRef.current : (values as ListFieldValues)

    return ordered
      .map((field) => {
        const nestedValue = refs.current[field.uid]?.getValue()

        return {
          ...field,
          value:
            nestedValue === undefined ? getItemFallbackValue(field) : (nestedValue as FieldValue),
        }
      })
      .filter((v) => v.value !== undefined && v.value !== null && v.value !== '')
  }

  const getStateWithNested = () => {
    if (!getState()) return getState()

    return valueRef.current.map((field) => ({
      ...field,
      value: getItemStateValue(field),
    }))
  }

  const handleSort = useCallback(
    (items: ListFieldValues) => {
      if (sharedModules.length) {
        const next = getContentModuleOrder(
          items,
          lockedModules.map((item) => item.uid)
        )
        if (!next) return
        const updated = next.map((item) => ({ ...item, value: getItemStateValue(item) }))
        valueRef.current = updated
        onValueChange(updated)
        templateOrder?.onOrderChange(
          items.filter(isLocked).map((item) => item.uid.slice('template:'.length)),
          updated
        )
        return
      }
      // Reorder only — keep existing value refs so we don't walk every nested
      // module form via getState() just to change order.
      const next = items.map((item) => ({
        ...item,
        value: item.value,
      }))
      valueRef.current = next
      onValueChange(next)
    },
    [onValueChange, sharedModules, lockedModules, templateOrder, isLocked, getItemStateValue]
  )

  useEffect(() => {
    let commitTimer = 0

    const onReorder = (event: Event) => {
      const detail = (event as CustomEvent<ReorderModulesDetail>).detail
      if (!detail || detail.fieldId !== id) return

      if (sharedModules.length) {
        const byUid = new Map(listItems.map((item) => [item.uid, item]))
        const next = detail.orderedUids
          .map((uid) => byUid.get(uid))
          .filter((item): item is ListFieldValues[number] => item !== undefined)
        if (next.length === listItems.length) handleSort(next)
        return
      }

      const byUid = new Map(valueRef.current.map((item) => [item.uid, item]))
      const next = detail.orderedUids
        .map((uid) => byUid.get(uid))
        .filter((item): item is ListFieldValues[number] => Boolean(item))

      if (next.length !== valueRef.current.length) return

      const orderChanged = next.some((item, index) => item.uid !== valueRef.current[index]?.uid)
      if (!orderChanged) return

      // 1) Mutate ref + DOM immediately (no React render).
      valueRef.current = next
      const first = captureModuleCardPositions(document, id)
      const moved = reorderModuleCardElements(id, detail.orderedUids)

      // 2) Animate the already-moved DOM.
      if (moved) {
        playModuleCardFlip(first, document, id)
      }

      // 3) Commit React state after the flip so reconciliation doesn't interrupt it.
      window.clearTimeout(commitTimer)
      commitTimer = window.setTimeout(() => {
        onValueChange(next)
      }, MODULE_REORDER_FLIP_MS)
    }

    window.addEventListener(REORDER_MODULES_EVENT, onReorder)
    return () => {
      window.clearTimeout(commitTimer)
      window.removeEventListener(REORDER_MODULES_EVENT, onReorder)
    }
  }, [id, onValueChange, sharedModules, handleSort, listItems])

  const handleDelete = useCallback(
    (uid: string) => {
      const next = getCurrentListState().filter((item) => item.uid !== uid)
      valueRef.current = next
      onValueChange(next)
      delete refs.current[uid]
    },
    [getCurrentListState, onValueChange]
  )

  const moveToTemplate = (uid: string, destination: VisualModuleGroup) => {
    const module = getCurrentListState().find((item) => item.uid === uid)
    if (
      !module ||
      visualScope.source !== 'content' ||
      visualScope.parentId ||
      destination.source !== 'template' ||
      destination.parentId ||
      !destination.fieldNames?.includes(module.name)
    )
      return
    const nextUid = crypto.randomUUID()
    const mixed = listItems.map((item) => ({ ...item, value: getItemStateValue(item) }))
    const plan = getTemplatePromotionOrder(
      mixed,
      uid,
      lockedModules.map((item) => item.uid),
      nextUid
    )
    if (!plan) return
    const transferred = { ...module, uid: nextUid }
    delete transferred.templateBefore
    if (!destination.insert?.(transferred, plan.beforeKey)) return
    valueRef.current = plan.content
    onValueChange(plan.content)
    templateOrder?.onOrderChange(plan.order, plan.content)
    delete refs.current[uid]
  }

  const handleAddItem = useCallback(
    (fieldName: string, initialValue?: FieldValue) => {
      const uid = crypto.randomUUID()
      setAddedModuleUid(uid)
      onValueChange([
        ...getCurrentListState(),
        {
          name: fieldName,
          value: initialValue as FieldValue,
          uid,
        },
      ])
    },
    [getCurrentListState, onValueChange]
  )

  const handleSaveModule = useCallback(
    async (item: ListFieldValues[number], title: string) => {
      const fieldConfig = props.fields.find((field) => field.name === item.name)
      const relationField = fieldConfig ? getRelationField(fieldConfig.field) : undefined

      if (!relationField) {
        toast.error(t('modules.onlyRelationCanSave'))
        return
      }

      if (!canSaveAsGlobalModule(relationField.contentType)) {
        toast.error(t('modules.cannotSaveGlobally'))
        return
      }

      const createPermissions = getCreatePermissions(relationField.contentType)

      if (!canUsePermissions(createPermissions, hasAnyPermission)) {
        toast.error(t('modules.noPermissionSaveGlobally'))
        return
      }

      const currentValue =
        (refs.current[item.uid]?.getValue() as FieldValue | undefined) ?? getItemFallbackValue(item)

      if (hasNestedError(currentValue)) {
        toast.error(t('modules.fixBeforeSaving'))
        return
      }

      if (isRelationExistingValue(currentValue)) {
        toast.info(t('modules.alreadySaved'))
        return
      }

      if (!isRelationNewValue(currentValue) || !isRecord(currentValue.data)) {
        toast.error(t('modules.cannotSaveYet'))
        return
      }

      setSavingUid(item.uid)

      try {
        const created = await createModule({
          contentType: relationField.contentType.name,
          data: currentValue.data,
        })
        const createdId = getCreatedId(created)

        if (!createdId) {
          toast.error(t('modules.createdNoId'))
          return
        }

        const createdRecord = created as Record<string, unknown> & {
          _id: string
        }
        const existingValue: RelationExistingValue = {
          type: 'existing',
          _id: createdId,
          contentType: relationField.contentType.name,
        }

        onValueChange(
          getCurrentListState().map((currentItem) =>
            currentItem.uid === item.uid
              ? {
                  ...currentItem,
                  value: existingValue as FieldValue,
                }
              : currentItem
          )
        )

        queryClient.setQueriesData<ManagerListData>(
          {
            predicate: (query) =>
              isManagerListQueryForContentType(query.queryKey, relationField.contentType.name),
          },
          appendCreatedModuleToListData(createdRecord)
        )

        await queryClient.invalidateQueries({
          predicate: (query) =>
            isManagerListQueryForContentType(query.queryKey, relationField.contentType.name),
        })

        toast.success(t('modules.saved', { title }))
      } catch (error) {
        toast.error(getActionErrorMessage(error, t('modules.couldNotSave')))
      } finally {
        setSavingUid(null)
      }
    },
    [
      createModule,
      getCurrentListState,
      getItemFallbackValue,
      hasAnyPermission,
      onValueChange,
      props.fields,
      queryClient,
    ]
  )

  const handleUnlinkModule = useCallback(
    async (item: ListFieldValues[number], title: string) => {
      const fieldConfig = props.fields.find((field) => field.name === item.name)
      const relationField = fieldConfig ? getRelationField(fieldConfig.field) : undefined

      if (!relationField) {
        toast.error(t('modules.onlyRelationCanUnlink'))
        return
      }

      const currentValue =
        (refs.current[item.uid]?.getValue() as FieldValue | undefined) ?? getItemFallbackValue(item)

      if (!isRelationExistingValue(currentValue)) {
        toast.info(t('modules.alreadyLocal'))
        return
      }

      setUnlinkingUid(item.uid)

      try {
        const document = await managerClient.request('manager.get', {
          contentType: relationField.contentType.name,
          id: currentValue._id,
        })
        const data = isRecord(document)
          ? copyDocumentAsNewModuleData(document, relationField.contentType.name)
          : { _type: relationField.contentType.name }
        const newValue: RelationNewValue = {
          type: 'new',
          data,
        }

        delete refs.current[item.uid]

        onValueChange(
          getCurrentListState().map((currentItem) =>
            currentItem.uid === item.uid
              ? {
                  ...currentItem,
                  value: newValue as FieldValue,
                }
              : currentItem
          )
        )

        toast.success(t('modules.unlinked', { title }))
      } catch (error) {
        toast.error(getActionErrorMessage(error, t('modules.couldNotUnlink')))
      } finally {
        setUnlinkingUid(null)
      }
    },
    [getCurrentListState, getItemFallbackValue, managerClient, onValueChange, props.fields]
  )

  const handleVisibilityChange = useCallback(
    (uid: string, condition?: IteratorItemVisibilityCondition) => {
      onValueChange(
        getCurrentListState().map((item) =>
          item.uid === uid
            ? {
                ...item,
                visibleWhen: condition,
              }
            : item
        )
      )
    },
    [getCurrentListState, onValueChange]
  )

  useEffect(() => {
    onValueChange(
      valueRef.current.map((item) => ({
        ...item,
        value: getItemStateValue(item),
      }))
    )
  }, [language.code])

  const visibilityItem = visibilityUid
    ? listItems.find((item) => item.uid === visibilityUid)
    : undefined
  const visibilityField = visibilityItem
    ? props.fields.find((field) => field.name === visibilityItem.name)
    : undefined
  const visibilityModuleTitle = visibilityField
    ? t(getIteratorModuleDisplay(visibilityField).title)
    : visibilityItem
      ? t(visibilityItem.name)
      : undefined

  const visualItems: VisualModuleItem[] = listItems.flatMap((item) => {
    const config = props.fields.find((field) => field.name === item.name)
    if (!config) return []
    const liveValue = (refs.current[item.uid]?.getState() as FieldValue | undefined) ?? item.value
    return [
      {
        id: `${id}.${item.uid}`,
        uid: item.uid,
        fieldName: item.name,
        typeTitle: t(getIteratorModuleDisplay(config).title),
        title: resolveModuleItemTitle({
          typeTitle: t(getIteratorModuleDisplay(config).title),
          distinguishingLabel: getModuleDistinguishingLabel(
            config.field,
            liveValue,
            getTranslation
          ),
        }),
        moduleId: getModuleId(item),
        shared: isRelationExistingValue(item.value),
        templateAlias: isLocked(item),
        templateKey: isLocked(item)
          ? item.uid.slice('template:'.length)
          : visualScope.source === 'template'
            ? item.uid
            : undefined,
        hidden: !isIteratorItemVisible(item, conditionFieldState?.fieldState ?? {}),
      },
    ]
  })
  const visualSignature = JSON.stringify(visualItems)
  const addLabel = visualScope.parentId
    ? `${t('common.add')} ${
        props.fields[0] && (props.config.ui !== 'Iterator' || props.fields.length === 1)
          ? t(getIteratorModuleDisplay(props.fields[0]).title)
          : t('common.item')
      }`
    : t('modules.addModule')
  const visualHandlers = useRef({
    handleSort,
    listItems,
    handleAddItem,
    handleDelete,
    getCurrentListState,
    moveToTemplate,
    onValueChange,
    fields: props.fields,
  })
  visualHandlers.current = {
    handleSort,
    listItems,
    handleAddItem,
    handleDelete,
    getCurrentListState,
    moveToTemplate,
    onValueChange,
    fields: props.fields,
  }
  useEffect(() => {
    if (!visualRegistry) return
    visualRegistry.register({
      id,
      source: visualScope.source,
      parentId: visualScope.parentId,
      addLabel,
      items: JSON.parse(visualSignature) as VisualModuleItem[],
      fieldNames: props.fields.map((field) => field.name),
      fields: props.fields,
      getModules: () => visualHandlers.current.getCurrentListState(),
      remove: (uid) => visualHandlers.current.handleDelete(uid),
      moveToTemplate: (uid, destination) => visualHandlers.current.moveToTemplate(uid, destination),
      insert: (module, beforeKey) => {
        const current = visualHandlers.current
        if (!current.fields.some((field) => field.name === module.name)) return false
        const modules = current.getCurrentListState()
        if (modules.some((item) => item.uid === module.uid)) return false
        const beforeIndex =
          beforeKey === undefined
            ? -1
            : modules.findIndex((item, index) => getTemplateModuleKey(item, index) === beforeKey)
        const next = [...modules]
        next.splice(
          beforeIndex < 0 ? next.length : beforeIndex,
          0,
          module as ListFieldValues[number]
        )
        valueRef.current = next
        current.onValueChange(next)
        setAddedModuleUid(module.uid)
        return true
      },
      add: () => {
        const trigger = pickerTrigger.current?.querySelector<HTMLButtonElement>('button')
        if (trigger) trigger.click()
        else {
          const first = visualHandlers.current.fields[0]
          if (first) visualHandlers.current.handleAddItem(first.name)
        }
      },
      reorder: (uids) => {
        const current = visualHandlers.current
        const byUid = new Map(current.listItems.map((item) => [item.uid, item]))
        const next = uids
          .map((uid) => byUid.get(uid))
          .filter((item): item is ListFieldValues[number] => Boolean(item))
        if (next.length === current.listItems.length) current.handleSort(next)
      },
    })
  }, [visualRegistry, id, visualScope.source, visualScope.parentId, visualSignature, addLabel])
  useEffect(() => () => visualRegistry?.unregister(id), [visualRegistry, id])

  return (
    <Sortable value={listItems} onValueChange={handleSort} getItemValue={(item) => item.uid}>
      <FieldWrapper
        id={id}
        errors={errors}
        getValue={getValueWithNested}
        getState={getStateWithNested}
        ref={ref}
      >
        {props.config.ui !== 'Iterator' ? (
          <AddListButtons fields={props.fields} onAdd={handleAddItem} />
        ) : null}
        {visualRegistry && visualScope.parentId ? (
          <div className="mt-3 grid gap-2">
            {visualItems.map((item) => (
              <VisualModuleLink key={item.id} item={item} />
            ))}
          </div>
        ) : null}
        {listItems.length > 0 && (
          <SortableContent className="max-h-full">
            <div className="flex flex-col gap-4">
              {listItems.map((item, i) => {
                const fieldConfig = props.fields.find((f) => f.name === item.name)
                if (!fieldConfig) {
                  return null
                }

                const noModulesToRender = isApiOnlyNewRelationField(fieldConfig.field)

                const FieldComponent = fieldsMap[fieldConfig.field.config.type]
                const relationField = getRelationField(fieldConfig.field)
                const relationValue = isRelationValue(item.value) ? item.value : undefined
                const isSavedModule = isRelationExistingValue(relationValue)
                const createPermissions = relationField
                  ? getCreatePermissions(relationField.contentType)
                  : []
                const canSaveGlobal = relationField
                  ? canSaveAsGlobalModule(relationField.contentType) &&
                    canUsePermissions(createPermissions, hasAnyPermission)
                  : false
                const moduleId = getModuleId(item)
                const moduleDisplay = getIteratorModuleDisplay(fieldConfig)
                const ModuleIcon = moduleDisplay.icon ?? Box
                const typeTitle = t(moduleDisplay.title)
                const liveValue =
                  (refs.current[item.uid]?.getState() as FieldValue | undefined) ?? item.value
                const distinguishingLabel = getModuleDistinguishingLabel(
                  fieldConfig.field,
                  liveValue,
                  getTranslation
                )
                const moduleTitle = resolveModuleItemTitle({
                  typeTitle,
                  distinguishingLabel,
                })
                const fieldKey = `${item.uid}:${relationValue?.type ?? 'empty'}`
                const isVisibleForCurrentDocument = isIteratorItemVisible(
                  item,
                  conditionFieldState?.fieldState ?? {}
                )
                const showIteratorChrome = props.config.ui === 'Iterator'

                if (isLocked(item)) {
                  return (
                    <VisualModule
                      key={item.uid}
                      id={`${id}.${item.uid}`}
                      enabled={Boolean(visualRegistry)}
                    >
                      <SortableItem value={item.uid} asChild>
                        <Card
                          className="w-full py-3"
                          tabIndex={-1}
                          data-rakun-manager-list-field-id={id}
                          data-rakun-manager-list-item-uid={item.uid}
                          data-rakun-manager-module-item=""
                          data-rakun-manager-module-locked=""
                          data-rakun-manager-module-navigation-id={`${id}.${item.uid}`}
                          data-rakun-manager-module-title={moduleTitle}
                        >
                          <CardHeader className="flex flex-row items-center gap-2">
                            <SortableItemHandle asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="size-8 shrink-0"
                                aria-label={t('modules.reorder')}
                              >
                                <GripVertical className="size-4" />
                              </Button>
                            </SortableItemHandle>
                            <Lock
                              className="size-4 text-muted-foreground"
                              aria-label={t('modules.templateLocked')}
                            />
                            <CardTitle
                              hidden={Boolean(visualRegistry)}
                              className="min-w-0 flex-1 truncate"
                            >
                              {moduleTitle}
                            </CardTitle>
                            <Badge variant="secondary">{t('contentEdit.tabTemplate')}</Badge>
                          </CardHeader>
                        </Card>
                      </SortableItem>
                    </VisualModule>
                  )
                }

                return (
                  <VisualModule
                    key={item.uid}
                    id={`${id}.${item.uid}`}
                    enabled={Boolean(visualRegistry)}
                  >
                    <SortableItem value={item.uid} asChild>
                      <div
                        tabIndex={-1}
                        className="flex gap-2"
                        data-rakun-manager-field-id={id}
                        data-rakun-manager-list-field-id={id}
                        data-rakun-manager-list-item-uid={item.uid}
                        data-rakun-manager-module-id={moduleId}
                        data-rakun-manager-module-index={i}
                        data-rakun-manager-module-item=""
                        data-rakun-manager-module-navigation-id={`${id}.${item.uid}`}
                        data-rakun-manager-module-title={moduleTitle}
                      >
                        <Collapsible
                          defaultOpen={!noModulesToRender}
                          {...(visualRegistry ? { open: true } : {})}
                          className="group/module w-full"
                        >
                          <Card
                            className={cn(
                              'w-full',
                              'group-data-[state=closed]/module:gap-0 group-data-[state=closed]/module:py-2',
                              item.visibleWhen &&
                                !isVisibleForCurrentDocument &&
                                'border-dashed opacity-70'
                            )}
                          >
                            <CardHeader
                              hidden={Boolean(visualRegistry) && !item.visibleWhen}
                              className="gap-3 group-data-[state=closed]/module:gap-0"
                            >
                              <ModuleCardTrigger
                                visual={Boolean(visualRegistry)}
                                disabled={noModulesToRender}
                              >
                                <div
                                  className="flex min-w-0 cursor-pointer flex-col gap-3"
                                  data-rakun-manager-module-trigger=""
                                >
                                  <CardTitle
                                    hidden={Boolean(visualRegistry)}
                                    className="flex min-w-0 items-center gap-2"
                                  >
                                    <SortableItemHandle asChild>
                                      <Button
                                        variant="ghost"
                                        size="icon"
                                        className="size-8 shrink-0"
                                        aria-label={t('modules.reorder')}
                                      >
                                        <GripVertical className="h-4 w-4" />
                                      </Button>
                                    </SortableItemHandle>
                                    <VisualModuleHeaderSlot id={`${id}.${item.uid}`} slot="icon">
                                      <ModuleIcon
                                        aria-hidden
                                        className="size-4 shrink-0 text-muted-foreground"
                                      />
                                    </VisualModuleHeaderSlot>
                                    <div className="min-w-0 flex-1">
                                      <span
                                        className="block truncate"
                                        data-rakun-manager-module-title-text=""
                                      >
                                        {moduleTitle}
                                      </span>
                                      {distinguishingLabel && distinguishingLabel !== typeTitle ? (
                                        <span className="mt-1 block truncate text-xs font-normal text-muted-foreground">
                                          {typeTitle}
                                        </span>
                                      ) : null}
                                    </div>
                                    {!noModulesToRender ? (
                                      <Button
                                        variant="ghost"
                                        size="icon"
                                        className="size-8 shrink-0"
                                        asChild
                                      >
                                        <div>
                                          <ChevronsUpDown />
                                          <span className="sr-only">{t('common.toggle')}</span>
                                        </div>
                                      </Button>
                                    ) : null}
                                    <VisualModuleHeaderSlot id={`${id}.${item.uid}`} slot="actions">
                                      <DropdownMenu>
                                        <DropdownMenuTrigger asChild>
                                          <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            className="size-8 shrink-0"
                                            aria-label={t('contentEdit.moreActions')}
                                            onClick={(event) => event.stopPropagation()}
                                          >
                                            <MoreVertical />
                                          </Button>
                                        </DropdownMenuTrigger>
                                        <DropdownMenuContent
                                          align="end"
                                          className="min-w-52"
                                          onClick={(event) => event.stopPropagation()}
                                        >
                                          {showIteratorChrome ? (
                                            <DropdownMenuItem
                                              onSelect={() => setVisibilityUid(item.uid)}
                                            >
                                              <Eye />
                                              {t('modules.moduleVisibility')}
                                            </DropdownMenuItem>
                                          ) : null}
                                          {showIteratorChrome && !isSavedModule && canSaveGlobal ? (
                                            <DropdownMenuItem
                                              disabled={savingUid === item.uid}
                                              onSelect={() =>
                                                void handleSaveModule(item, moduleTitle)
                                              }
                                            >
                                              <Save />
                                              {t('modules.saveModule', { title: moduleTitle })}
                                            </DropdownMenuItem>
                                          ) : null}
                                          {showIteratorChrome && isSavedModule ? (
                                            <DropdownMenuItem
                                              disabled={unlinkingUid === item.uid}
                                              onSelect={() =>
                                                void handleUnlinkModule(item, moduleTitle)
                                              }
                                            >
                                              <Unlink />
                                              {t('modules.unlinkModule', { title: moduleTitle })}
                                            </DropdownMenuItem>
                                          ) : null}
                                          {showIteratorChrome ? <DropdownMenuSeparator /> : null}
                                          <DropdownMenuItem
                                            variant="destructive"
                                            onSelect={() => handleDelete(item.uid)}
                                          >
                                            <Trash />
                                            {t('common.delete')}
                                          </DropdownMenuItem>
                                        </DropdownMenuContent>
                                      </DropdownMenu>
                                    </VisualModuleHeaderSlot>
                                  </CardTitle>
                                  {item.visibleWhen ? (
                                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                                      <Badge variant="outline" className="max-w-full shrink">
                                        <span className="truncate">
                                          {isVisibleForCurrentDocument
                                            ? t('modules.conditional')
                                            : t('modules.hiddenForDocument', {
                                                contentType:
                                                  props.parentContentType?.name ??
                                                  t('modules.documentFallback'),
                                              })}
                                        </span>
                                      </Badge>
                                    </div>
                                  ) : null}
                                </div>
                              </ModuleCardTrigger>
                            </CardHeader>
                            {!noModulesToRender ? (
                              <CollapsibleContent forceMount className="data-[state=closed]:hidden">
                                <CardContent className="grid gap-4">
                                  {isSavedModule ? (
                                    <Badge variant="secondary" className="w-fit max-w-full">
                                      <span className="truncate">{t('common.global')}</span>
                                    </Badge>
                                  ) : null}
                                  <FieldComponent
                                    key={fieldKey}
                                    id={`${id}.${item.uid}.${fieldConfig.name}`}
                                    ref={setRef(item.uid)}
                                    collapsible
                                    defaultData={item.value}
                                    parentContentType={props.parentContentType}
                                    {...fieldConfig.field}
                                  />
                                  {visualRegistry && isSavedModule && relationField && moduleId ? (
                                    <SelectedSharedModuleEditor
                                      moduleItemId={`${id}.${item.uid}`}
                                      contentTypeName={relationField.contentType.name}
                                      documentId={moduleId}
                                    />
                                  ) : null}
                                </CardContent>
                              </CollapsibleContent>
                            ) : null}
                          </Card>
                        </Collapsible>
                      </div>
                    </SortableItem>
                  </VisualModule>
                )
              })}
            </div>
          </SortableContent>
        )}
        {props.config.ui === 'Iterator' ? (
          <div ref={pickerTrigger}>
            <IteratorModulePickerDialog
              fields={props.fields}
              onAdd={handleAddItem}
              sharedTemplate={
                visualRegistry &&
                visualScope.source === 'content' &&
                !visualScope.parentId &&
                visualSurface?.canUpdateTemplate &&
                templateGroup?.fields &&
                templateGroup.insert
                  ? {
                      fields: templateGroup.fields,
                      onAdd: (name, value) =>
                        templateGroup.insert?.({ name, value, uid: crypto.randomUUID() }) ?? false,
                    }
                  : undefined
              }
            />
          </div>
        ) : null}
        <IteratorVisibilityDialog
          open={visibilityItem !== undefined}
          condition={visibilityItem?.visibleWhen}
          contentType={props.parentContentType}
          moduleTitle={visibilityModuleTitle ?? t('modules.fallbackTitle')}
          onOpenChange={(open) => {
            if (!open) setVisibilityUid(null)
          }}
          onSave={(condition) => {
            if (visibilityItem) {
              handleVisibilityChange(visibilityItem.uid, condition)
            }
          }}
        />
      </FieldWrapper>
    </Sortable>
  )
}

export default ListUI
