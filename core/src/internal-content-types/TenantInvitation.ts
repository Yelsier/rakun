import ContentType from '../lib/ContentType'
import { Fields } from '../lib/fields'

export const TenantInvitation = new ContentType({
  name: 'TenantInvitation',
  ownership: false,
  permissions: false,
  fields: {
    invitedBy: Fields.string().type('Id').required(),
    userId: Fields.string().type('Id').required(),
    roleId: Fields.string().type('Id').required(),
    status: Fields.select(['pending', 'accepted', 'revoked']).required(),
    expiresAt: Fields.date().type('DateTime').required(),
  },
}).hideFromManager()
