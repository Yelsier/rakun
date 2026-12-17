'use client'

import { PublicationControls } from './PublicationControls'
import { EditorScheduling } from '../../../schedules/EditorScheduling'

import { WorkspaceToolbar } from '@/components/manager-page'

import {
  ArrowLeft,
  ChevronDown,
  Copy,
  ExternalLink,
  GitBranch,
  Languages,
  MessageSquare,
  Monitor,
  MoreVertical,
  PanelLeft,
  RotateCcw,
  Star,
  Trash,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { DocumentTranslationDialog } from './DocumentTranslationDialog'
import { ContentCommentsDrawer } from './ContentCommentsDrawer'
import { useEditPageContext } from '../_context/EditPageContext'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useSidebar } from '@/components/ui/sidebar'
import { createManagerQueryKey, useManagerMutation, useManagerQuery } from '@/client/react'
import { getActionErrorMessage } from '@/helpers/get-action-error-message'
import { useTranslations } from '@/i18n'
import { cn } from '@/lib/utils'
import { useManagerNavigation } from '@/state/navigation'
import { useContentCollaboration } from '@/collaboration/ContentCollaborationProvider'
import { useWorkspaceHeader } from '@/state/workspace-header'
import { CollaborationPresence } from '@/components/CollaborationPresence'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

const FavoriteMenuItem = () => {
  const t = useTranslations()
  const { contentTypeId, contentTypeName, isTrashed } = useEditPageContext()
  const queryClient = useQueryClient()
  const favoriteInput = contentTypeId
    ? {
        contentType: contentTypeName,
        documentId: contentTypeId,
      }
    : undefined
  const favoriteQuery = useManagerQuery({
    name: 'manager.favorites.list',
    input: favoriteInput,
    enabled: Boolean(favoriteInput && !isTrashed),
  })
  const toggleFavoriteMutation = useManagerMutation('manager.favorites.toggle')
  const isFavorite = (favoriteQuery.data?.favorites.length ?? 0) > 0
  const label = isFavorite ? t('common.removeFromFavorites') : t('common.addToFavorites')

  const invalidateFavorites = async () => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: createManagerQueryKey('manager.favorites.list', undefined),
      }),
      favoriteInput
        ? queryClient.invalidateQueries({
            queryKey: createManagerQueryKey('manager.favorites.list', favoriteInput),
          })
        : Promise.resolve(),
    ])
  }

  const handleToggleFavorite = async () => {
    if (!favoriteInput) return

    try {
      const result = await toggleFavoriteMutation.mutateAsync({
        ...favoriteInput,
        favorite: !isFavorite,
      })
      await invalidateFavorites()
      toast.success(result.favorite ? t('common.addedToFavorites') : t('dashboard.removedFavorite'))
    } catch (error) {
      toast.error(getActionErrorMessage(error, t('common.couldNotUpdateFavorite')))
    }
  }

  if (!contentTypeId || isTrashed) return null

  return (
    <DropdownMenuItem
      disabled={toggleFavoriteMutation.isPending || favoriteQuery.isLoading}
      onSelect={() => void handleToggleFavorite()}
    >
      <Star className={cn(isFavorite && 'fill-amber-400 text-amber-500')} />
      {label}
    </DropdownMenuItem>
  )
}

export const EditToolbar = ({
  compactEditorAvailable,
  compactEditorOpen,
  onCompactEditorOpenChange,
}: {
  compactEditorAvailable: boolean
  compactEditorOpen: boolean
  onCompactEditorOpenChange: (open: boolean) => void
}) => {
  const t = useTranslations()
  const collaboration = useContentCollaboration()
  const workspaceHeader = useWorkspaceHeader()
  const { isMobile, setOpen, setOpenMobile } = useSidebar()
  const navigation = useManagerNavigation()
  const [commentsOpen, setCommentsOpen] = useState(false)
  const optionsHeading = useRef<HTMLParagraphElement>(null)
  const {
    activeTab,
    contentTypeId,
    contentTypeName,
    discardPending,
    documentActions,
    editableVisibility,
    hasLocaleVariants,
    hasVisibility,
    isTrashed,
    languageCode,
    openMoveToTrashDialog,
    openDiscardChangesDialog,
    openPermanentDeleteDialog,
    publicUrl,
    showSaveErrorTooltip,
    template,
    translation,
    translationEnabled,
  } = useEditPageContext()
  const collaborationStatus =
    activeTab === 'template' && template.state?.canUpdate
      ? template.collaborationStatus
      : collaboration?.status
  const pending = documentActions.pending
  const savePending =
    pending.create ||
    pending.update ||
    pending.collaboration ||
    pending.delete ||
    pending.trash ||
    pending.version ||
    pending.promote ||
    template.pending
  const canSaveAsDraft = hasVisibility && contentTypeId && !isTrashed
  const canSaveAsVariant = hasLocaleVariants && !isTrashed
  const hasSaveOptions = canSaveAsDraft || canSaveAsVariant
  const publishOnSave = Boolean(
    contentTypeId &&
    hasVisibility &&
    !isTrashed &&
    editableVisibility === 'draft' &&
    documentActions.canSaveAndPublish
  )
  const primarySave = () =>
    publishOnSave ? documentActions.handleSaveAndPublish() : documentActions.handleSave()
  const commentsEnabled = Boolean(contentTypeId)
  const hasMoreActions = Boolean(contentTypeId) || translationEnabled || isTrashed
  const hasPrimaryMenuActions = Boolean(contentTypeId && !isTrashed) || translationEnabled

  const exitToList = () => {
    if (isMobile) setOpenMobile(true)
    else setOpen(true)

    const route = { name: 'content.list' as const, contentType: contentTypeName }
    const listHref = navigation.href(route)
    if (navigation.pushPath) navigation.pushPath(listHref)
    else navigation.push?.(route)
  }

  useEffect(() => {
    const search = new URLSearchParams(window.location.search)
    setCommentsOpen(search.get('comments') === 'open' || search.get('review') === 'open')
  }, [contentTypeId])

  const openTranslationDialog = () => {
    translation.reset()
    translation.setSource(languageCode)
    translation.setOpen(true)
  }

  const headerTarget = workspaceHeader?.target
  const setHeaderOccupied = workspaceHeader?.setOccupied
  useEffect(() => {
    if (!headerTarget || !setHeaderOccupied) return
    setHeaderOccupied(true)
    return () => setHeaderOccupied(false)
  }, [headerTarget, setHeaderOccupied])

  const toolbar = (
    <WorkspaceToolbar
      className="z-40 shrink-0 flex-nowrap justify-end gap-1.5 bg-background max-[360px]:gap-1"
      data-editor-toolbar
    >
      {contentTypeId ? (
        <div className="mr-1 flex shrink-0 items-center border-r pr-3 empty:hidden max-[360px]:mr-0 max-[360px]:pr-2">
          <CollaborationPresence contentType={contentTypeName} documentId={contentTypeId} />
        </div>
      ) : null}
      <Popover>
        <PopoverTrigger asChild>
          <Button
            size="icon"
            variant="outline"
            className="relative max-[360px]:w-7 max-[360px]:px-0"
            aria-label={t('contentEdit.editorOptions')}
            data-tour="content-edit-actions"
          >
            <MoreVertical />
            {collaborationStatus && collaborationStatus !== 'synced' ? (
              <span
                aria-hidden
                className={cn(
                  'absolute right-1 top-1 size-1.5 rounded-full bg-[var(--status-warning-foreground)]',
                  collaborationStatus === 'error' && 'bg-destructive'
                )}
              />
            ) : null}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          className="w-96 max-w-[calc(100vw-2rem)] space-y-3"
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            optionsHeading.current?.focus()
          }}
        >
          <p ref={optionsHeading} tabIndex={-1} className="text-sm font-medium outline-none">
            {t('contentEdit.editorOptions')}
          </p>
          {workspaceHeader?.metadata ? (
            <div className="[&>div]:flex-wrap">{workspaceHeader.metadata}</div>
          ) : null}
          <div className="flex min-w-0 flex-[1_1_20rem] flex-wrap items-center gap-2">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  aria-label={t('contentEdit.backToList')}
                  size="icon"
                  variant="outline"
                  onClick={exitToList}
                >
                  <ArrowLeft />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t('contentEdit.backToList')}</TooltipContent>
            </Tooltip>
            {compactEditorAvailable ? (
              <div>
                <Button
                  size="sm"
                  variant={compactEditorOpen ? 'secondary' : 'outline'}
                  aria-pressed={compactEditorOpen}
                  onClick={() => onCompactEditorOpenChange(!compactEditorOpen)}
                >
                  {compactEditorOpen ? <Monitor /> : <PanelLeft />}
                  {compactEditorOpen ? t('common.preview') : t('common.edit')}
                </Button>
              </div>
            ) : null}
            {publicUrl ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    asChild
                    aria-label={t('contentEdit.viewPage')}
                    size="icon"
                    variant="outline"
                  >
                    <a href={publicUrl} rel="noreferrer" target="_blank">
                      <ExternalLink />
                    </a>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t('contentEdit.viewPage')}</TooltipContent>
              </Tooltip>
            ) : null}
            {commentsEnabled ? (
              <Button variant="outline" onClick={() => setCommentsOpen(true)}>
                <MessageSquare />
                {t('comments.title')}
              </Button>
            ) : null}
            {hasMoreActions ? (
              <>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button aria-label={t('contentEdit.moreActions')} variant="outline" size="icon">
                      <MoreVertical />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="min-w-52">
                    <FavoriteMenuItem />
                    {translationEnabled ? (
                      <DropdownMenuItem
                        disabled={pending.translate}
                        onSelect={openTranslationDialog}
                      >
                        <Languages />
                        {t('contentList.translate')}
                      </DropdownMenuItem>
                    ) : null}
                    {hasPrimaryMenuActions && (contentTypeId || isTrashed) ? (
                      <DropdownMenuSeparator />
                    ) : null}
                    {isTrashed ? (
                      <>
                        <DropdownMenuItem
                          disabled={pending.update}
                          onSelect={() => void documentActions.handleRestoreFromTrash()}
                        >
                          <RotateCcw />
                          {t('contentEdit.restoreFromTrash')}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          disabled={pending.delete}
                          variant="destructive"
                          onSelect={openPermanentDeleteDialog}
                        >
                          <Trash />
                          {t('contentList.deletePermanently')}
                        </DropdownMenuItem>
                      </>
                    ) : contentTypeId ? (
                      <DropdownMenuItem
                        disabled={pending.trash}
                        variant="destructive"
                        onSelect={openMoveToTrashDialog}
                      >
                        <Trash />
                        {t('contentList.moveToTrash')}
                      </DropdownMenuItem>
                    ) : null}
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            ) : null}
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {collaborationStatus ? (
              <span
                aria-live="polite"
                className={cn(
                  'inline-flex items-center gap-1.5 text-xs text-muted-foreground',
                  collaborationStatus === 'error' && 'text-destructive'
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    'size-2 rounded-full bg-[var(--status-success-foreground)]',
                    collaborationStatus === 'unsaved' && 'bg-[var(--status-warning-foreground)]',
                    collaborationStatus === 'offline' && 'bg-[var(--status-offline-foreground)]',
                    collaborationStatus === 'error' && 'bg-destructive'
                  )}
                />
                {t(`contentEdit.collaboration.${collaborationStatus}`)}
              </span>
            ) : null}
            {contentTypeId && !isTrashed ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    aria-label={t('contentEdit.discardChanges')}
                    loading={discardPending}
                    disabled={savePending}
                    size="icon"
                    variant="outline"
                    onClick={openDiscardChangesDialog}
                  >
                    <RotateCcw />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t('contentEdit.discardChanges')}</TooltipContent>
              </Tooltip>
            ) : null}
          </div>
        </PopoverContent>
      </Popover>
      <DocumentTranslationDialog trigger={false} />
      {commentsEnabled ? (
        <ContentCommentsDrawer open={commentsOpen} onOpenChange={setCommentsOpen} trigger={false} />
      ) : null}
      <div className="flex min-w-0 flex-nowrap items-center gap-1.5 max-[360px]:gap-1">
        <EditorScheduling disabled={savePending || discardPending} />
        <PublicationControls disabled={savePending || discardPending} />
        {hasSaveOptions ? (
          <div
            className="inline-flex overflow-hidden rounded-md shadow-xs focus-within:ring-[3px] focus-within:ring-ring/50"
            data-tour="content-edit-save"
          >
            <Tooltip open={showSaveErrorTooltip}>
              <TooltipTrigger asChild>
                <Button
                  loading={savePending}
                  aria-label={publishOnSave ? t('contentEdit.saveAndPublish') : t('common.save')}
                  disabled={discardPending}
                  className="cursor-pointer rounded-none shadow-none focus-visible:z-10 focus-visible:ring-0 max-[360px]:px-2"
                  onClick={() => void primarySave()}
                >
                  {publishOnSave ? (
                    <>
                      <span className="max-sm:sr-only">{t('contentEdit.saveAndPublish')}</span>
                      <span className="sm:hidden" aria-hidden>
                        {t('contentEdit.publishAction')}
                      </span>
                    </>
                  ) : (
                    t('common.save')
                  )}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" sideOffset={8}>
                {t('contentEdit.fixHasErrors')}
              </TooltipContent>
            </Tooltip>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  aria-label={t('contentEdit.saveOptions')}
                  disabled={savePending || discardPending}
                  className="w-9 rounded-none border-l border-primary-foreground/25 px-0! shadow-none focus-visible:z-10 focus-visible:ring-0 max-[360px]:w-7"
                >
                  <ChevronDown />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {publishOnSave ? (
                  <DropdownMenuItem onClick={() => void documentActions.handleSave()}>
                    {t('common.save')}
                  </DropdownMenuItem>
                ) : contentTypeId && hasVisibility && documentActions.canSaveAndPublish ? (
                  <DropdownMenuItem onClick={() => void documentActions.handleSaveAndPublish()}>
                    {t('contentEdit.saveAndPublish')}
                  </DropdownMenuItem>
                ) : null}
                {canSaveAsVariant ? (
                  <DropdownMenuItem onClick={() => void documentActions.handleSaveAsVariant()}>
                    <GitBranch />
                    {t('contentEdit.saveAsVariant')}
                  </DropdownMenuItem>
                ) : null}
                {canSaveAsDraft ? (
                  <DropdownMenuItem onClick={() => void documentActions.handleSaveAsDraft()}>
                    <Copy />
                    {t('contentEdit.saveAsDraft')}
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ) : (
          <Tooltip open={showSaveErrorTooltip}>
            <TooltipTrigger asChild>
              <Button
                loading={savePending}
                disabled={discardPending}
                className="cursor-pointer"
                onClick={() => void documentActions.handleSave()}
                data-tour="content-edit-save"
              >
                {t('common.save')}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={8}>
              {t('contentEdit.fixHasErrors')}
            </TooltipContent>
          </Tooltip>
        )}
      </div>
    </WorkspaceToolbar>
  )
  return headerTarget ? createPortal(toolbar, headerTarget) : toolbar
}
