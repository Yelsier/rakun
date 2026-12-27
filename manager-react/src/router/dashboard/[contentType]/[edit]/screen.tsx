'use client'


import { lazy, Suspense } from 'react'

import type { EncodedContentType, Permission } from '@rakun-kit/core/client'
import type { FieldValue } from './_fields/shared'

import { useManagerQuery } from '@/client/react'
import ErrorMessage from '@/components/error'
import Loading from '@/components/loading'
import UnauthorizedMessage from '@/components/unauthorized'
import { useSession } from '@/state/session'
import type { ManagerPreviewConfig } from '@/router/shared/types'
import { ContentCollaborationProvider } from '@/collaboration/ContentCollaborationProvider'
import { useTranslations } from '@/i18n'

const EditPage = lazy(() => import('./edit'))

export const ManagerContentTypeEditScreen = ({
  contentType,
  id,
  preview,
  siteUrl,
}: {
  contentType?: EncodedContentType
  id: string
  preview?: ManagerPreviewConfig
  siteUrl?: string
}) => {
  const t = useTranslations()
  const { owns, hasAnyPermission, hasPermissions } = useSession()
  const itemQuery = useManagerQuery({
    name: 'manager.get',
    input: contentType
      ? {
          contentType: contentType.name,
          id,
        }
      : ({
          contentType: '',
          id,
        } as never),
    enabled: !!contentType,
  })

  if (!contentType) {
    return (
      <ErrorMessage
        message={t('common.contentTypeNotFound')}
        _tag='NotFound'
      />
    )
  }

  const neededPermissions: Permission[] = [
    `content.${contentType.name}.own` as Permission,
    `content.${contentType.name}.updateAny` as Permission,
  ]

  if (!hasAnyPermission(neededPermissions)) {
    return (
      <UnauthorizedMessage neededPermission={neededPermissions} anyPermission />
    )
  }

  if (itemQuery.isError) {
    return <ErrorMessage _tag="LoadError" message={t('spaces.loadError')} />
  }
  if (itemQuery.isLoading || !itemQuery.data) {
    return <Loading />
  }

  const defaultData = itemQuery.data as Record<string, FieldValue> & {
    owner?: unknown
  }

  if (
    !owns(defaultData) &&
    !hasPermissions([`content.${contentType.name}.updateAny` as Permission])
  ) {
    return (
      <UnauthorizedMessage
        message={t('spaces.notOwner')}
        neededPermission={[`content.${contentType.name}.updateAny` as Permission]}
      />
    )
  }

  return (
    <ContentCollaborationProvider
      key={`${contentType.name}:${id}`}
      contentType={contentType.name}
      documentId={id}
      initialData={defaultData as Record<string, unknown>}
    >
      {({ data, error, ready }) => {
        if (error && !ready) {
          return (
            <ErrorMessage
              _tag="CollaborationUnavailable"
              message={t('contentEdit.collaborationUnavailable')}
            />
          )
        }
        if (!ready) return <Loading />

        return (
          <Suspense fallback={<Loading />}>
            <EditPage
              defaultData={data as Record<string, FieldValue>}
              contentType={contentType}
              preview={preview}
              siteUrl={siteUrl}
              onAfterRestore={() => itemQuery.refetch()}
            />
          </Suspense>
        )
      }}
    </ContentCollaborationProvider>
  )
}
