import ContentType from '../lib/ContentType'
import { Fields } from '../lib/fields'

export const TenantRouteMapping = new ContentType({
  name: 'TenantRouteMapping',
  ownership: false,
  permissions: false,
  fields: {
    routeId: Fields.string().type('Id').required(),
    // No slug means the tenant uses the application's shared detail route.
    pageId: Fields.string().type('Id').optional(),
    slug: Fields.string().optional(),
    revision: Fields.number().required(),
  },
  uniques: [['tenantId', 'routeId']],
}).hideFromManager()
