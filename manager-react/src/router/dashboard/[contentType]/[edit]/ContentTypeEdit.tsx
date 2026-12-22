'use client'

import { FieldAccessibilityContext } from '@/components/field-accessibility'

import { CircleHelp, ChevronsUpDown, Languages } from 'lucide-react'
import { forwardRef, useCallback, useImperativeHandle, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { DynamicDocumentBindings, EncodedContentType } from '@rakun-kit/core/client'
import { ITERATOR_FIELD_NAME, TEMPLATE_ORDER_FIELD_NAME } from '@rakun-kit/core/client'
import { TemplateOrderContext } from './_fields/ListField/templateModules'
import { EncodedFieldUnknown, FieldType } from '@rakun-kit/core/client'
import { EncodedRelationField } from '@rakun-kit/core/client'

import BooleanField from './_fields/BooleanField'
import ContentReferenceField from './_fields/ContentReferenceField'
import DateField from './_fields/Date'
import FileField from './_fields/FileField'
import LinkField from './_fields/LinkField'
import TitleField from './_fields/TitleField'
import ListField from './_fields/ListField'
import MenuField from './_fields/MenuField'
import NumberField from './_fields/NumberField'
import RelationField from './_fields/RelationField'
import StringField from './_fields/StringField'
import SelectField from './_fields/Select'
import { FieldValue } from './_fields/shared'
import { FieldTypeIcon } from './_fields/shared/FieldTypeIcon'
import { evaluateFieldCondition } from './_fields/shared/condition'
import {
  ConditionFieldStateProvider,
  mergeConditionFieldState,
} from './_fields/shared/condition-state'
import { resolveCollaborativeRootFieldState } from './_fields/shared/collaborative-field-state'
import { errorStyle } from './edit.styles'

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { translateFieldLabel, useTranslations } from '@/i18n'
import { cn } from '@/lib/utils'
import { useEditErrorStore } from '@/hooks/app-store'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Button } from '@/components/ui/button'
import { deepEqual } from '@/helpers/deepEqual'
import { useManagerQuery } from '@/client/react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  DynamicDataControl,
  isDynamicFallbackRequired,
  isDynamicFieldEnabled,
  isMappableDynamicListField,
} from './_fields/DynamicDataControl'
import { useManagerPlugins, type ManagerFieldEditorRef } from '@/plugins'
import MissingUI from './_fields/Missing'
import { getInitialSeoBindings } from './_fields/seoBindings'
import { useContentCollaboration } from '@/collaboration/ContentCollaborationProvider'

const REQUIRED_MARK = '*'

const defaultDataExtractor = (fieldName: string, defaultData?: Record<string, FieldValue>) => {
  if (!defaultData) {
    return undefined
  }

  return defaultData[fieldName]
}

type FieldComponentProps = EncodedFieldUnknown & {
  id: string
  defaultData?: FieldValue
  dynamicFallbackPlaceholder?: string
  ref: React.Ref<FieldRef>
  collapsible?: boolean
  parentContentType?: EncodedContentType
  initializeSeoBindings?: boolean
}

type FieldComponent = (config: FieldComponentProps) => React.ReactElement

const HiddenField: FieldComponent = () => <></>

const FieldMetaIcon = ({ label, children }: { label: string; children: ReactNode }) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <span
        role="img"
        aria-label={label}
        className="inline-flex size-4 shrink-0 items-center justify-center rounded-sm text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        tabIndex={0}
      >
        {children}
      </span>
    </TooltipTrigger>
    <TooltipContent side="top" sideOffset={6}>
      {label}
    </TooltipContent>
  </Tooltip>
)

const FieldHelp = ({ help }: { help?: string }) => {
  const t = useTranslations()

  if (!help) return null

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={t('contentEdit.fieldHelp')}
          className="manager-field-action inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <CircleHelp className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96 max-w-[calc(100vw-2rem)] space-y-2">
        <p className="text-sm font-medium">{t('contentEdit.fieldHelp')}</p>
        <p className="whitespace-pre-line text-sm leading-6 text-muted-foreground">{t(help)}</p>
      </PopoverContent>
    </Popover>
  )
}

const FieldLabel = ({
  field,
  fieldName,
  labelId,
  isRequired,
  className,
}: {
  field: EncodedFieldUnknown
  fieldName: string
  labelId?: string
  isRequired?: boolean
  className?: string
}) => {
  const t = useTranslations()
  const label = translateFieldLabel(t, fieldName)
  return (
    <span
      id={labelId}
      className={cn(
        'rakun-manager-preview-field-label flex min-w-0 items-center gap-1 text-sm font-medium leading-5',
        className
      )}
    >
      <FieldTypeIcon field={field} />
      <span className="truncate">{label}</span>
      {isRequired ? (
        <span
          aria-label={t('contentEdit.requiredField')}
          className="shrink-0 text-2xl font-bold leading-none text-destructive"
          title={t('contentEdit.requiredField')}
        >
          {REQUIRED_MARK}
        </span>
      ) : null}
    </span>
  )
}

const FieldTags = ({
  isTranslatable,
  children,
  className,
}: {
  isTranslatable?: boolean
  children?: ReactNode
  className?: string
}) => {
  const t = useTranslations()
  return (
    <div className={cn('flex min-w-0 items-center gap-2', className)}>
      {children}
      {isTranslatable ? (
        <FieldMetaIcon label={t('contentEdit.translatableField')}>
          <Languages aria-hidden="true" size={16} />
        </FieldMetaIcon>
      ) : null}
    </div>
  )
}

export const fieldsMap = {
  String: StringField,
  Relation: RelationField,
  Number: NumberField,
  Boolean: BooleanField,
  List: ListField,
  Link: LinkField,
  Title: TitleField,
  Menu: MenuField,
  Date: DateField,
  Select: SelectField,
  File: FileField,
  ContentReference: ContentReferenceField,
  Breadcrums: HiddenField,
} as {
  [key in FieldType]: FieldComponent
}

export function useArrayRefs<T>() {
  const refs = useRef<Array<T | null>>([])
  const setters = useRef<Array<((el: T | null) => void) | undefined>>([])

  const setRef = (index: number) => {
    const cached = setters.current[index]
    if (cached) return cached

    const setter = (el: T | null) => {
      refs.current[index] = el
    }
    setters.current[index] = setter
    return setter
  }

  return { refs, setRef }
}

export type FieldRef = ManagerFieldEditorRef

const hasNestedError = (value: unknown): boolean => {
  if (!value || typeof value !== 'object') return false
  if ('_error' in value) return true
  if (Array.isArray(value)) return value.some(hasNestedError)
  return Object.values(value).some(hasNestedError)
}

const getFieldDescription = (fieldValue: EncodedFieldUnknown) =>
  typeof fieldValue.description === 'string' && fieldValue.description.trim().length > 0
    ? fieldValue.description
    : undefined

const getDefaultBindings = (
  defaultData?: Record<string, FieldValue>
): DynamicDocumentBindings | undefined =>
  defaultData && '_bindings' in defaultData
    ? (defaultData._bindings as DynamicDocumentBindings)
    : undefined

const cleanBindings = (
  bindings: DynamicDocumentBindings | undefined
): DynamicDocumentBindings | undefined => {
  if (!bindings) return undefined

  const fields =
    bindings.fields &&
    typeof bindings.fields === 'object' &&
    Object.keys(bindings.fields).length > 0
      ? bindings.fields
      : undefined
  const lists =
    bindings.lists && typeof bindings.lists === 'object' && Object.keys(bindings.lists).length > 0
      ? bindings.lists
      : undefined

  return fields || lists ? { fields, lists } : undefined
}

const ContentTypeEdit = forwardRef<
  FieldRef,
  {
    contentType: EncodedContentType
    id: string
    defaultData?: { [key: string]: FieldValue }
    parentContentType?: EncodedContentType
    initializeSeoBindings?: boolean
    collapsible?: boolean
    hideTitle?: boolean
    collaborative?: boolean
  }
>((props, ref) => {
  const t = useTranslations()
  const { contentType, id, collapsible, hideTitle } = props
  const dynamicSourceContentType = props.parentContentType ?? contentType
  const pluginRegistry = useManagerPlugins()
  const collaboration = useContentCollaboration()
  const { data: contentTypesData } = useManagerQuery({
    name: 'manager.contentTypes',
    input: undefined,
  })

  const supportsTemplateOrder = Boolean(
    contentType.hasTemplate && contentType.fields[ITERATOR_FIELD_NAME]
  )
  const defaultOrder = props.defaultData?.[TEMPLATE_ORDER_FIELD_NAME]
  const [templateOrder, setTemplateOrder] = useState<string[]>(() =>
    Array.isArray(defaultOrder)
      ? defaultOrder.filter((key): key is string => typeof key === 'string')
      : []
  )
  const templateOrderRef = useRef(templateOrder)
  const onTemplateOrderChange = useCallback(
    (order: string[], modules: FieldValue) => {
      templateOrderRef.current = order
      setTemplateOrder(order)
      if (props.collaborative && collaboration) {
        collaboration.setFieldState(`${id}.${ITERATOR_FIELD_NAME}`, modules)
        collaboration.setFieldState(`${id}.${TEMPLATE_ORDER_FIELD_NAME}`, order)
      }
    },
    [collaboration, id, props.collaborative]
  )
  const templateOrderContext = useMemo(
    () =>
      supportsTemplateOrder
        ? {
            order: templateOrder,
            onOrderChange: onTemplateOrderChange,
          }
        : undefined,
    [supportsTemplateOrder, templateOrder, onTemplateOrderChange]
  )

  const { refs, setRef } = useArrayRefs<FieldRef>()
  const errors = useEditErrorStore((state) => state.errors)
  const addError = useEditErrorStore((state) => state.addError)
  const removeRelatedErrors = useEditErrorStore((state) => state.removeRelatedErrors)
  const formStateInitialValue = useMemo(
    () =>
      Object.fromEntries(
        Object.keys(contentType.fields).map((fieldName) => [
          fieldName,
          defaultDataExtractor(fieldName, props.defaultData),
        ])
      ) as Record<string, unknown>,
    [contentType.fields, props.defaultData]
  )
  const [formState, setFormState] = useState(formStateInitialValue)
  const conditionFieldState = useMemo(
    () =>
      mergeConditionFieldState(props.defaultData as Record<string, unknown> | undefined, formState),
    [formState, props.defaultData]
  )
  const [dynamicBindings, setDynamicBindings] = useState<DynamicDocumentBindings | undefined>(
    () =>
      getDefaultBindings(props.defaultData) ??
      (props.initializeSeoBindings
        ? getInitialSeoBindings({ contentType, parentContentType: props.parentContentType })
        : undefined)
  )
  const [dynamicEditorOpen, setDynamicEditorOpen] = useState<string | null>(null)
  const allItems = useMemo(
    () =>
      Object.entries(contentType.fields).filter(
        ([_, fieldValue]) => !(fieldValue.visibility === 'api')
      ),
    [contentType.fields]
  )
  const visibleItems = useMemo(
    () =>
      allItems.filter(([, fieldValue]) => evaluateFieldCondition(fieldValue.condition, formState)),
    [allItems, formState]
  )
  const visibleFieldNames = useMemo(
    () => new Set(visibleItems.map(([fieldName]) => fieldName)),
    [visibleItems]
  )
  const fieldIndexByName = useMemo(
    () => new Map(allItems.map(([fieldName], index) => [fieldName, index] as const)),
    [allItems]
  )
  const handleFieldStateChange = useCallback(
    (fieldId: string, state: unknown) => {
      const resolved = resolveCollaborativeRootFieldState({
        fieldId,
        readRootFieldState: (fieldName) => {
          const index = fieldIndexByName.get(fieldName)
          return index === undefined ? undefined : refs.current[index]?.getState()
        },
        rootId: id,
        state,
      })
      if (!resolved) return

      setFormState((previous) => {
        if (deepEqual(previous[resolved.fieldName], resolved.state)) {
          return previous
        }

        return {
          ...previous,
          [resolved.fieldName]: resolved.state,
        }
      })
    },
    [fieldIndexByName, id, refs]
  )

  useImperativeHandle(
    ref,
    (): FieldRef => ({
      getValue: () => {
        const values = Object.fromEntries(
          allItems.map(([fieldName], i) => {
            if (!visibleFieldNames.has(fieldName)) {
              return [fieldName, null]
            }

            return [fieldName, refs.current[i]?.getValue()]
          })
        )

        if (Object.values(values).some(hasNestedError)) {
          const _error = t('contentEdit.fixFixErrors')
          addError(id, _error)
          return { _error }
        }

        const bindings = cleanBindings(dynamicBindings)

        return {
          ...values,
          ...(supportsTemplateOrder
            ? { [TEMPLATE_ORDER_FIELD_NAME]: templateOrderRef.current }
            : {}),
          ...(bindings ? { _bindings: bindings } : {}),
          _type: contentType.name,
        }
      },
      getState: () => {
        const states = Object.fromEntries(
          allItems.map(([fieldName], i) => {
            if (!visibleFieldNames.has(fieldName)) {
              return [fieldName, formState[fieldName]]
            }

            const fieldRef = refs.current[i]
            return [
              fieldName,
              fieldRef ? fieldRef.getState() : defaultDataExtractor(fieldName, props.defaultData),
            ]
          })
        )
        const bindings = cleanBindings(dynamicBindings)
        return {
          ...states,
          ...(supportsTemplateOrder
            ? { [TEMPLATE_ORDER_FIELD_NAME]: templateOrderRef.current }
            : {}),
          ...(bindings ? { _bindings: bindings } : {}),
        }
      },
    }),
    [
      addError,
      allItems,
      contentType.name,
      dynamicBindings,
      formState,
      id,
      props.defaultData,
      visibleFieldNames,
      supportsTemplateOrder,
    ]
  )

  return (
    <TemplateOrderContext.Provider value={templateOrderContext}>
      <ConditionFieldStateProvider
        fieldState={conditionFieldState}
        onFieldStateChange={handleFieldStateChange}
        collaborative={props.collaborative}
        collaborationRootId={id}
      >
        <div className="flex flex-1 flex-col gap-8 mx-auto w-full h-full">
          {allItems.map(([fieldName, fieldValue], i) => {
            const isVisible = visibleFieldNames.has(fieldName)
            const description = getFieldDescription(fieldValue)

            if (!isVisible) {
              return null
            }

            const error = errors.find((e) => e.id === id + '.' + fieldName)?.error
            const showDynamicData = isDynamicFieldEnabled(contentType, fieldValue)
            const customEditor = fieldValue.config.editor
            const FieldComponent = customEditor
              ? pluginRegistry.fieldEditors[customEditor]
              : (fieldsMap[fieldValue.config.type] as FieldComponent | undefined)
            const dynamicBinding = isMappableDynamicListField(fieldValue)
              ? fieldValue.config.capabilities.dynamic?.collection === 'homogeneous'
                ? (dynamicBindings?.lists?.[fieldName] ?? dynamicBindings?.fields?.[fieldName])
                : dynamicBindings?.lists?.[fieldName]
              : dynamicBindings?.fields?.[fieldName]
            const dynamicFallbackPlaceholder =
              showDynamicData && dynamicBinding ? t('contentEdit.fallbackValue') : undefined
            const fieldControl = FieldComponent ? (
              <FieldComponent
                id={id + '.' + fieldName}
                ref={setRef(i)}
                {...fieldValue}
                isRequired={isDynamicFallbackRequired(fieldValue, dynamicBinding)}
                defaultData={defaultDataExtractor(fieldName, props.defaultData)}
                dynamicFallbackPlaceholder={dynamicFallbackPlaceholder}
                parentContentType={dynamicSourceContentType}
                initializeSeoBindings={props.initializeSeoBindings}
              />
            ) : (
              <MissingUI field={fieldValue.config} />
            )
            const fieldLabelId = `${id}.${fieldName}-label`
            const descriptionId =
              description && !hideTitle ? `${id}.${fieldName}-description` : undefined
            const errorId = error ? `${id}.${fieldName}-error` : undefined
            const field = (
              <FieldAccessibilityContext.Provider
                value={{ labelId: fieldLabelId, descriptionId, errorId }}
              >
                {hideTitle && (
                  <span id={fieldLabelId} className="sr-only">
                    {translateFieldLabel(t, fieldName)}
                  </span>
                )}
                {fieldControl}
              </FieldAccessibilityContext.Provider>
            )
            const dynamicOpen = dynamicEditorOpen === fieldName
            const setDynamicOpen = (open: boolean) => setDynamicEditorOpen(open ? fieldName : null)
            const dynamicTrigger = showDynamicData ? (
              <DynamicDataControl
                contentType={contentType}
                documentContentType={dynamicSourceContentType}
                fieldName={fieldName}
                field={fieldValue}
                contentTypes={(contentTypesData ?? []) as EncodedContentType[]}
                bindings={dynamicBindings}
                onChange={(bindings) => {
                  setDynamicBindings(bindings)
                  if (props.collaborative) {
                    collaboration?.setFieldState(`${id}._bindings`, cleanBindings(bindings))
                  }
                  removeRelatedErrors(`${id}.${fieldName}`)
                }}
                open={dynamicOpen}
                onOpenChange={setDynamicOpen}
                mode="trigger"
              />
            ) : null
            const dynamicDialog = showDynamicData ? (
              <DynamicDataControl
                contentType={contentType}
                documentContentType={dynamicSourceContentType}
                fieldName={fieldName}
                field={fieldValue}
                contentTypes={(contentTypesData ?? []) as EncodedContentType[]}
                bindings={dynamicBindings}
                onChange={(bindings) => {
                  setDynamicBindings(bindings)
                  if (props.collaborative) {
                    collaboration?.setFieldState(`${id}._bindings`, cleanBindings(bindings))
                  }
                  removeRelatedErrors(`${id}.${fieldName}`)
                }}
                open={dynamicOpen}
                onOpenChange={setDynamicOpen}
                mode="dialog"
              />
            ) : null

            const canCollapse =
              fieldValue.config.ui === 'ContentType' &&
              (fieldValue as EncodedRelationField).only === 'new' &&
              collapsible

            if (canCollapse) {
              return (
                <Collapsible defaultOpen key={fieldName} className="group/relation">
                  <Card
                    data-rakun-manager-field-id={`${id}.${fieldName}`}
                    className={cn(
                      errorStyle({ error: !!error }),
                      'group-data-[state=closed]/relation:gap-0 group-data-[state=closed]/relation:py-2'
                    )}
                  >
                    <CardHeader className="gap-0">
                      <div className="flex min-w-0 flex-wrap items-center gap-3">
                        <CollapsibleTrigger asChild>
                          <button
                            type="button"
                            className="min-w-0 flex-[1_1_8rem] cursor-pointer text-left"
                          >
                            <CardTitle className="flex min-w-0 items-center gap-2">
                              <Button variant="ghost" size="icon" className="size-8" asChild>
                                <span>
                                  <ChevronsUpDown />
                                  <span className="sr-only">{t('common.toggle')}</span>
                                </span>
                              </Button>
                              <FieldLabel
                                field={fieldValue}
                                fieldName={fieldName}
                                labelId={fieldLabelId}
                                isRequired={fieldValue.isRequired}
                              />
                            </CardTitle>
                          </button>
                        </CollapsibleTrigger>
                        <FieldTags
                          isTranslatable={fieldValue.isTranslatable}
                          className="ml-auto max-w-full flex-none justify-end"
                        >
                          <FieldHelp help={fieldValue.help} />
                          {dynamicTrigger}
                        </FieldTags>
                      </div>
                      {dynamicDialog}
                    </CardHeader>
                    <CollapsibleContent forceMount className="data-[state=closed]:hidden">
                      <CardContent>
                        {description && (
                          <p id={descriptionId} className="mb-4 text-sm text-muted-foreground">
                            {t(description)}
                          </p>
                        )}
                        {field}
                      </CardContent>
                    </CollapsibleContent>
                  </Card>
                </Collapsible>
              )
            }

            return (
              <div key={fieldName} data-rakun-manager-field-id={`${id}.${fieldName}`}>
                {hideTitle ? null : (
                  <div className="mb-2 space-y-1">
                    <CardTitle className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 font-normal">
                      <FieldLabel
                        field={fieldValue}
                        fieldName={fieldName}
                        labelId={fieldLabelId}
                        isRequired={fieldValue.isRequired}
                        className="flex-[0_1_auto]"
                      />
                      <FieldTags
                        isTranslatable={fieldValue.isTranslatable}
                        className="ml-auto max-w-full flex-none justify-end"
                      >
                        <FieldHelp help={fieldValue.help} />
                        {dynamicTrigger}
                      </FieldTags>
                    </CardTitle>
                    {description ? (
                      <p id={descriptionId} className="text-sm text-muted-foreground">
                        {t(description)}
                      </p>
                    ) : null}
                    {dynamicDialog}
                  </div>
                )}
                {field}
              </div>
            )
          })}
        </div>
      </ConditionFieldStateProvider>
    </TemplateOrderContext.Provider>
  )
})

export default ContentTypeEdit
