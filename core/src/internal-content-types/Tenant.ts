import ContentType from '../lib/ContentType'
import { Fields } from '../lib/fields'

export const Tenant = new ContentType({
  name: 'Tenant',
  ownership: false,
  permissions: false,
  fields: {
    name: Fields.string().required(),
    activeWrites: Fields.array(Fields.string()).optional(),
    deleting: Fields.boolean().optional(),
    deletionToken: Fields.string().optional(),
    ceiling: Fields.array(Fields.string()).required(),
    revision: Fields.number().required(),
    // Grants made before a cut cannot return during a concurrent raise.
    permissionCuts: Fields.array(Fields.string()).optional(),
  },
}).hideFromManager()
