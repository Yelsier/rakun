import ListContents from './list'

export const ManagerContentTypeListScreen = ({
  title,
  contentType,
  fields,
  documentVisibility,
  hasPageRoutes,
}: {
  title?: string
  contentType: string
  fields?: string[]
  documentVisibility?: boolean
  hasPageRoutes?: boolean
}) => (
  <ListContents
    title={title}
    contentType={contentType}
    fields={fields}
    documentVisibility={documentVisibility}
    hasPageRoutes={hasPageRoutes}
  />
)
