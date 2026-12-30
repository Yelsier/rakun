import { getContentTypeByName } from '../lib/Registry'
import { getLanguages } from '../api/utils/getLanguages'
import { getTranslation } from '../lib/utils/getTranslation'
import { getCommandDatabase } from '../commands/context'
import { runDomainCommand } from '../commands/run'
import { Page, Route, TenantRouteMapping } from '../internal-content-types'
import type { RakunRequestContext } from '../api/context'
import type { tenantOperationContracts } from '../api/operations/tenant-contract'
import type { RakunOperationImplementationMap } from '../api/operations/types'
import { checkPermissions } from '../api/utils/checkPermissions'
import { buildAllRoutesMap } from '../api/utils/routes/updateRoutesMap'
import { getLocaleVariantGroupId } from '../lib/localeVariants'
import { throwAppError } from '../lib/errors'
import { getMongoDB } from '../orm/mongodbPeer'
import { recordEvent } from '../eventLog'
import { getSpaceContext, tenantsEnabled, withoutSpace } from './context'
import { tenantRouteDefinitions, type TenantMapping } from './routeMappings'
import { TENANT_ROUTES } from './types'

type Operations = Pick<
  ReturnType<typeof tenantOperationContracts>,
  'manager.tenant.routes.list' | 'manager.tenant.routes.save' | 'manager.tenant.routes.delete'
>
const requireAccess = (ctx: RakunRequestContext) => {
  const tenantId = getSpaceContext()?.tenantId
  if (!tenantsEnabled() || !tenantId) throwAppError('FORBIDDEN')
  checkPermissions(ctx.getUser(), [TENANT_ROUTES])
  return tenantId
}
const summary = (m: TenantMapping) => ({
  id: m._id,
  routeId: m.routeId,
  pageId: m.pageId ?? undefined,
  slug: m.slug ?? undefined,
  revision: m.revision,
})
const audit = (ctx: RakunRequestContext, type: string, id: string, tenantId: string) =>
  recordEvent({
    type,
    category: 'content',
    outcome: 'success',
    actor: { type: 'manager-user', id: ctx.getUser()._id },
    resource: { type: 'TenantRouteMapping', id },
    data: { tenantId },
  })

export const tenantRouteOperationImplementations =
  (): RakunOperationImplementationMap<Operations> => ({
    'manager.tenant.routes.list': {
      resolve: async ({ ctx }) => {
        const tenantId = requireAccess(ctx)
        return withoutSpace(async () => {
          const db = await getCommandDatabase()
          const routes = await db.getAll(Route)
          const definitions = tenantRouteDefinitions()
          const pages = (
            await db.list(Page, {
              filter: {
                tenantId: null,
                _trashed: { $ne: true },
                _visibility: getContentTypeByName('Page')?.documentVisibility
                  ? 'published'
                  : { $nin: ['draft', 'trash', 'hidden'] },
              } as never,
              options: { limit: 'all' },
            })
          ).items
          const languages = await getLanguages()
          const language = languages.find((l) => l.default) ?? languages[0]
          const uniquePages = new Map(pages.map((page) => [getLocaleVariantGroupId(page), page]))
          return {
            items: (
              await db.list(TenantRouteMapping, {
                filter: { tenantId } as never,
                options: { limit: 'all' },
              })
            ).items.map(summary),
            routes: routes.flatMap((route) => {
              const definition = definitions.find(
                (r) => r.contentType === route.contentType && r.field === route.field
              )
              return definition
                ? [{ id: route._id, key: definition.key, contentType: route.contentType }]
                : []
            }),
            pages: [...uniquePages].map(([id, page]) => ({
              id,
              title: language ? getTranslation(page.title, language, languages) : page._id,
            })),
          }
        })
      },
    },
    'manager.tenant.routes.save': {
      resolve: async ({ ctx, input }) => {
        const tenantId = requireAccess(ctx)
        const result = await runDomainCommand(ctx, async () => {
          const localDb = await getCommandDatabase()
          const current = input.id ? await localDb.get(TenantRouteMapping, input.id) : null
          if (current && current.revision !== input.expectedRevision)
            throwAppError('CONFLICT', { key: 'TENANT_MAPPING_REVISION_CHANGED' })
          const candidate = await withoutSpace(async () => {
            const db = await getCommandDatabase()
            const route = await db.get(Route, input.routeId)
            if (
              !tenantRouteDefinitions().some(
                (r) => r.contentType === route.contentType && r.field === route.field
              )
            )
              throwAppError('FORBIDDEN')
            let pageId = input.pageId
            if (input.pageId) {
              const selectedPage = await db.get(Page, input.pageId)
              pageId = getLocaleVariantGroupId(selectedPage)
              const page = await db.find(Page, {
                tenantId: null,
                _trashed: { $ne: true },
                _visibility: getContentTypeByName('Page')?.documentVisibility
                  ? 'published'
                  : { $nin: ['draft', 'trash', 'hidden'] },
                $or: [{ _id: pageId }, { _localeVariantGroupId: pageId }],
              } as never)
              if (selectedPage.tenantId || !page)
                throwAppError('CONFLICT', { key: 'TENANT_MAPPING_PAGE_UNAVAILABLE' })
            }
            const candidate = {
              _id: current?._id ?? new (getMongoDB().ObjectId)().toHexString(),
              _type: TenantRouteMapping.name,
              tenantId,
              routeId: input.routeId,
              pageId,
              slug: input.slug,
              revision: (current?.revision ?? 0) + 1,
            } as TenantMapping
            const mappings = await db.getAll(TenantRouteMapping)
            if (
              mappings.some(
                (m) =>
                  m.tenantId === tenantId && m.routeId === input.routeId && m._id !== candidate._id
              )
            )
              throwAppError('CONFLICT', { key: 'TENANT_MAPPING_ROUTE_IN_USE' })
            await buildAllRoutesMap([...mappings.filter((m) => m._id !== candidate._id), candidate])
            return candidate
          })
          const { _id, tenantId: _tenantId, ...payload } = candidate
          let saved: TenantMapping
          if (current) {
            const result = await localDb.updateMany(
              TenantRouteMapping,
              { _id, revision: current.revision },
              {
                ...payload,
                pageId: candidate.pageId ?? null,
                slug: input.slug ?? null,
              } as never
            )
            if (result.updatedCount !== 1)
              throwAppError('CONFLICT', { key: 'TENANT_MAPPING_REVISION_CHANGED' })
            saved = await localDb.get(TenantRouteMapping, _id)
          } else saved = await localDb.create(TenantRouteMapping, { _id, ...payload } as never)
          return summary(saved)
        })
        await audit(ctx, 'tenant.routeMapping.saved', result.id, tenantId)
        return result
      },
    },
    'manager.tenant.routes.delete': {
      resolve: async ({ ctx, input }) => {
        const tenantId = requireAccess(ctx)
        await runDomainCommand(ctx, async () => {
          const db = await getCommandDatabase()
          const current = await db.get(TenantRouteMapping, input.id)
          if (current.revision !== input.expectedRevision)
            throwAppError('CONFLICT', { key: 'TENANT_MAPPING_REVISION_CHANGED' })
          await withoutSpace(async () => {
            const all = await (await getCommandDatabase()).getAll(TenantRouteMapping)
            await buildAllRoutesMap(all.filter((m) => m._id !== input.id))
          })
          const claimed = await db.updateMany(
            TenantRouteMapping,
            { _id: input.id, revision: input.expectedRevision },
            { revision: current.revision + 1 }
          )
          if (claimed.updatedCount !== 1)
            throwAppError('CONFLICT', { key: 'TENANT_MAPPING_REVISION_CHANGED' })
          await db.delete(TenantRouteMapping, { _id: input.id })
        })
        await audit(ctx, 'tenant.routeMapping.deleted', input.id, tenantId)
        return { ok: true as const }
      },
    },
  })
