import ContentType from '../lib/ContentType'
import { Fields } from '../lib/fields'

export const TenantMembership = new ContentType({
  name: 'TenantMembership',
  ownership: false,
  permissions: false,
  fields: {
    userId: Fields.string().type('Id').required(),
    roleId: Fields.string().type('Id').required(),
    active: Fields.boolean().required(),
    invitationId: Fields.string().type('Id').optional(),
  },
  uniques: [['tenantId', 'userId']],
}).hideFromManager()
