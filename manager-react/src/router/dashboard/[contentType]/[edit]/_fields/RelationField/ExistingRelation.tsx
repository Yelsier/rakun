import { ContentOptionLabel } from '@/components/content-option-label'
import { useContentOptions } from '@/hooks/use-content-options'
import { useState } from 'react'
import type { RelationExistingDefaltData, RelationFieldValue } from '@rakun-kit/core/client'

import type { RelationPropsRef } from '.'
import Loading from '../../../../../../components/loading'
import { FieldWrapper } from '../shared/FieldWrapper'

import ErrorMessage, { extractErrorProps } from '@/components/error'
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from '@/components/ui/shadcn-io/combobox'
import { decodeCamelCase } from '@/helpers/decodeCamelCase'
import { useEditErrorStore } from '@/hooks/app-store'

const isRelationExistingDefaultData = (
  data: RelationFieldValue
): data is RelationExistingDefaltData => {
  return data?.type === 'existing'
}

const ExistingRelation: React.FC<RelationPropsRef> = ({ ref, ...props }) => {
  const [value, setValue] = useState<string>(
    isRelationExistingDefaultData(props.defaultData as RelationFieldValue)
      ? (props.defaultData as RelationExistingDefaltData)?._id
      : ''
  )
  const { removeRelatedErrors } = useEditErrorStore()

  const getValue = () => {
    return value
      ? {
          type: 'existing',
          _id: value,
          contentType: props.contentType.name,
        }
      : null
  }

  const { data, error, isPending, options, hasThumbnail } = useContentOptions(props.contentType)
  const values = options.map((option) => ({
    ...option,
    display: <ContentOptionLabel option={option} />,
  }))

  return (
    <FieldWrapper id={props.id} errors={[]} getValue={getValue} getState={getValue} ref={ref}>
      {error ? (
        <ErrorMessage {...extractErrorProps(error)} />
      ) : !data || isPending ? (
        <Loading compact />
      ) : (
        <Combobox
          value={value ?? ''}
          onValueChange={(nextValue) => {
            setValue(nextValue)
            removeRelatedErrors(props.id)
          }}
          data={values}
          type={decodeCamelCase(props.contentType.name)}
        >
          <ComboboxTrigger
            className={hasThumbnail ? 'h-11 w-full px-3' : 'w-full'}
            placeholder={props.dynamicFallbackPlaceholder}
          />
          <ComboboxContent>
            <ComboboxInput placeholder={props.dynamicFallbackPlaceholder} />
            <ComboboxEmpty />
            <ComboboxList>
              <ComboboxGroup>
                {values.map((v) => (
                  <ComboboxItem keywords={[v.label]} key={v.value} value={v.value}>
                    {v.display}
                  </ComboboxItem>
                ))}
              </ComboboxGroup>
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
      )}
    </FieldWrapper>
  )
}

export default ExistingRelation
