'use client'

import {
  Box,
  ChevronDown,
  CircleAlert,
  ChevronRight,
  EyeOff,
  GitBranch,
  Globe,
  GripVertical,
  LayoutPanelTop,
  LayoutTemplate,
  MapPinned,
  NotepadText,
  Plus,
  ArrowUp,
  ArrowDown,
  Trash,
} from 'lucide-react'
import { useState } from 'react'

import { useEditPageContext } from '../_context/EditPageContext'
import { useVisualSnapshot, useVisualSurface } from '../_context/VisualEditorContext'
import type { VisualModuleGroup, VisualModuleItem } from '../_context/visual-editor-store'
import type { EditPageTab } from '../edit.types'
import { useEditErrorStore } from '@/hooks/app-store'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { translateLayoutModuleLabel, useTranslations } from '@/i18n'
import { cn } from '@/lib/utils'
import { useConfirm } from '@/components/confirm'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu'

const ModuleSourceBadge = ({
  source,
  onSelect,
}: {
  source: 'content' | 'template' | 'layout'
  onSelect: () => void
}) => {
  const t = useTranslations()
  const label = t(
    source === 'layout'
      ? 'contentEdit.layoutSource'
      : source === 'template'
        ? 'contentEdit.tabTemplate'
        : 'contentEdit.tabContent'
  )
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          data-rakun-module-source={source}
          onClick={onSelect}
          className="manager-field-action ml-2 mr-1 inline-flex size-5 shrink-0 items-center justify-center rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span
            aria-hidden
            className={cn(
              'inline-flex size-5 items-center justify-center rounded border text-[10px] font-semibold',
              source === 'template'
                ? 'border-[var(--manager-source-template-border)] bg-[var(--manager-source-template-background)] text-[var(--manager-source-template-foreground)]'
                : source === 'content'
                  ? 'border-[var(--manager-source-content-border)] bg-[var(--manager-source-content-background)] text-[var(--manager-source-content-foreground)]'
                  : 'border-border bg-background text-muted-foreground'
            )}
          >
            {t(
              source === 'layout'
                ? 'contentEdit.layoutSourceAbbreviation'
                : source === 'template'
                  ? 'contentEdit.templateSourceAbbreviation'
                  : 'contentEdit.contentSourceAbbreviation'
            )}
          </span>
        </button>
      </TooltipTrigger>
      <TooltipContent side="right" sideOffset={6}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}

export const PageStructure = () => {
  const t = useTranslations()
  const confirm = useConfirm()
  const page = useEditPageContext()
  const { groups, selectedId } = useVisualSnapshot()
  const surface = useVisualSurface()!
  const errors = useEditErrorStore((state) => state.errors)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [drag, setDrag] = useState<{
    groupId: string
    uid: string
    targetUid?: string
  } | null>(null)
  const root =
    groups.find((group) => group.source === 'content' && !group.parentId) ??
    groups.find((group) => group.source === 'template' && !group.parentId)
  const template = groups.find((group) => group.source === 'template' && !group.parentId)
  const openPanel = (tab: EditPageTab) => {
    page.handleTabChange(tab)
    surface.setMobileView('edit')
  }
  const utility = (tab: EditPageTab, label: string, icon: React.ReactNode, error?: boolean) => (
    <Button
      type="button"
      variant={page.activeTab === tab ? 'secondary' : 'ghost'}
      className={cn('min-w-0 justify-start', error && 'text-destructive')}
      aria-pressed={page.activeTab === tab}
      onClick={() => openPanel(tab)}
    >
      {icon}
      <span className="truncate">{label}</span>
      {error ? <CircleAlert className="size-3" aria-hidden /> : null}
    </Button>
  )
  const move = (group: VisualModuleGroup, uid: string, targetUid: string) => {
    const uids = group.items.map((item) => item.uid)
    const from = uids.indexOf(uid)
    const to = uids.indexOf(targetUid)
    if (from < 0 || to < 0 || from === to) return
    uids.splice(from, 1)
    uids.splice(to, 0, uid)
    group.reorder(uids)
  }
  const renderItem = (
    group: VisualModuleGroup,
    item: VisualModuleItem,
    depth = 0
  ): React.ReactNode => {
    const target = item.templateAlias
      ? template?.items.find((target) => target.templateKey === item.templateKey)
      : item
    const children = target ? groups.filter((child) => child.parentId === target.id) : []
    const expanded = !collapsed.has(item.id)
    const selected =
      (selectedId === item.id || selectedId === target?.id) &&
      (page.activeTab === 'content' || page.activeTab === 'template')
    const hasError = errors.some(
      (error) => error.id === target?.id || error.id.startsWith(`${target?.id}.`)
    )
    const isTemplate = item.templateAlias || group.source === 'template'
    const readonly = group.source === 'template' && !page.template.state?.canUpdate
    const owner = item.templateAlias ? template : group
    const canRemove = Boolean(
      owner?.remove && target && (!isTemplate || page.template.state?.canUpdate)
    )
    const canMoveToTemplate = Boolean(
      !isTemplate &&
      group.source === 'content' &&
      !group.parentId &&
      group.moveToTemplate &&
      template?.insert &&
      page.template.state?.canUpdate &&
      !page.template.pending &&
      item.fieldName &&
      template.fieldNames?.includes(item.fieldName)
    )
    const position = group.items.indexOf(item)
    const dragging = drag?.groupId === group.id && drag.uid === item.uid
    const dropTarget = drag?.groupId === group.id && drag.targetUid === item.uid
    const dropBefore = group.items.findIndex((item) => item.uid === drag?.uid) > position
    const markDropTarget = (event: React.DragEvent<HTMLDivElement>) => {
      if (drag?.groupId !== group.id) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'move'
      const targetUid = drag.uid === item.uid ? undefined : item.uid
      if (drag.targetUid !== targetUid) setDrag({ ...drag, targetUid })
    }
    const moveByKeyboard = (event: React.KeyboardEvent, fromMenu = false) => {
      if (
        !event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')
      )
        return false
      event.preventDefault()
      event.stopPropagation()
      if (fromMenu) {
        const direction = event.key === 'ArrowUp' ? 'up' : 'down'
        event.currentTarget
          .querySelector<HTMLElement>(`[data-rakun-module-move="${direction}"]`)
          ?.click()
        return true
      }
      if (!readonly) {
        const next = group.items[position + (event.key === 'ArrowUp' ? -1 : 1)]
        if (next) move(group, item.uid, next.uid)
      }
      return true
    }
    return (
      <li
        key={item.id}
        className={cn(
          'relative min-w-0',
          depth > 0 &&
            'before:pointer-events-none before:absolute before:-left-3 before:top-6 before:w-3 before:border-t before:border-border'
        )}
      >
        <ContextMenu
          onOpenChange={(open) => {
            if (open) surface.select(item.id)
          }}
        >
          <ContextMenuTrigger asChild>
            <div
              data-rakun-page-structure-row={item.id}
              className={cn(
                'group/row relative flex min-w-0 items-center rounded-md border border-transparent text-sm',
                selected && 'border-primary/20 bg-primary/10 text-primary',
                hasError && 'text-destructive',
                dragging && 'opacity-50',
                dropTarget &&
                  'before:pointer-events-none before:absolute before:inset-x-0 before:h-0.5 before:bg-primary',
                dropTarget && (dropBefore ? 'before:top-0' : 'before:bottom-0')
              )}
              onKeyDown={(event) => {
                if (moveByKeyboard(event)) return
                if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
                event.preventDefault()
                const rect = event.currentTarget.getBoundingClientRect()
                event.currentTarget.dispatchEvent(
                  new MouseEvent('contextmenu', {
                    bubbles: true,
                    cancelable: true,
                    clientX: rect.left + 20,
                    clientY: rect.bottom,
                  })
                )
              }}
              onDragEnter={markDropTarget}
              onDragOver={markDropTarget}
              onDragLeave={(event) => {
                if (
                  event.relatedTarget instanceof Node &&
                  event.currentTarget.contains(event.relatedTarget)
                )
                  return
                setDrag((current) =>
                  current?.targetUid === item.uid ? { ...current, targetUid: undefined } : current
                )
              }}
              onDrop={(event) => {
                event.preventDefault()
                if (drag?.groupId === group.id) move(group, drag.uid, item.uid)
                setDrag(null)
              }}
            >
              <button
                type="button"
                draggable={!readonly}
                className="manager-field-action shrink-0 cursor-grab rounded px-0.5 text-muted-foreground active:cursor-grabbing focus-visible:ring-2 focus-visible:ring-ring [@media(pointer:coarse)]:hidden"
                aria-label={t('modules.reorder')}
                disabled={readonly}
                onDragStart={(event) => {
                  event.dataTransfer.setData('text/plain', item.id)
                  event.dataTransfer.effectAllowed = 'move'
                  const row = event.currentTarget.closest<HTMLElement>(
                    '[data-rakun-page-structure-row]'
                  )
                  if (row) {
                    const rect = row.getBoundingClientRect()
                    event.dataTransfer.setDragImage(
                      row,
                      event.clientX - rect.left,
                      event.clientY - rect.top
                    )
                  }
                  setDrag({ groupId: group.id, uid: item.uid })
                }}
                onDragEnd={() => setDrag(null)}
              >
                <GripVertical className="size-3" />
              </button>
              {children.length ? (
                <button
                  type="button"
                  className="manager-field-action shrink-0 rounded p-1 focus-visible:ring-2 focus-visible:ring-ring"
                  aria-label={t('common.toggle')}
                  aria-expanded={expanded}
                  onClick={() =>
                    setCollapsed((current) => {
                      const next = new Set(current)
                      if (expanded) next.add(item.id)
                      else next.delete(item.id)
                      return next
                    })
                  }
                >
                  {expanded ? (
                    <ChevronDown className="size-3" />
                  ) : (
                    <ChevronRight className="size-3" />
                  )}
                </button>
              ) : (
                <span className="size-5 shrink-0" aria-hidden />
              )}
              <button
                type="button"
                className="manager-field-action flex min-w-0 flex-1 items-center gap-2 rounded py-2 text-left focus-visible:ring-2 focus-visible:ring-ring"
                aria-current={selected ? 'true' : undefined}
                aria-label={t('contentEdit.moduleTreeLabel', {
                  title: item.title,
                  source: t(isTemplate ? 'contentEdit.tabTemplate' : 'contentEdit.tabContent'),
                })}
                aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown Shift+F10"
                onClick={() => surface.select(item.id)}
              >
                {isTemplate ? (
                  <LayoutTemplate className="size-4 shrink-0" />
                ) : (
                  <Box className="size-4 shrink-0" />
                )}
                <span className="min-w-0 flex-1" title={item.title}>
                  <span className="block truncate">{item.title}</span>
                  {item.typeTitle && item.typeTitle !== item.title ? (
                    <span className="block truncate text-xs font-normal text-muted-foreground">
                      {item.typeTitle}
                    </span>
                  ) : null}
                </span>
                {item.hidden ? (
                  <EyeOff className="size-3 shrink-0" aria-label={t('modules.conditional')} />
                ) : null}
                {hasError ? (
                  <CircleAlert className="size-3" aria-label={t('contentEdit.fixFixErrors')} />
                ) : null}
              </button>
              <ModuleSourceBadge
                source={isTemplate ? 'template' : 'content'}
                onSelect={() => surface.select(item.id)}
              />
            </div>
          </ContextMenuTrigger>
          <ContextMenuContent
            className="min-w-52"
            onKeyDown={(event) => {
              moveByKeyboard(event, true)
            }}
          >
            <ContextMenuItem
              data-rakun-module-move="up"
              disabled={readonly || position === 0}
              onSelect={() => move(group, item.uid, group.items[position - 1].uid)}
            >
              <ArrowUp />
              {t('contentEdit.moveModuleUp')}
            </ContextMenuItem>
            <ContextMenuItem
              data-rakun-module-move="down"
              disabled={readonly || position === group.items.length - 1}
              onSelect={() => move(group, item.uid, group.items[position + 1].uid)}
            >
              <ArrowDown />
              {t('contentEdit.moveModuleDown')}
            </ContextMenuItem>
            {!isTemplate && !group.parentId && page.template.enabled ? (
              <ContextMenuItem
                disabled={!canMoveToTemplate}
                onSelect={() => {
                  if (canMoveToTemplate && template) group.moveToTemplate?.(item.uid, template)
                }}
              >
                <LayoutTemplate />
                {t('contentEdit.moveModuleToTemplate')}
              </ContextMenuItem>
            ) : null}
            <ContextMenuSeparator />
            <ContextMenuItem
              variant="destructive"
              disabled={!canRemove}
              onSelect={() =>
                void confirm({
                  title: t('contentEdit.removeModuleTitle'),
                  description: t(
                    isTemplate
                      ? 'contentEdit.removeTemplateModuleDescription'
                      : 'contentEdit.removeModuleDescription'
                  ),
                  confirmLabel: t('common.delete'),
                  variant: 'destructive',
                  onConfirm: () => {
                    if (canRemove && target) owner?.remove?.(target.uid)
                  },
                })
              }
            >
              <Trash />
              {t('common.delete')}
            </ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>
        {expanded
          ? children.map((child) => (
              <ul key={child.id} className="mb-2 ml-6 mt-1 space-y-1 border-l border-border pl-3">
                {child.items.map((item) => renderItem(child, item, depth + 1))}
                <li className="relative min-w-0 before:pointer-events-none before:absolute before:-left-3 before:top-4 before:w-3 before:border-t before:border-border">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="w-full justify-start text-primary hover:bg-muted hover:text-primary dark:hover:bg-muted"
                    disabled={
                      child.canAdd === false ||
                      (child.source === 'template' && !page.template.state?.canUpdate)
                    }
                    onClick={child.add}
                  >
                    <Plus />
                    <span className="truncate">
                      {child.addLabel ?? `${t('common.add')} ${t('common.item')}`}
                    </span>
                  </Button>
                </li>
              </ul>
            ))
          : null}
      </li>
    )
  }
  const layouts = page.routeLayout.routeLayoutModules.filter(
    (module) => !page.localeVariantRoute || module.routeKey === page.localeVariantRoute.key
  )
  const orders = new Set(layouts.map((module) => module.order))
  let contentOrder = 0
  while (orders.has(contentOrder)) contentOrder++
  const renderLayouts = (before: boolean) =>
    layouts
      .filter((module) => module.order < contentOrder === before)
      .map((module) => {
        const selected = page.activeTab === `layout:${module._id}`
        const label = translateLayoutModuleLabel(t, module.key, module.contentType)
        const select = () => {
          openPanel(`layout:${module._id}`)
          page.previewState.focusModule({ layoutKey: module.key })
        }
        return (
          <li key={module._id}>
            <div
              data-rakun-page-structure-row={`layout:${module._id}`}
              className={cn(
                'group/row relative flex min-w-0 items-center rounded-md border border-transparent text-sm',
                selected && 'border-primary/20 bg-primary/10 text-primary'
              )}
            >
              <button
                type="button"
                className="manager-field-action flex min-w-0 flex-1 items-center gap-2 rounded py-2 pl-2 text-left focus-visible:ring-2 focus-visible:ring-ring"
                aria-current={selected ? 'true' : undefined}
                aria-label={t('contentEdit.moduleTreeLabel', {
                  title: label,
                  source: t('contentEdit.layoutSource'),
                })}
                onClick={select}
              >
                <LayoutPanelTop className="size-4 shrink-0" />
                <span className="min-w-0 flex-1 truncate" title={label}>
                  {label}
                </span>
              </button>
              <ModuleSourceBadge source="layout" onSelect={select} />
            </div>
          </li>
        )
      })
  return (
    <nav
      className="flex h-full min-h-0 flex-col"
      aria-label={t('modules.navigation')}
      data-tour="content-edit-tabs"
    >
      <div className="space-y-3 border-b p-3">
        <h2 className="text-sm font-semibold">{t('contentEdit.pageStructure')}</h2>
        <div className="flex flex-wrap gap-1">
          {page.sections.hasNonIterables
            ? utility('info', t('contentEdit.tabInfo'), <NotepadText />, page.tabErrors.info)
            : null}
          {page.sections.hasSeo
            ? utility('seo', t('contentEdit.tabSeo'), <Globe />, page.tabErrors.seo)
            : null}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        <ul className="space-y-1">
          {renderLayouts(true)}
          {root?.items.map((item) => renderItem(root, item))}
          {renderLayouts(false)}
        </ul>
        {root ? (
          <Button
            type="button"
            variant="outline"
            className="mt-3 w-full border-dashed text-primary hover:bg-muted hover:text-primary dark:hover:bg-muted"
            onClick={root.add}
          >
            <Plus />
            {t('modules.addModule')}
          </Button>
        ) : null}
        {!root && !layouts.length ? (
          <p className="p-2 text-sm text-muted-foreground">{t('contentEdit.emptyStructure')}</p>
        ) : null}
      </div>
      <div className="flex shrink-0 flex-col gap-1 border-t p-2">
        {page.hasLocaleVariants
          ? utility('variants', t('contentEdit.tabVariants'), <MapPinned />)
          : null}
        {page.hasVersioning && page.contentTypeId
          ? utility('history', t('contentEdit.tabHistory'), <GitBranch />)
          : null}
      </div>
    </nav>
  )
}
