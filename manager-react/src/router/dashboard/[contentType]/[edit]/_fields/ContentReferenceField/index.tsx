import type { RefAttributes } from 'react'
import type z from 'zod'
import type { FieldUIType } from '@rakun-kit/core/client'
import type { EncodedContentReferenceField } from '@rakun-kit/core/client'

import type { FieldRef } from '../../ContentTypeEdit'
import MissingUI from '../Missing'
import { DefaultProps } from '../shared'
import ContentReferenceMultiSelectUI from './ContentReferenceMultiSelectUI'
import ContentReferenceSelectUI from './ContentReferenceSelectUI'

import { useContentOptions } from '@/hooks/use-content-options'

export type ContentReferenceProps = EncodedContentReferenceField & DefaultProps

export type ContentReferencePropsRef = ContentReferenceProps &
  RefAttributes<FieldRef>

const typeMap: {
  [key in z.infer<typeof FieldUIType>]?: React.FC<ContentReferencePropsRef>
} = {
  ContentTypeSelect: ContentReferenceSelectUI,
  ContentTypeMultiSelect: ContentReferenceMultiSelectUI,
}

export const useContentReferenceOptions = (
  contentType: EncodedContentReferenceField['contentType'],
) => {
  const { options, hasThumbnail } = useContentOptions(contentType)

  return {
    contentTypeName: contentType.name,
    hasThumbnail,
    options,
  }
}

const ContentReferenceField = (
  config: ContentReferencePropsRef,
): React.ReactElement => {
  const FieldComponent = typeMap[config.config.ui]

  if (!FieldComponent) {
    return <MissingUI field={config.config} />
  }

  return <FieldComponent {...config} />
}

export default ContentReferenceField
