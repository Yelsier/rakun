import ContentType from '../lib/ContentType'
import { Fields } from '../lib/fields'

export const TenantRole = new ContentType({
  name: 'TenantRole',
  ownership: false,
  permissions: false,
  fields: {
    name: Fields.string().required(),
    permissions: Fields.array(Fields.string()).required(),
    ceilingRevision: Fields.number().required(),
  },
  uniques: [['tenantId', 'name']],
}).hideFromManager()
