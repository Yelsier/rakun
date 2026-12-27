'use client'

import { useMediaPermissions } from '../useMediaPermissions'

import { PageState } from '@/components/page-state'

import { Folder, FolderPlus, Upload, X } from 'lucide-react'
import {
  startTransition,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { ChangeEvent } from 'react'
import { keepPreviousData, useQueryClient } from '@tanstack/react-query'
import {
  createManagerQueryKey,
  useManagerClient,
  useManagerMutation,
  useManagerQuery,
} from '@/client/react'
import { toast } from 'sonner'

import { Button } from '../../ui/button'
import { ContextMenu, ContextMenuTrigger } from '../../ui/context-menu'
import {
  FileUpload,
  FileUploadDropzone,
  FileUploadItem,
  FileUploadItemDelete,
  FileUploadItemMetadata,
  FileUploadItemPreview,
  FileUploadItemProgress,
  FileUploadList,
} from '../../ui/file-upload'
import { Skeleton } from '../../ui/skeleton'
import { useMediaLibrary } from '../contexts/MediaLibraryContext'
import MediaContextMenuContent from './MediaContextMenuContent'
import { MediaPreviewProvider } from './context/MediaPreviewContext'
import ExpandedPreviewDialog from './dialogs/ExpandedPreviewDialog'
import MediaCreateFolderDialog from './dialogs/MediaCreateFolderDialog'
import MediaDeleteDialog from './dialogs/MediaDeleteDialog'
import MediaEditDialog from './dialogs/MediaEditDialog'
import MediaImageEditorDialog from './dialogs/MediaImageEditorDialog'
import MediaMoveDialog from './dialogs/MediaMoveDialog'
import { useExpandedPreview } from './hooks/useExpandedPreview'
import { useMediaPreviewRenderer } from './hooks/useMediaPreviewRenderer'
import { useMediaUpload } from './hooks/useMediaUpload'
import PreviewsToolbar, { PreviewsSelectionToolbar } from './toolbar/PreviewsToolbar'
import { formatFileSize } from './utils/mediaPreview'
import PreviewsGridLargeView from './views/PreviewsGridLargeView'
import PreviewsGridSmallView from './views/PreviewsGridSmallView'
import PreviewsListView from './views/PreviewsListView'
import PreviewsViewLoader from './views/PreviewsViewLoader'

import type { MediaRecord } from '@/lib/media'
import type { FolderItem } from '@/components/media/contexts/MediaLibraryContext'
import { confirm } from '@/components/confirm'
import { useTranslations } from '@/i18n'
import { useMedia } from '@/media'
import { getActionErrorMessage } from '@/helpers/get-action-error-message'
import { cn } from '@/lib/utils'

type ViewMode = 'list' | 'grid-sm' | 'grid-lg'
type DeleteTarget = {
  contentType: 'Media' | 'MediaFolder'
  id: string
  name: string
  path?: string
  parentId?: string
}

type MoveTarget = {
  id?: string
  ids?: string[]
  name: string
  currentFolderId?: string
}

const ROOT_FOLDER_VALUE = '__root__'

const isMediaRecord = (item: MediaRecord | FolderItem): item is MediaRecord =>
  '_type' in item && item._type === 'Media'

export default function Previews() {
  const t = useTranslations()
  const { canCreate, canUpdate, canDelete } = useMediaPermissions()
  const managerClient = useManagerClient()
  const queryClient = useQueryClient()
  const { uploadMedia, replaceMedia, openMediaLibrary } = useMedia()
  const {
    currentFolderId,
    currentFolderPath,
    setCurrentFolderId,
    folders,
    onCreateFolder,
    refetchFoldersTree,
    forcedMediaTypeFilter,
    externalEditFolderRequest,
    externalDeleteFolderRequest,
    selectable,
    selectedMediaIds,
    onSelect,
    onUpload,
    optimizeEnabled,
    optimizeOptions,
    isModal,
  } = useMediaLibrary()

  const [viewMode, setViewMode] = useState<ViewMode>('grid-sm')
  const [mediaTypeFilter, setMediaTypeFilter] = useState<'all' | 'image' | 'video' | 'document'>(
    'all'
  )
  const [searchTerm, setSearchTerm] = useState('')
  const deferredSearchTerm = useDeferredValue(searchTerm)
  const trimmedSearch = deferredSearchTerm.trim()
  const effectiveMediaTypeFilter = forcedMediaTypeFilter ?? mediaTypeFilter
  const isMediaTypeFilterLocked = !!forcedMediaTypeFilter && forcedMediaTypeFilter !== 'all'

  const [isCreatingFolder, setIsCreatingFolder] = useState(false)
  const [isCreateFolderDialogOpen, setIsCreateFolderDialogOpen] = useState(false)
  const [newFolderName, setNewFolderName] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null)
  const [editTarget, setEditTarget] = useState<DeleteTarget | null>(null)
  const [editName, setEditName] = useState('')
  const [moveTarget, setMoveTarget] = useState<MoveTarget | null>(null)
  const [imageEditTarget, setImageEditTarget] = useState<MediaRecord | null>(null)
  const [imageEditUrl, setImageEditUrl] = useState('')
  const [isSavingImageEdit, setIsSavingImageEdit] = useState(false)
  const [destinationFolderId, setDestinationFolderId] = useState('')
  const [selectionMode, setSelectionMode] = useState(false)
  const [bulkSelectedIds, setBulkSelectedIds] = useState<Set<string>>(() => new Set())
  const [isBulkDeleting, setIsBulkDeleting] = useState(false)
  const [isMoving, setIsMoving] = useState(false)
  const [reimportingIds, setReimportingIds] = useState<Set<string>>(() => new Set())
  const [replacingId, setReplacingId] = useState<string | null>(null)
  const replaceInputRef = useRef<HTMLInputElement>(null)
  const replaceTargetRef = useRef<MediaRecord | null>(null)

  const getMediaQueryFilter = (
    folderId: string | null,
    mediaType: 'all' | 'image' | 'video' | 'document',
    search: string
  ) => {
    const folderFilter = folderId ? { 'folder._id': folderId } : { folder: { $exists: false } }

    let typeAndFolderFilter: Record<string, unknown>
    switch (mediaType) {
      case 'image':
        typeAndFolderFilter = { ...folderFilter, mime: { $contains: 'image/' } }
        break
      case 'video':
        typeAndFolderFilter = { ...folderFilter, mime: { $contains: 'video/' } }
        break
      case 'document':
        typeAndFolderFilter = {
          ...folderFilter,
          $or: [{ mime: { $contains: 'application/' } }, { mime: { $contains: 'text/' } }],
        }
        break
      default:
        typeAndFolderFilter = folderFilter
    }

    if (!search) return typeAndFolderFilter

    return {
      $and: [
        typeAndFolderFilter,
        {
          $or: [
            { name: { $contains: search } },
            { title: { $contains: search } },
            { originalName: { $contains: search } },
            { alt: { $contains: search } },
          ],
        },
      ],
    }
  }

  const mediaListInput = {
    contentType: 'Media' as const,
    query: {
      filter: getMediaQueryFilter(currentFolderId, effectiveMediaTypeFilter, trimmedSearch),
      options: {
        limit: 'all' as const,
        sort: {
          uploadedAt: 'desc' as const,
        },
      },
    },
  }

  const { data, isPending, refetch, isPlaceholderData } = useManagerQuery({
    name: 'manager.list',
    input: mediaListInput,
    placeholderData: keepPreviousData,
  })

  const {
    data: childFolders,
    isPending: isPendingChildFolders,
    refetch: refetchChildFolders,
    isPlaceholderData: isPlaceholderChildFolders,
  } = useManagerQuery({
    name: 'manager.media.listFolders',
    input: currentFolderId ? { parentId: currentFolderId } : {},
    placeholderData: keepPreviousData,
  })

  const deleteMutation = useManagerMutation('manager.delete')
  const deleteFolderMutation = useManagerMutation('manager.media.deleteFolder')
  const updateMutation = useManagerMutation('manager.update')
  const generatePosterMutation = useManagerMutation('manager.media.generatePoster')

  const media = ((data as { items?: MediaRecord[] } | undefined)?.items ?? []) as MediaRecord[]
  const childFoldersData = childFolders as { items: FolderItem[] } | undefined
  const showMediaSkeleton = isPending && !isPlaceholderData
  const showChildFoldersSkeleton = isPendingChildFolders && !isPlaceholderChildFolders
  const canBulkSelect = !selectable
  const bulkSelectedIdsList = useMemo(() => Array.from(bulkSelectedIds), [bulkSelectedIds])
  const bulkSelectedCount = bulkSelectedIdsList.length
  const selectedItems = media.filter((item) => bulkSelectedIds.has(item._id))
  const canUpdateSelection = selectedItems.length === bulkSelectedCount && selectedItems.every(canUpdate)
  const canDeleteSelection = selectedItems.length === bulkSelectedCount && selectedItems.every(canDelete)
  const folderOptions = useMemo(
    (): { _id: string | null; name: string; path: string }[] => [
      { _id: null, name: 'Base folder', path: '/' },
      ...[...(folders ?? [])].sort((a, b) => a.path.localeCompare(b.path)),
    ],
    [folders]
  )

  const { files, setFiles, isUploading, handleUpload, onFileReject } = useMediaUpload({
    onUpload,
    refetchMedia: refetch,
  })

  const previewSizes = viewMode === 'list' ? '48px' : viewMode === 'grid-lg' ? '520px' : '280px'

  const { renderPreview } = useMediaPreviewRenderer({
    media,
    sizes: previewSizes,
    resolveMediaUrl: async (item) => {
      if (item.previewUrl && !item.previewUrl.startsWith('data:')) {
        return item.previewUrl
      }
      if (item.url) return item.url
      const result = (await managerClient.request('manager.media.getUrl', {
        key: item.previewKey || item.key,
        access: item.access,
      })) as { url: string }
      return result.url
    },
  })

  const { expandedPreview, expandedPreviewUrl, setExpandedPreview, onMediaClick } =
    useExpandedPreview({
      selectable,
      onSelect,
      resolveOriginalUrl: async (item) => {
        if (item.previewUrl && !item.previewUrl.startsWith('data:')) {
          return item.previewUrl
        }
        if (item.url) return item.url
        const result = (await managerClient.request('manager.media.getUrl', {
          key: item.previewKey || item.key,
          access: item.access,
        })) as { url: string }
        return result.url
      },
    })

  useEffect(() => {
    setSelectionMode(false)
    setBulkSelectedIds(new Set())
  }, [currentFolderId, effectiveMediaTypeFilter, trimmedSearch])

  useEffect(() => {
    setBulkSelectedIds((prev) => {
      if (prev.size === 0) return prev

      const visibleIds = new Set(media.map((item) => item._id))
      const next = new Set([...prev].filter((id) => visibleIds.has(id)))

      return next.size === prev.size ? prev : next
    })
  }, [media])

  useEffect(() => {
    if (selectionMode && bulkSelectedCount === 0) {
      setSelectionMode(false)
    }
  }, [selectionMode, bulkSelectedCount])

  const clearBulkSelection = () => {
    setSelectionMode(false)
    setBulkSelectedIds(new Set())
  }

  const toggleBulkSelection = (item: MediaRecord) => {
    if (canBulkSelect) {
      setSelectionMode(true)
    }

    setBulkSelectedIds((prev) => {
      const next = new Set(prev)

      if (next.has(item._id)) {
        next.delete(item._id)
      } else {
        next.add(item._id)
      }

      return next
    })
  }

  const selectVisible = (items: MediaRecord[], selected: boolean) => {
    if (canBulkSelect) {
      setSelectionMode(true)
    }

    setBulkSelectedIds((prev) => {
      const next = new Set(prev)

      for (const item of items) {
        if (selected) {
          next.add(item._id)
        } else {
          next.delete(item._id)
        }
      }

      return next
    })
  }

  const areAllVisibleSelected =
    media.length > 0 && media.every((item) => bulkSelectedIds.has(item._id))

  const toggleSelectAllVisible = () => {
    selectVisible(media, !areAllVisibleSelected)
  }

  const handleMediaClick = (item: MediaRecord) => {
    if (canBulkSelect && selectionMode) {
      toggleBulkSelection(item)
      return
    }

    onMediaClick(item)
  }

  useEffect(() => {
    if (!externalEditFolderRequest) return
    setEditTarget({
      contentType: 'MediaFolder',
      id: externalEditFolderRequest.id,
      name: externalEditFolderRequest.name,
    })
    setEditName(externalEditFolderRequest.name)
  }, [externalEditFolderRequest])

  useEffect(() => {
    if (!externalDeleteFolderRequest) return
    setDeleteTarget({
      contentType: 'MediaFolder',
      id: externalDeleteFolderRequest.id,
      name: externalDeleteFolderRequest.name,
      path: externalDeleteFolderRequest.path,
      parentId: externalDeleteFolderRequest.parentId,
    })
  }, [externalDeleteFolderRequest])

  const handleConfirmDelete = () => {
    if (!deleteTarget) return

    if (deleteTarget.contentType === 'MediaFolder') {
      deleteFolderMutation.mutate(
        {
          id: deleteTarget.id,
          recursive: true,
        },
        {
          onSuccess: async () => {
            await Promise.all([refetch(), refetchChildFolders(), refetchFoldersTree()])

            const currentFolder = currentFolderId
              ? folders?.find((folder) => folder._id === currentFolderId)
              : null
            const deletedPath = deleteTarget.path
            if (
              currentFolderId === deleteTarget.id ||
              (deletedPath && currentFolder?.path.startsWith(`${deletedPath}/`))
            ) {
              setCurrentFolderId(deleteTarget.parentId ?? null)
            }

            setDeleteTarget(null)
            toast.success(t('media.folderDeleted'))
          },
        }
      )
      return
    }

    deleteMutation.mutate(
      {
        contentType: deleteTarget.contentType,
        id: deleteTarget.id,
      },
      {
        onSuccess: async () => {
          await Promise.all([refetch(), refetchChildFolders(), refetchFoldersTree()])
          setDeleteTarget(null)
          toast.success(
            deleteTarget.contentType === 'MediaFolder'
              ? t('media.folderDeleted')
              : t('media.fileDeleted')
          )
        },
      }
    )
  }

  const handleEdit = (target: DeleteTarget) => {
    setEditTarget(target)
    setEditName(target.name)
  }

  const handleConfirmCreateFolder = async () => {
    const folderName = newFolderName.trim()
    if (!folderName) return

    try {
      setIsCreatingFolder(true)
      await onCreateFolder(currentFolderId, folderName)
      setIsCreateFolderDialogOpen(false)
      setNewFolderName('')
    } finally {
      setIsCreatingFolder(false)
    }
  }

  const handleConfirmEdit = () => {
    if (!editTarget) return
    const nextName = editName.trim()

    if (!nextName || nextName === editTarget.name) {
      setEditTarget(null)
      return
    }

    updateMutation.mutate(
      {
        contentType: editTarget.contentType,
        id: editTarget.id,
        data: { name: nextName },
      },
      {
        onSuccess: async () => {
          await Promise.all([refetch(), refetchChildFolders(), refetchFoldersTree()])
          setEditTarget(null)
          toast.success(
            editTarget.contentType === 'MediaFolder'
              ? t('media.folderUpdated')
              : t('media.fileUpdated')
          )
        },
      }
    )
  }

  const invalidateMediaLists = async (
    sourceFolderId: string | null,
    targetFolderId: string | null
  ) => {
    await Promise.all(
      (['all', 'image', 'video', 'document'] as const).flatMap((mediaType) =>
        [sourceFolderId, targetFolderId].map((folderId) =>
          queryClient.invalidateQueries({
            queryKey: createManagerQueryKey('manager.list', {
              contentType: 'Media',
              query: {
                filter: getMediaQueryFilter(folderId, mediaType, ''),
                options: {
                  limit: 'all',
                  sort: {
                    uploadedAt: 'desc',
                  },
                },
              },
            }),
          })
        )
      )
    )
  }

  const handleConfirmMove = async () => {
    if (!moveTarget || !destinationFolderId) return
    if (destinationFolderId === (moveTarget.currentFolderId ?? ROOT_FOLDER_VALUE)) {
      setMoveTarget(null)
      return
    }

    const sourceFolderId = moveTarget.currentFolderId ?? null
    const targetFolderId = destinationFolderId === ROOT_FOLDER_VALUE ? null : destinationFolderId
    const ids = moveTarget.ids ?? (moveTarget.id ? [moveTarget.id] : [])

    if (ids.length === 0) return

    setIsMoving(true)
    let successCount = 0
    let failedCount = 0
    let lastError: unknown

    for (const id of ids) {
      try {
        await updateMutation.mutateAsync({
          contentType: 'Media',
          id,
          data:
            destinationFolderId === ROOT_FOLDER_VALUE
              ? { folder: null }
              : {
                  folder: {
                    type: 'existing',
                    _id: destinationFolderId,
                    contentType: 'MediaFolder',
                  },
                },
        })
        successCount += 1
      } catch (error) {
        failedCount += 1
        lastError = error
      }
    }

    if (successCount > 0) {
      await Promise.all([refetch(), invalidateMediaLists(sourceFolderId, targetFolderId)])
      setMoveTarget(null)
      setDestinationFolderId('')
      clearBulkSelection()
      toast.success(t('media.filesMoved', { count: successCount }))
    }

    if (failedCount > 0) {
      toast.error(
        t('media.filesFailed', {
          count: failedCount,
          reason: getActionErrorMessage(lastError),
        })
      )
    }

    setIsMoving(false)
  }

  const onRequestDelete = (item: MediaRecord | FolderItem) => {
    if (!canDelete(item)) return
    if (isMediaRecord(item)) {
      setDeleteTarget({
        contentType: 'Media',
        id: item._id,
        name: item.name,
      })
      return
    }

    setDeleteTarget({
      contentType: 'MediaFolder',
      id: item._id,
      name: item.name,
      path: item.path,
      parentId: item.parentId,
    })
  }

  const onRequestEdit = (item: MediaRecord | FolderItem) => {
    if (!isMediaRecord(item) && !canUpdate(item)) return
    if (isMediaRecord(item)) {
      onMediaClick(item)
      return
    }

    handleEdit({
      contentType: '_type' in item && item._type === 'Media' ? 'Media' : 'MediaFolder',
      id: item._id,
      name: item.name,
    })
  }

  const onRequestImageEdit = async (item: MediaRecord) => {
    if (!canUpdate(item)) return
    if (!item.mime.startsWith('image/')) return

    try {
      const url = item.url
        ? item.url
        : (
            (await managerClient.request('manager.media.getUrl', {
              key: item.key,
              access: item.access,
            })) as { url: string }
          ).url
      setImageEditTarget(item)
      setImageEditUrl(url)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('media.openImageEditorError'))
    }
  }

  const onRequestReplace = (item: MediaRecord) => {
    if (!canUpdate(item)) return
    if (!item.mime.startsWith('image/') || replacingId) return

    replaceTargetRef.current = item
    replaceInputRef.current?.click()
  }

  const handleReplacementFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    const target = replaceTargetRef.current
    event.target.value = ''

    if (!file || !target) return
    if (!file.type.startsWith('image/')) {
      toast.error(t('media.replaceImageInvalidFile'))
      return
    }

    void confirm({
      title: t('media.replaceImageTitle'),
      description: t('media.replaceImageDescription', {
        name: target.name,
        fileName: file.name,
      }),
      confirmLabel: t('media.replaceImageConfirm'),
      onConfirm: async () => {
        try {
          setReplacingId(target._id)
          await replaceMedia({
            id: target._id,
            file,
            access: target.access,
            optimizeOptions: optimizeEnabled ? optimizeOptions : undefined,
          })
          await refetch()
          toast.success(t('media.imageReplaced'))
        } catch (error) {
          toast.error(
            t('media.replaceImageError', {
              reason: getActionErrorMessage(error),
            })
          )
          throw error
        } finally {
          setReplacingId(null)
          replaceTargetRef.current = null
        }
      },
    })
  }

  const handleSaveImageEdit = async (file: File) => {
    if (!imageEditTarget) return

    try {
      setIsSavingImageEdit(true)
      await uploadMedia({
        file,
        folderId: currentFolderId || undefined,
        folderPath: currentFolderPath,
        name: file.name,
        access: imageEditTarget.access,
      })
      await refetch()
      setImageEditTarget(null)
      setImageEditUrl('')
      toast.success(t('media.editedImageSaved'))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('media.saveEditedImageError'))
    } finally {
      setIsSavingImageEdit(false)
    }
  }

  const handleSavePreviewDetails = async ({
    name,
    title,
    alt,
  }: {
    name: string
    title: string
    alt: string
  }) => {
    if (!expandedPreview) return

    try {
      await updateMutation.mutateAsync({
        contentType: 'Media',
        id: expandedPreview._id,
        data: {
          name: name || expandedPreview.name,
          title: title || null,
          alt: alt || null,
        },
      })

      setExpandedPreview({
        ...expandedPreview,
        name: name || expandedPreview.name,
        title: title || undefined,
        alt: alt || undefined,
      })
      await refetch()
      toast.success(t('media.imageDetailsSaved'))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('media.saveImageDetailsError'))
    }
  }

  const handleSelectPoster = async () => {
    const video = expandedPreview
    if (!video) return
    setExpandedPreview(null)
    let selected: Awaited<ReturnType<typeof openMediaLibrary>>
    try {
      selected = await openMediaLibrary({ mediaType: 'Image' })
    } catch (error) {
      toast.error(getActionErrorMessage(error, t('media.posterError')))
      return
    } finally {
      setExpandedPreview(video)
    }
    if (!selected || Array.isArray(selected)) return
    if (video.access === 'public' && selected.access !== 'public') {
      toast.error(t('media.posterPublicRequired'))
      return
    }
    try {
      await updateMutation.mutateAsync({
        contentType: 'Media',
        id: video._id,
        data: { posterMediaId: selected._id },
      })
      setExpandedPreview((current) =>
        current?._id === video._id
          ? { ...current, posterMediaId: selected._id, posterUrl: selected.url }
          : current
      )
      await refetch()
      toast.success(t('media.posterSelected'))
    } catch (error) {
      toast.error(getActionErrorMessage(error, t('media.posterError')))
    }
  }

  const handleRemovePoster = async () => {
    const video = expandedPreview
    if (!video) return
    try {
      await updateMutation.mutateAsync({
        contentType: 'Media',
        id: video._id,
        data: { posterMediaId: null },
      })
      setExpandedPreview((current) =>
        current?._id === video._id
          ? { ...current, posterMediaId: undefined, posterUrl: undefined }
          : current
      )
      await refetch()
      toast.success(t('media.posterRemoved'))
    } catch (error) {
      toast.error(getActionErrorMessage(error, t('media.posterError')))
    }
  }

  const handleGeneratePoster = async (second: number) => {
    const video = expandedPreview
    if (!video) return
    try {
      const result = await generatePosterMutation.mutateAsync({ id: video._id, second })
      setExpandedPreview((current) =>
        current?._id === video._id
          ? { ...current, posterMediaId: result.posterMediaId, posterUrl: result.posterUrl }
          : current
      )
      await refetch()
      toast.success(t('media.posterGenerated'))
    } catch (error) {
      toast.error(getActionErrorMessage(error, t('media.posterError')))
    }
  }

  const onRequestMove = (item: MediaRecord) => {
    if (!canUpdate(item)) return
    setMoveTarget({
      id: item._id,
      name: item.name,
      currentFolderId: item.folder?._id,
    })
    setDestinationFolderId(item.folder?._id ?? ROOT_FOLDER_VALUE)
  }

  const onRequestReimport = (item: MediaRecord) => {
    if (!canUpdate(item) || (bulkSelectedIds.has(item._id) && !canUpdateSelection)) return
    if (!optimizeEnabled || (!item.mime.startsWith('image/') && !item.mime.startsWith('video/')))
      return

    const selectedMedia = media.filter(
      (mediaItem) =>
        bulkSelectedIds.has(mediaItem._id) &&
        (mediaItem.mime.startsWith('image/') || mediaItem.mime.startsWith('video/'))
    )
    if (selectedMedia.length > 1 && bulkSelectedIds.has(item._id)) {
      void reimportMedia(selectedMedia)
      return
    }

    void reimportMedia([item])
  }

  const onRequestSelect = (item: MediaRecord) => {
    if (!canBulkSelect) return

    setSelectionMode(true)
    toggleBulkSelection(item)
  }

  const onRequestBulkMove = () => {
    if (!canUpdateSelection) return
    if (bulkSelectedIdsList.length === 0) return

    setMoveTarget({
      ids: bulkSelectedIdsList,
      name: `${bulkSelectedIdsList.length} selected files`,
      currentFolderId: currentFolderId ?? undefined,
    })
    setDestinationFolderId(currentFolderId ?? ROOT_FOLDER_VALUE)
  }

  const onRequestBulkReimport = () => {
    if (!canUpdateSelection) return
    if (!optimizeEnabled) return

    const selectedMedia = media.filter(
      (item) =>
        bulkSelectedIds.has(item._id) &&
        (item.mime.startsWith('image/') || item.mime.startsWith('video/'))
    )
    if (selectedMedia.length === 0) {
      toast.error(t('media.bulkReimportNoMedia'))
      return
    }

    void reimportMedia(selectedMedia)
  }

  const reimportMedia = (items: MediaRecord[]) => {
    void confirm({
      title: items.length === 1 ? t('media.reimportTitle') : t('media.bulkReimportTitle'),
      description:
        items.length === 1
          ? t('media.reimportDescription', { name: items[0]?.name ?? '' })
          : t('media.bulkReimportDescription', { count: items.length }),
      confirmLabel: t('media.reimportConfirm'),
      onConfirm: async () => {
        const ids = items.map((item) => item._id)
        setReimportingIds((current) => {
          const next = new Set(current)
          for (const id of ids) next.add(id)
          return next
        })

        let successCount = 0
        let failedCount = 0
        let lastError: unknown

        try {
          for (const item of items) {
            try {
              await managerClient.request('manager.media.reimport', {
                id: item._id,
                optimizeOptions: {
                  ...optimizeOptions,
                  video: optimizeOptions.video ?? { quality: 80 },
                },
              })
              successCount += 1
            } catch (error) {
              failedCount += 1
              lastError = error
            }
          }

          if (successCount > 0) {
            await refetch()
            clearBulkSelection()
            toast.success(
              items.length === 1
                ? t('media.reimported')
                : t('media.bulkReimported', { count: successCount })
            )
          }

          if (failedCount > 0) {
            toast.error(
              t('media.reimportError', {
                reason:
                  failedCount === 1
                    ? getActionErrorMessage(lastError)
                    : t('media.filesFailed', {
                        count: failedCount,
                        reason: getActionErrorMessage(lastError),
                      }),
              })
            )
          }
        } finally {
          setReimportingIds((current) => {
            const next = new Set(current)
            for (const id of ids) next.delete(id)
            return next
          })
        }
      },
    })
  }

  const handleConfirmBulkDelete = async () => {
    if (!canDeleteSelection) return
    if (bulkSelectedIdsList.length === 0) return

    await confirm({
      title: t('media.bulkDeleteTitle'),
      description: t('media.bulkDeleteDescription', { count: bulkSelectedCount }),
      confirmLabel: t('common.delete'),
      variant: 'destructive',
      onConfirm: async () => {
        setIsBulkDeleting(true)
        let successCount = 0
        let failedCount = 0
        let lastError: unknown

        try {
          for (const id of bulkSelectedIdsList) {
            try {
              await deleteMutation.mutateAsync({
                contentType: 'Media',
                id,
              })
              successCount += 1
            } catch (error) {
              failedCount += 1
              lastError = error
            }
          }

          if (successCount > 0) {
            await Promise.all([refetch(), refetchChildFolders(), refetchFoldersTree()])
            clearBulkSelection()
            toast.success(t('media.filesDeletedCount', { count: successCount }))
          }

          if (failedCount > 0) {
            toast.error(
              t('media.filesFailed', {
                count: failedCount,
                reason: getActionErrorMessage(lastError),
              })
            )
            throw new Error('bulk media delete partial failure')
          }
        } finally {
          setIsBulkDeleting(false)
        }
      },
    })
  }

  const ViewComponent =
    viewMode === 'list'
      ? PreviewsListView
      : viewMode === 'grid-sm'
        ? PreviewsGridSmallView
        : PreviewsGridLargeView

  const handleMediaTypeFilterChange = useCallback(
    (value: 'all' | 'image' | 'video' | 'document') => {
      startTransition(() => {
        setMediaTypeFilter(value)
      })
    },
    []
  )

  const handleViewModeChange = useCallback((value: ViewMode) => {
    startTransition(() => {
      setViewMode(value)
    })
  }, [])

  const mediaPreviewContextValue = useMemo(
    () => ({
      mediaCount: media.length,
      isUploading,
      mediaTypeFilter: effectiveMediaTypeFilter,
      isMediaTypeFilterLocked,
      setMediaTypeFilter: handleMediaTypeFilterChange,
      searchTerm,
      setSearchTerm,
      viewMode,
      setViewMode: handleViewModeChange,
      isSelected: (id: string) => bulkSelectedIds.has(id) || (selectedMediaIds?.has(id) ?? false),
      selectionMode,
      bulkSelectedIds,
      bulkSelectedCount,
      canBulkSelect,
      canUpdateSelection,
      canDeleteSelection,
      areAllVisibleSelected,
      onMediaClick: handleMediaClick,
      onToggleBulkSelection: toggleBulkSelection,
      onSelectVisible: selectVisible,
      onToggleSelectAllVisible: toggleSelectAllVisible,
      onRequestSelect,
      onRequestBulkDelete: () => {
        void handleConfirmBulkDelete()
      },
      onRequestBulkMove,
      onRequestBulkReimport,
      onClearSelection: clearBulkSelection,
      onRequestEdit,
      onRequestImageEdit,
      isReplacing: (id: string) => replacingId === id,
      onRequestReplace,
      canReimportWithOptimization: optimizeEnabled,
      isReimporting: (id: string) => reimportingIds.has(id),
      onRequestReimport,
      onRequestMove,
      onRequestDelete,
      renderPreview,
      formatFileSize,
    }),
    [
      media.length,
      isUploading,
      effectiveMediaTypeFilter,
      isMediaTypeFilterLocked,
      handleMediaTypeFilterChange,
      searchTerm,
      viewMode,
      handleViewModeChange,
      selectionMode,
      bulkSelectedIds,
      bulkSelectedCount,
      canBulkSelect,
      canUpdateSelection,
      canDeleteSelection,
      areAllVisibleSelected,
      selectedMediaIds,
      handleMediaClick,
      toggleBulkSelection,
      selectVisible,
      toggleSelectAllVisible,
      onRequestSelect,
      onRequestBulkMove,
      onRequestBulkReimport,
      clearBulkSelection,
      onRequestEdit,
      onRequestImageEdit,
      replacingId,
      onRequestReplace,
      optimizeEnabled,
      reimportingIds,
      onRequestReimport,
      onRequestMove,
      onRequestDelete,
      renderPreview,
    ]
  )

  return (
    <div
      className={cn(
        'flex min-h-0 w-full flex-col',
        isModal ? 'h-full overflow-hidden' : 'h-auto max-lg:h-auto lg:h-full'
      )}
    >
      <MediaPreviewProvider value={mediaPreviewContextValue}>
        <input
          ref={replaceInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          tabIndex={-1}
          onChange={handleReplacementFileChange}
        />
        <FileUpload
          value={files}
          onValueChange={setFiles}
          onUpload={handleUpload}
          onFileReject={onFileReject}
          maxFiles={20}
          className={cn(
            'relative flex min-h-0 w-full flex-1 flex-col p-1',
            isModal ? 'overflow-hidden' : 'max-lg:h-auto max-lg:overflow-visible lg:overflow-hidden'
          )}
          multiple
          disabled={isUploading || !canCreate}
        >
          <div className="shrink-0 space-y-3">
            <PreviewsToolbar>
              <div className="flex w-full flex-wrap gap-2 p-1" data-tour="media-folders">
                <Button
                  variant="outline"
                  disabled={isCreatingFolder || !canCreate}
                  size="lg"
                  className="justify-start"
                  onClick={() => {
                    setIsCreateFolderDialogOpen(true)
                  }}
                >
                  <FolderPlus className="size-4" />
                  <span className="truncate">{t('media.createFolder')}</span>
                </Button>
                {showChildFoldersSkeleton
                  ? Array.from({ length: 4 }).map((_, index) => (
                      <div
                        key={`child-folder-skeleton-${index}`}
                        className="flex items-center gap-2 rounded-lg border bg-card p-2"
                      >
                        <Skeleton className="h-7 w-7 rounded-md" />
                        <Skeleton className="h-4 flex-1" />
                      </div>
                    ))
                  : childFoldersData?.items?.length
                    ? childFoldersData.items.map((folder) => (
                        <ContextMenu key={folder._id}>
                          <ContextMenuTrigger asChild>
                            <Button
                              type="button"
                              variant="outline"
                              size="lg"
                              className="justify-start data-[state=open]:bg-accent/60 data-[state=open]:ring-1 data-[state=open]:ring-primary/30"
                              onClick={() => setCurrentFolderId(folder._id)}
                            >
                              <Folder className="size-4" />
                              <span className="truncate">{folder.name}</span>
                            </Button>
                          </ContextMenuTrigger>
                          <MediaContextMenuContent item={folder} />
                        </ContextMenu>
                      ))
                    : null}
              </div>
            </PreviewsToolbar>

            <FileUploadList>
              {files.map((file) => (
                <FileUploadItem key={file.name + file.lastModified} value={file}>
                  <FileUploadItemPreview />
                  <div className="min-w-0 flex-1">
                    <FileUploadItemMetadata />
                    <FileUploadItemProgress className="mt-2" />
                  </div>
                  <FileUploadItemDelete className="rounded-md p-1 hover:bg-accent/40">
                    <X className="size-4" />
                  </FileUploadItemDelete>
                </FileUploadItem>
              ))}
            </FileUploadList>
          </div>

          <FileUploadDropzone
            asChild
            tabIndex={-1}
            onClick={(event) => event.preventDefault()}
            className={cn(
              'group/dropzone relative min-h-0 w-full flex-1 items-stretch justify-start gap-0 rounded-xl border border-transparent p-0 hover:bg-transparent! focus-visible:bg-transparent! data-dragging:border-primary/40 data-dragging:bg-transparent!',
              isModal
                ? 'overflow-hidden'
                : 'max-lg:flex-none max-lg:overflow-visible lg:overflow-hidden'
            )}
          >
            <div
              className={cn(
                'relative min-h-0 w-full items-stretch justify-start overflow-x-hidden p-1',
                isModal
                  ? 'overflow-y-auto overscroll-contain scrollbar-thin'
                  : 'max-lg:overflow-y-visible lg:overflow-y-auto lg:overscroll-contain lg:scrollbar-thin'
              )}
              data-tour="media-grid"
            >
              <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-xl bg-background/50 opacity-0 backdrop-blur transition-opacity duration-200 ease-out group-data-dragging/dropzone:opacity-100">
                <div className="flex flex-col items-center gap-1 text-center">
                  <div className="flex items-center justify-center rounded-full border p-2.5">
                    <Upload className="size-6 text-muted-foreground" />
                  </div>
                  <p className="font-medium text-sm">{t('media.dragDropFiles')}</p>
                  <p className="text-muted-foreground text-xs">{t('media.uploadLimits')}</p>
                </div>
              </div>

              {showMediaSkeleton ? <PreviewsViewLoader viewMode={viewMode} /> : null}

              {!showMediaSkeleton && media.length === 0 ? (
                <PageState variant="empty" className="w-full p-8 text-center">
                  {trimmedSearch ? t('media.noSearchResults') : t('media.emptyFolder')}
                </PageState>
              ) : null}

              {!showMediaSkeleton && media.length > 0 ? <ViewComponent media={media} /> : null}
              <PreviewsSelectionToolbar />
            </div>
          </FileUploadDropzone>
        </FileUpload>

        <MediaDeleteDialog
          target={deleteTarget}
          isLoading={deleteMutation.isPending || deleteFolderMutation.isPending}
          onClose={() => setDeleteTarget(null)}
          onConfirm={handleConfirmDelete}
        />

        <MediaEditDialog
          target={editTarget}
          value={editName}
          isLoading={updateMutation.isPending}
          onValueChange={setEditName}
          onClose={() => setEditTarget(null)}
          onConfirm={handleConfirmEdit}
        />

        <MediaMoveDialog
          target={moveTarget}
          folders={folderOptions}
          value={destinationFolderId}
          isLoading={isMoving || updateMutation.isPending}
          onValueChange={setDestinationFolderId}
          onClose={() => {
            setMoveTarget(null)
            setDestinationFolderId('')
          }}
          onConfirm={() => void handleConfirmMove()}
        />

        <MediaImageEditorDialog
          target={imageEditTarget}
          imageUrl={imageEditUrl}
          isSaving={isSavingImageEdit}
          onClose={() => {
            setImageEditTarget(null)
            setImageEditUrl('')
          }}
          onSave={handleSaveImageEdit}
        />

        <MediaCreateFolderDialog
          open={isCreateFolderDialogOpen}
          value={newFolderName}
          isLoading={isCreatingFolder}
          onValueChange={setNewFolderName}
          onClose={() => {
            setIsCreateFolderDialogOpen(false)
            setNewFolderName('')
          }}
          onConfirm={handleConfirmCreateFolder}
        />

        <ExpandedPreviewDialog
          preview={expandedPreview}
          previewUrl={expandedPreviewUrl}
          isSaving={updateMutation.isPending}
          onClose={() => setExpandedPreview(null)}
          onSaveDetails={handleSavePreviewDetails}
          onSelectPoster={handleSelectPoster}
          onRemovePoster={handleRemovePoster}
          onGeneratePoster={handleGeneratePoster}
          isGeneratingPoster={generatePosterMutation.isPending}
        />
      </MediaPreviewProvider>
    </div>
  )
}
