import { getRakunBootstrapOptions } from '../bootstrapState'
import { getCommandDatabase } from '../commands/context'
import { Page, Route, RouteMap, Tenant, TenantRouteMapping } from '../internal-content-types'
import type { DBOutput } from '../lib/types'
import { throwAppError } from '../lib/errors'
import type { RouteMapItemInput } from '../api/utils/routes/routeMapHelpers'
import { tenantsEnabled, withoutSpace } from './context'

export type TenantMapping = DBOutput<typeof TenantRouteMapping>
export const tenantRouteDefinitions = () =>
  (getRakunBootstrapOptions()?.routes ?? []).filter((r) => r.hasPage && r.tenantMapping)

const joinPath = (...parts: string[]) => `/${parts.join('/')}/`.replace(/\/+/g, '/')

/** Resolve from page identities rather than storing a second, drifting base URL. */
export const applyTenantRouteMappings = async (
  entries: RouteMapItemInput[],
  overrides?: TenantMapping[],
  includeListings = true
): Promise<RouteMapItemInput[]> => {
  if (!tenantsEnabled()) return entries
  return withoutSpace(async () => {
    const db = await getCommandDatabase()
    const mappings = overrides ?? (await db.getAll(TenantRouteMapping))
    const tenants = new Set((await db.getAll(Tenant)).map((t) => t._id))
    const definitions = tenantRouteDefinitions()
    const routes = await db.getAll(Route)
    const available = new Set(
      routes
        .filter((route) =>
          definitions.some((d) => d.contentType === route.contentType && d.field === route.field)
        )
        .map((r) => r._id)
    )
    const validMappings = mappings.filter(
      (m) => tenants.has(m.tenantId!) && available.has(m.routeId)
    )
    const result = entries.map((entry) => ({ ...entry }))
    const aliases: RouteMapItemInput[] = []
    const pageEntries = includeListings
      ? entries
      : [
          ...entries,
          ...(
            await db.list(RouteMap, {
              filter: { contentType: Page.name, tenantMappingId: null } as never,
              options: { limit: 'all' },
            })
          ).items,
        ]
    for (const mapping of validMappings) {
      if (!mapping.slug || !mapping.pageId) continue
      const pages = pageEntries.filter(
        (entry) =>
          entry.contentType === Page.name &&
          !entry.publicTenantId &&
          (entry.variantGroupId === mapping.pageId || entry.contentTypeId === mapping.pageId)
      )
      for (const page of pages) {
        aliases.push({
          ...page,
          contextualListing: true,
          path: joinPath(page.path, mapping.slug),
          publicTenantId: mapping.tenantId,
          tenantMappingId: mapping._id,
          mappingRevision: mapping.revision,
        })
      }
      for (const entry of result) {
        if (entry.routeId !== mapping.routeId || entry.publicTenantId !== mapping.tenantId) continue
        const page = pages.find((p) => p.languageId === entry.languageId)
        // Missing/unpublished locale of the shared page means no contextual URL.
        if (!page) {
          entry.path = ''
          continue
        }
        const segment = entry.path.split('/').filter(Boolean).slice(-1)[0]!
        entry.path = joinPath(page.path, mapping.slug, segment)
        entry.tenantMappingId = mapping._id
        entry.mappingRevision = mapping.revision
      }
    }
    // Unmapped child routes follow the final URL of their mapped parent.
    for (const entry of [...result].sort((a, b) => a.path.length - b.path.length)) {
      if (entry.tenantMappingId || !entry.publicTenantId) continue
      const parents = entries
        .filter(
          (p) =>
            p.publicTenantId === entry.publicTenantId &&
            p.languageId === entry.languageId &&
            p.path !== entry.path &&
            entry.path.startsWith(p.path)
        )
        .sort((a, b) => b.path.length - a.path.length)
      const parent = parents[0]
      if (!parent) continue
      const mapped = result.find(
        (p) =>
          p.contentTypeId === parent.contentTypeId &&
          p.routeId === parent.routeId &&
          p.languageId === parent.languageId
      )
      if (mapped && mapped.path !== parent.path) {
        entry.path = mapped.path ? joinPath(mapped.path, entry.path.slice(parent.path.length)) : ''
        entry.tenantMappingId = mapped.tenantMappingId
        entry.mappingRevision = mapped.mappingRevision
      }
    }
    const uniqueAliases = aliases.filter(
      (alias, index) =>
        !aliases
          .slice(0, index)
          .some(
            (other) =>
              other.path === alias.path &&
              other.publicTenantId === alias.publicTenantId &&
              other.contentTypeId === alias.contentTypeId
          )
    )
    return [...result.filter((entry) => entry.path), ...(includeListings ? uniqueAliases : [])]
  })
}

export const assertDistinctPublicPaths = (entries: readonly RouteMapItemInput[]) => {
  const paths = new Set<string>()
  for (const entry of entries) {
    if (paths.has(entry.path)) throwAppError('CONFLICT', { key: 'ROUTE_PATH_CONFLICT' })
    paths.add(entry.path)
  }
}

export const isCurrentTenantRoute = async (entry: DBOutput<typeof RouteMap>) => {
  if (!entry.publicTenantId) return true
  if (!tenantsEnabled()) return false
  const db = await getCommandDatabase()
  if (!(await db.find(Tenant, { _id: entry.publicTenantId }))) return false
  if (!entry.tenantMappingId) {
    const mapping = await db.find(TenantRouteMapping, {
      tenantId: entry.publicTenantId,
      routeId: entry.routeId,
    } as never)
    return !mapping?.slug
  }
  const mapping = await db.find(TenantRouteMapping, { _id: entry.tenantMappingId })
  return mapping?.tenantId === entry.publicTenantId && mapping.revision === entry.mappingRevision
}
