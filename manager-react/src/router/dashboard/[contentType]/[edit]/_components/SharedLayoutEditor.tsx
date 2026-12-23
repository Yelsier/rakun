'use client'

import { isUserOwner } from '@rakun-kit/core/client'

import { useEffect, useRef, useState } from 'react'
import type { EncodedContentType } from '@rakun-kit/core/client'
import { toast } from 'sonner'

import ContentTypeEdit from '../ContentTypeEdit'
import type { FieldRef } from '../ContentTypeEdit'
import type { FieldValue } from '../_fields/shared'
import { VisualEditorDisabled, useVisualSnapshot } from '../_context/VisualEditorContext'
import { resolveVisualModule } from '../_context/visual-editor-store'
import { useEditPageContext } from '../_context/EditPageContext'
import { useManagerMutation, useManagerQuery } from '@/client/react'
import {
  ContentCollaborationProvider,
  useContentCollaboration,
} from '@/collaboration/ContentCollaborationProvider'
import { Button } from '@/components/ui/button'
import Loading from '@/components/loading'
import ErrorMessage, { extractErrorProps } from '@/components/error'
import UnauthorizedMessage from '@/components/unauthorized'
import { useTranslations } from '@/i18n'
import { useSession } from '@/state/session'
import { getEncodedContentPermissions } from '@/state/permissions'
import { getActionErrorMessage } from '@/helpers/get-action-error-message'
import { useConfirm } from '@/components/confirm'
import { cn } from '@/lib/utils'

type SharedLayoutEditorVariant = 'card' | 'panel'

const SharedLayoutForm = ({
  contentType,
  documentId,
  data,
  onSaved,
  revision,
  variant,
}: {
  contentType: EncodedContentType
  documentId: string
  data: Record<string, unknown>
  onSaved: () => void
  revision: number
  variant: SharedLayoutEditorVariant
}) => {
  const t = useTranslations()
  const form = useRef<FieldRef>(null)
  const collaboration = useContentCollaboration()!
  const save = useManagerMutation('manager.contentCollaboration.save')
  const confirm = useConfirm()
  const [discarding, setDiscarding] = useState(false)
  const saveChanges = async () => {
    const value = form.current?.getValue()
    if (!value || typeof value !== 'object' || '_error' in value) return
    try {
      await collaboration.flush()
      const saved = await save.mutateAsync({ contentType: contentType.name, documentId })
      const revision =
        saved.document && typeof saved.document === 'object' && '_revision' in saved.document
          ? saved.document._revision
          : undefined
      collaboration.setSavedStateVector(
        saved.savedStateVector,
        typeof revision === 'number' || typeof revision === 'string' ? revision : undefined
      )
      toast.success(t('contentEdit.updatedSuccessfully'))
      onSaved()
    } catch (error) {
      toast.error(getActionErrorMessage(error, t('contentEdit.couldNotSaveDocument')))
    }
  }
  const discard = async () => {
    setDiscarding(true)
    try {
      await collaboration.discardChanges()
    } catch (error) {
      toast.error(getActionErrorMessage(error, t('contentEdit.couldNotSaveDocument')))
    } finally {
      setDiscarding(false)
    }
  }
  return (
    <div
      className={cn(
        '@container/shared-module space-y-4',
        variant === 'card' && 'rounded-md border p-3'
      )}
    >
      <p className="text-xs text-muted-foreground">{t('contentEdit.sharedLayoutWarning')}</p>
      <div className="space-y-3">
        <p role="status" className="text-xs text-muted-foreground">
          {t(
            collaboration.status === 'synced'
              ? 'contentEdit.sharedLayoutSaved'
              : 'contentEdit.sharedLayoutPending'
          )}
        </p>
        <div
          className="grid grid-cols-1 gap-2 @sm/shared-module:grid-cols-2"
          data-rakun-shared-module-actions
        >
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-auto min-h-8 w-full min-w-0 whitespace-normal"
            disabled={save.isPending || discarding}
            onClick={() =>
              void confirm({
                title: t('contentEdit.discardChangesTitle'),
                description: t('contentEdit.discardChangesDescription'),
                confirmLabel: t('contentEdit.discardChanges'),
                variant: 'destructive',
                onConfirm: discard,
              })
            }
          >
            {t('contentEdit.discardChanges')}
          </Button>
          <Button
            type="button"
            size="sm"
            className="h-auto min-h-8 w-full min-w-0 whitespace-normal"
            loading={save.isPending}
            disabled={discarding}
            onClick={() => void saveChanges()}
          >
            {t('contentEdit.saveSharedModule')}
          </Button>
        </div>
      </div>
      <ContentTypeEdit
        key={revision}
        id={`layout:${contentType.name}:${documentId}`}
        contentType={contentType}
        defaultData={data as Record<string, FieldValue>}
        ref={form}
        collaborative
      />
    </div>
  )
}

export const SharedLayoutEditor = ({
  contentTypeName,
  documentId,
  onSaved,
  variant = 'card',
}: {
  contentTypeName: string
  documentId: string
  onSaved: () => void
  variant?: SharedLayoutEditorVariant
}) => {
  const t = useTranslations()
  const types = useManagerQuery({ name: 'manager.contentTypes', input: undefined })
  const contentType = (types.data as EncodedContentType[] | undefined)?.find(
    (type) => type.name === contentTypeName
  )
  const { hasAnyPermission, user } = useSession()
  const readPermissions = contentType
    ? getEncodedContentPermissions(contentType, ['own', 'readAny', 'updateAny'])
    : []
  const readable =
    !!contentType && (readPermissions.length === 0 || hasAnyPermission(readPermissions))
  const document = useManagerQuery({
    name: 'manager.get',
    input: { contentType: contentTypeName, id: documentId },
    enabled: readable,
  })
  if (types.error || document.error)
    return <ErrorMessage {...extractErrorProps(types.error ?? document.error)} />
  if (!contentType || (readable && document.isPending)) return <Loading compact />
  if (!readable) return <UnauthorizedMessage neededPermission={readPermissions} anyPermission />
  const data = document.data as Record<string, unknown> | undefined
  if (!data) return <Loading compact />
  const updatePermissions = getEncodedContentPermissions(
    contentType,
    isUserOwner(data, user?._id ?? '') ? ['own', 'updateAny'] : ['updateAny']
  )
  if (updatePermissions.length && !hasAnyPermission(updatePermissions))
    return <UnauthorizedMessage neededPermission={updatePermissions} anyPermission />
  return (
    <VisualEditorDisabled>
      <ContentCollaborationProvider
        key={`${contentTypeName}:${documentId}`}
        contentType={contentTypeName}
        documentId={documentId}
        fieldRootId={`layout:${contentTypeName}:${documentId}`}
        initialData={data}
      >
        {({ data, ready, error, revision }) =>
          !ready ? (
            error ? (
              <ErrorMessage
                _tag="CollaborationUnavailable"
                message={t('contentEdit.collaborationUnavailable')}
              />
            ) : (
              <Loading compact />
            )
          ) : (
            <SharedLayoutForm
              contentType={contentType}
              documentId={documentId}
              data={data}
              onSaved={onSaved}
              revision={revision}
              variant={variant}
            />
          )
        }
      </ContentCollaborationProvider>
    </VisualEditorDisabled>
  )
}

/** Referenced page modules use the same explicit independent document scope. */
export const SelectedSharedModuleEditor = ({
  moduleItemId,
  ...props
}: {
  moduleItemId: string
  contentTypeName: string
  documentId: string
}) => {
  const { previewState } = useEditPageContext()
  const snapshot = useVisualSnapshot()
  const selected =
    resolveVisualModule(snapshot.groups, snapshot.selectedId)?.item.id === moduleItemId
  const [opened, setOpened] = useState(false)
  useEffect(() => {
    if (selected) setOpened(true)
  }, [selected])
  return opened ? (
    <SharedLayoutEditor
      {...props}
      onSaved={() => {
        void previewState.handlePreview({ automatic: true })
      }}
    />
  ) : null
}
