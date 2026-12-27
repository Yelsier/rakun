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
import { z } from 'zod'
import { transferManifestEntry } from '../transfers/contracts'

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

const manifestMeta = { type: 'List', ui: 'List', capabilities: { valueKind: 'array' } } as const
type Manifest = z.infer<typeof transferManifestEntry>[]
const manifestField = <State extends FieldState>(
  state: State
): FieldWithModifiers<FieldLike<Manifest, Manifest, Manifest, typeof manifestMeta, State>> => {
  const field = createField({
    meta: manifestMeta,
    state,
    schemas: sameSchemas(() => z.array(transferManifestEntry)),
  })
  return withFieldModifiers({
    field,
    rebuild: <NextState extends FieldState>(nextState: NextState) =>
      manifestField(nextState) as WithFieldState<typeof field, NextState>,
  })
}

// Proposals contain identities/fingerprints, never source history. File journals
// and moved-source archives are separate private operational collections.
export const ContentTransfer = new ContentType({
  name: 'ContentTransfer',
  ownership: false,
  permissions: false,
  fields: {
    contentType: Fields.string().required(),
    familyId: Fields.string().type('Id').required(),
    destinationTenantId: Fields.string().type('Id').optional(),
    manifest: manifestField(defaultFieldState).optional(),
    packageVersion: Fields.string().optional(),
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
