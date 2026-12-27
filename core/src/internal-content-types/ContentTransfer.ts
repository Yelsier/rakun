import ContentType from '../lib/ContentType'
import {
  Fields,
  createField,
  defaultFieldState,
  sameSchemas,
  withFieldModifiers,
  type FieldLike,
  type FieldState,
  type FieldWithModifiers,
  type WithFieldState,
} from '../lib/fields'
import { OwnerSchema, type Owner } from '../lib/ownership'

const partyMeta = {
  type: 'Relation',
  ui: 'ContentType',
  capabilities: { valueKind: 'object' },
} as const
const partyField = <State extends FieldState>(
  state: State
): FieldWithModifiers<FieldLike<Owner, Owner, Owner, typeof partyMeta, State>> => {
  const field = createField({ meta: partyMeta, state, schemas: sameSchemas(() => OwnerSchema) })
  return withFieldModifiers({
    field,
    rebuild: <NextState extends FieldState>(nextState: NextState) =>
      partyField(nextState) as WithFieldState<typeof field, NextState>,
  })
}

// Snapshots are deliberately not stored here. The proposal authorizes only the
// exact current family fingerprint, never access to historical source records.
export const ContentTransfer = new ContentType({
  name: 'ContentTransfer',
  ownership: false,
  permissions: false,
  fields: {
    contentType: Fields.string().required(),
    familyId: Fields.string().type('Id').required(),
    sourceOwner: partyField(defaultFieldState),
    recipient: partyField(defaultFieldState),
    documentIds: Fields.array(Fields.string().type('Id')).required(),
    acceptedBy: Fields.string().type('Id').optional(),
    resolvedAt: Fields.date().type('DateTime').optional(),
    requestedBy: Fields.string().type('Id').required(),
    status: Fields.select([
      'pending',
      'accepted',
      'invalidated',
      'cancelled',
      'declined',
    ]).required(),
    version: Fields.string().required(),
  },
}).hideFromManager()
