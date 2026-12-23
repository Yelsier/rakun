import ListContents from './list'

export const ManagerContentTypeListScreen = ({
  title,
  contentType,
  fields,
  documentVisibility,
  hasPageRoutes,
  thumbnailField,
}: {
  title?: string
  contentType: string
  fields?: string[]
  documentVisibility?: boolean
  hasPageRoutes?: boolean
  thumbnailField?: string
}) => (
  <ListContents
    title={title}
    contentType={contentType}
    fields={fields}
    thumbnailField={thumbnailField}
    documentVisibility={documentVisibility}
    hasPageRoutes={hasPageRoutes}
  />
)
