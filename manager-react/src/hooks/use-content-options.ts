import { getListField } from '@rakun-kit/core/client'
import type { EncodedContentType, FileFieldOutput } from '@rakun-kit/core/client'

import { useManagerQuery } from '@/client/react'
import { useLanguage } from '@/lib/providers/language/LanguageClientProvider'

export type ContentOption = {
  value: string
  label: string
  image?: FileFieldOutput | null
}

export const useContentOptions = (
  contentType?: Pick<EncodedContentType, 'name' | 'listFields' | 'thumbnailField'>
) => {
  const { getTranslation } = useLanguage()
  const labelField = contentType?.listFields?.[0] || '_id'
  const thumbnailField = contentType?.thumbnailField
  const query = useManagerQuery({
    name: 'manager.list',
    input: {
      contentType: contentType?.name ?? '',
      query: {
        options: {
          limit: 'all',
          fields: [...new Set([labelField, ...(thumbnailField ? [thumbnailField, '_type'] : [])])],
        },
      },
    },
    enabled: !!contentType,
  })

  const data = query.data as
    | { items?: Array<Record<string, unknown> & { _id: string }> }
    | undefined
  const options: ContentOption[] = (data?.items ?? []).map((item) => ({
    value: item._id,
    label: String(getTranslation(getListField(item, [labelField])) || item._id),
    image: thumbnailField
      ? (getTranslation(item[thumbnailField] as FileFieldOutput) ?? null)
      : undefined,
  }))

  return { ...query, options, hasThumbnail: !!thumbnailField }
}
