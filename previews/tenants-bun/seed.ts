import { MongoClient, ObjectId, type Db, type Document } from 'mongodb'
import {
  ensureRakunBootstrap,
  ensureRakunInitialized,
  getMediaService,
  getPermissionList,
  recordEvent,
  shutdownRakun,
} from '@rakun-kit/core'
import { regenerateAllRoutesMap } from '@rakun-kit/core/api-utils'

import { bootstrap } from './rakun.config'
import { accounts, seedId } from './fixtures'
import { managerAs } from './manager-client'
import { productEditorPermissions, readerPermissions, tenantCeiling } from './src/rakun/permissions'

const existing = (contentType: string, _id: ObjectId) => ({ type: 'existing', contentType, _id })

const upsert = async (
  db: Db,
  name: string,
  _id: ObjectId,
  data: Document,
  onInsert: Document = {}
) => {
  const document = await db.collection(name).findOneAndUpdate(
    { _id },
    {
      $set: { ...data, _type: name, updatedAt: new Date() },
      $setOnInsert: { ...onInsert, createdAt: new Date() },
      $inc: { _revision: 1 },
    },
    { upsert: true, returnDocument: 'after' }
  )
  if (!document) throw new Error(`Failed to seed ${name}`)
  return document
}

const seed = async (db: Db) => {
  const language = await upsert(db, 'Language', seedId(1), {
    code: 'en',
    name: 'English',
    default: true,
  })
  const adminRole = await upsert(db, 'ManagerRole', seedId(10), {
    name: 'Tenant preview administrator',
    permissions: getPermissionList(),
  })
  const editorRole = await upsert(db, 'ManagerRole', seedId(11), {
    name: 'Tenant preview personal editor',
    permissions: [
      'content.Product.own',
      'content.Product.transfer',
      'content.Media.own',
      'content.Media.transfer',
    ],
  })
  const operatorRole = await upsert(db, 'ManagerRole', seedId(12), {
    name: 'Tenant preview operator',
    permissions: ['tenants.accessAny'],
  })
  const guestRole = await upsert(db, 'ManagerRole', seedId(13), {
    name: 'Tenant preview guest',
    permissions: [],
  })
  for (const [key, account] of Object.entries(accounts)) {
    const role =
      key === 'admin'
        ? adminRole
        : key === 'operator'
          ? operatorRole
          : key === 'guest'
            ? guestRole
            : editorRole
    const current = await db.collection('ManagerUser').findOne({ _id: account.id })
    await upsert(
      db,
      'ManagerUser',
      account.id,
      {
        user: account.name,
        email: account.email,
        role: existing('ManagerRole', role._id),
      },
      {
        password:
          current?.password ??
          (await Bun.password.hash('tenants123', { algorithm: 'bcrypt', cost: 10 })),
        twoFactorEnabled: false,
      }
    )
  }

  const admin = managerAs(accounts.admin.id.toString())
  const tenants: Record<string, string> = {}
  const editorRoles: Record<string, string> = {}
  for (const name of ['Acme', 'Beta']) {
    let tenant = (await admin('manager.tenants.list', undefined)).find((item) => item.name === name)
    if (!tenant) {
      tenant = await admin('manager.tenants.create', {
        name,
        initialRoleName: 'Administrators',
        ceiling: tenantCeiling,
      })
    } else if (
      JSON.stringify([...tenant.ceiling].sort()) !== JSON.stringify([...tenantCeiling].sort())
    ) {
      const input = {
        tenantId: tenant.id,
        ceiling: tenantCeiling,
        expectedRevision: tenant.revision,
      }
      const impact = await admin('manager.tenants.ceiling.preview', input)
      await admin('manager.tenants.ceiling.apply', {
        ...input,
        affectedRoles: impact.affectedRoles,
      })
    }
    tenants[name] = tenant.id
    // This account has accessAny and no membership, so a previously trimmed
    // administrator role cannot prevent restoring the fixture roles.
    const local = managerAs(accounts.operator.id.toString(), tenant.id)
    for (const [roleName, permissions] of [
      ['Administrators', tenantCeiling],
      ['Editors', productEditorPermissions],
      ['Readers', readerPermissions],
    ] as const) {
      const current = (await local('manager.tenant.roles.list', undefined)).find(
        (role) => role.name === roleName
      )
      const role = await local('manager.tenant.roles.save', {
        id: current?.id,
        name: roleName,
        permissions: [...permissions],
      })
      if (roleName === 'Editors') editorRoles[name] = role.id
    }
    const roles = await local('manager.tenant.roles.list', undefined)
    const assignments =
      name === 'Acme'
        ? ([[accounts.ana, 'Editors']] as const)
        : ([
            [accounts.ana, 'Readers'],
            [accounts.bruno, 'Editors'],
          ] as const)
    for (const [account, roleName] of assignments) {
      const roleId = roles.find((role) => role.name === roleName)!.id
      const member = (await local('manager.tenant.members.list', undefined)).find(
        (item) => item.userId === account.id.toString() && item.active
      )
      if (member) {
        await local('manager.tenant.members.setRole', { userId: account.id.toString(), roleId })
      } else {
        const invitation = await local('manager.tenant.invitations.inviteAccount', {
          email: account.email,
          roleId,
        })
        await managerAs(account.id.toString())('manager.invitations.accept', { id: invitation.id })
      }
    }
  }

  const acme = managerAs(accounts.operator.id.toString(), tenants.Acme)
  const pending = (await acme('manager.tenant.invitations.list', undefined)).find(
    (item) =>
      item.userId === accounts.guest.id.toString() &&
      item.status === 'pending' &&
      Date.parse(item.expiresAt) > Date.now()
  )
  const guestMember = (await acme('manager.tenant.members.list', undefined)).some(
    (item) => item.userId === accounts.guest.id.toString() && item.active
  )
  if (!pending && !guestMember) {
    await acme('manager.tenant.invitations.inviteAccount', {
      email: accounts.guest.email,
      roleId: editorRoles.Acme,
    })
  }

  // Initialization can create routes before the first language exists. Give
  // this fixture's routes their explicit English bases after seeding English.
  for (const definition of bootstrap.routes ?? []) {
    await db
      .collection('Route')
      .updateOne(
        { contentType: definition.contentType, field: definition.field },
        { $set: { basePath: { _tag: 'Translatable', en: definition.defaultBasePath } } }
      )
  }
  const routes = await db.collection('Route').find({}).toArray()
  const pageRoute = routes.find((route) => route.contentType === 'Page' && route.field === 'slug')
  const productRoute = routes.find(
    (route) => route.contentType === 'Product' && route.field === 'slug'
  )
  if (!pageRoute || !productRoute) throw new Error('Configured preview routes are missing')

  const seedOwned = async (
    name: string,
    id: ObjectId,
    data: Document,
    tenantId?: string,
    author = accounts.admin.id
  ) => {
    const current = await db.collection(name).findOne({ _id: id })
    if (current && String(current.tenantId ?? '') !== (tenantId ?? '')) {
      throw new Error('A seed fixture changed space; use a fresh preview database')
    }
    return upsert(db, name, id, data, {
      ...(tenantId ? { tenantId: new ObjectId(tenantId) } : {}),
      owner: tenantId
        ? { type: 'tenant', id: new ObjectId(tenantId) }
        : { type: 'user', id: author },
      createdBy: author,
    })
  }
  const assign = async (route: Document, document: Document, tenantId?: string) => {
    await db.collection('RouteLocaleVariant').updateOne(
      { routeId: route._id, groupId: document._id, languageId: language._id },
      {
        $set: {
          _type: 'RouteLocaleVariant',
          routeId: route._id,
          routeKey: route.contentType === 'Page' ? 'pages' : 'products',
          contentType: route.contentType,
          groupId: document._id,
          documentId: document._id,
          languageId: language._id,
          ...(tenantId ? { tenantId: new ObjectId(tenantId) } : {}),
          updatedAt: new Date(),
        },
        $setOnInsert: { createdAt: new Date() },
      },
      { upsert: true }
    )
  }

  for (const [index, slug] of ['home', 'products'].entries()) {
    const page = await seedOwned('Page', seedId(30 + index), {
      title: { _tag: 'Translatable', en: 'Tenant product catalog' },
      slug: { _tag: 'Translatable', en: slug },
      _visibility: 'published',
      _trashed: false,
      _iterator: [
        {
          uid: `tenants-preview-${slug}`,
          name: 'Catalog',
          value: {
            type: 'new',
            data: {
              _type: 'Catalog',
              title: 'Tenant product catalog',
              body: 'Acme and Beta reuse this page. Each organization only lists its own published products.',
            },
          },
        },
      ],
    })
    await assign(pageRoute, page)
  }
  await db.collection('RouteSettings').updateOne(
    { key: 'default' },
    {
      $set: {
        _type: 'RouteSettings',
        homePage: existing('Page', seedId(30)),
        updatedAt: new Date(),
      },
      $setOnInsert: { key: 'default', createdAt: new Date() },
    },
    { upsert: true }
  )
  await regenerateAllRoutesMap()

  // Install mappings before inserting duplicate slugs in the different spaces.
  for (const [name, tenantId] of Object.entries(tenants)) {
    const local = managerAs(accounts.operator.id.toString(), tenantId)
    const current = (await local('manager.tenant.routes.list', undefined)).items.find(
      (mapping) => mapping.routeId === productRoute._id.toString()
    )
    await local('manager.tenant.routes.save', {
      id: current?.id,
      expectedRevision: current?.revision,
      routeId: productRoute._id.toString(),
      pageId: seedId(31).toString(),
      slug: name.toLowerCase(),
    })
  }

  for (const [index, name] of ['Personal', 'Acme', 'Beta'].entries()) {
    const tenantId = tenants[name]
    const author = name === 'Beta' ? accounts.bruno.id : accounts.ana.id
    const folder = await seedOwned(
      'MediaFolder',
      seedId(60 + index),
      {
        name: `${name} samples`,
        slug: `${name.toLowerCase()}-samples`,
        path: `${name.toLowerCase()}-samples`,
      },
      tenantId,
      author
    )
    const key = `private/tenants-preview/${name.toLowerCase()}.svg`
    const content = new TextEncoder().encode(
      `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="${['#54736a', '#b46b45', '#6269a4'][index]}"/><circle cx="160" cy="100" r="60" fill="#f3f5ef"/></svg>`
    )
    await getMediaService().rawAdapter.putObject({
      key,
      content,
      mime: 'image/svg+xml',
      access: 'private',
    })
    const image = await seedOwned(
      'Media',
      seedId(50 + index),
      {
        name: `${name} sample`,
        originalName: `${name.toLowerCase()}.svg`,
        key,
        mime: 'image/svg+xml',
        extension: 'svg',
        size: content.byteLength,
        width: 320,
        height: 200,
        access: 'private',
        status: 'uploaded',
        uploadedAt: new Date(),
        folder: existing('MediaFolder', folder._id),
      },
      tenantId,
      author
    )
    for (const [offset, visibility] of ['published', 'draft'].entries()) {
      const product = await seedOwned(
        'Product',
        seedId(40 + index * 2 + offset),
        {
          title: `${name} ${visibility === 'published' ? 'red table' : 'draft table'}`,
          slug: visibility === 'published' ? 'red-table' : 'draft-table',
          description: `${name} product. ${visibility === 'published' ? 'Visible on the public catalog.' : 'Only visible to authorized managers in this space.'}`,
          image: existing('Media', image._id),
          _visibility: visibility,
          _trashed: false,
          _iterator: [
            {
              uid: `tenants-preview-detail-${index}-${offset}`,
              name: 'ProductDetail',
              value: { type: 'new', data: { _type: 'ProductDetail' } },
            },
          ],
        },
        tenantId,
        author
      )
      await assign(productRoute, product, tenantId)
    }
  }
  await regenerateAllRoutesMap()
  return { tenants: 2, accounts: 5, products: 6, pages: 2, images: 3 }
}

const correlationId = crypto.randomUUID()
const log = (phase: 'attempted' | 'succeeded' | 'failed', data = {}) =>
  recordEvent({
    type: `preview.tenantsBun.seed.${phase}`,
    category: 'tenants',
    outcome: phase === 'attempted' ? 'pending' : phase === 'succeeded' ? 'success' : 'failure',
    actor: { type: 'system' },
    correlationId,
    data,
  })

let client: MongoClient | undefined
try {
  ensureRakunBootstrap(bootstrap)
  await ensureRakunInitialized()
  await log('attempted')
  try {
    client = await MongoClient.connect(bootstrap.mongo!.MONGO_URI)
    const counts = await seed(client.db())
    await log('succeeded', counts)
    console.log('Seeded tenants-bun:', counts)
    for (const account of Object.values(accounts)) console.log(`${account.email} / tenants123`)
  } catch (error) {
    await log('failed')
    throw error
  }
} finally {
  await client?.close()
  await shutdownRakun()
}
