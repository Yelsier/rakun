export const productEditorPermissions = [
  'content.Product.own',
  'content.Product.readAny',
  'content.Product.updateAny',
  'content.Product.transfer',
  'content.Media.own',
  'content.Media.readAny',
  'content.Media.transfer',
]

export const tenantCeiling = [
  ...productEditorPermissions,
  'content.Product.deleteAny',
  'content.Page.own',
  'content.Page.readAny',
  'content.Catalog.own',
  'content.Catalog.readAny',
  'tenant.roles.manage',
  'tenant.members.manage',
  'tenant.routes.manage',
]

export const readerPermissions = ['content.Product.readAny', 'content.Media.readAny']
