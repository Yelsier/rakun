import { AsyncLocalStorage } from 'node:async_hooks'
import type ContentType from '../lib/ContentType'
import { supportsOwnership } from '../lib/ownership'

/** Public filtering never supplies an actor or manager permissions. */
export type PublicContext = {
  tenantId?: string
  /** Space of the page whose modules and template are being rendered. */
  contentTenantId?: string
  personal?: boolean
  preview?: boolean
}
const storage = new AsyncLocalStorage<PublicContext>()
export const getPublicContext = () => storage.getStore()
export const withPublicContext = <T>(context: PublicContext, run: () => T): T =>
  storage.run(context, run)
export const withoutPublicContext = <T>(run: () => T): T => storage.exit(run)

export const publicReadFilter = (ct: ContentType, filter: Record<string, unknown>) => {
  const scope = storage.getStore()
  if (!scope || scope.preview) return filter
  const constraints: Record<string, unknown>[] = [filter]
  if (supportsOwnership(ct)) {
    if (scope.tenantId || scope.personal) constraints.push({ tenantId: scope.tenantId ?? null })
    constraints.push({ _trashed: { $ne: true } })
    constraints.push({
      _visibility: ct.documentVisibility ? 'published' : { $nin: ['draft', 'trash', 'hidden'] },
    })
    if (ct.name === 'Media') constraints.push({ access: 'public' })
  }
  if (ct.name === 'RouteMap' && (scope.tenantId || scope.personal))
    constraints.push({ publicTenantId: scope.tenantId ?? null })
  return constraints.length === 1 ? filter : { $and: constraints }
}

/** Shared layout dependencies keep their own space; dynamic queries retain the route scope. */
export const withPublicDependencies = <T>(run: () => T): T => {
  const scope = storage.getStore()
  return scope
    ? withPublicContext(
        { ...scope, tenantId: scope.contentTenantId, personal: !scope.contentTenantId },
        run
      )
    : run()
}

export const resolvePublicContext = async (input: {
  path?: string
  tenantId?: string
  headers?: Record<string, string | string[] | undefined>
}): Promise<PublicContext> => {
  const { getRakunBootstrapOptions } = await import('../bootstrapState')
  const { throwAppError } = await import('../lib/errors')
  const config = getRakunBootstrapOptions()?.tenants
  const header = input.headers?.['x-rakun-public-tenant']
  const selected = input.tenantId ?? (typeof header === 'string' ? header : undefined)
  const resolved = await config?.publicContext?.(input)
  if (selected && resolved?.tenantId && selected !== resolved.tenantId) throwAppError('NOT_FOUND')
  const tenantId = resolved?.tenantId ?? selected
  if (!tenantId) return {}
  if (!config?.enabled || !/^[a-f\d]{24}$/i.test(tenantId)) throwAppError('NOT_FOUND')
  const { getMongoService } = await import('../orm')
  const { Tenant } = await import('../internal-content-types')
  if (!(await (await getMongoService()).find(Tenant, { _id: tenantId }))) throwAppError('NOT_FOUND')
  return { tenantId }
}

/** Website layout/configuration references are shared public content. */
export const withPublicSiteContent = <T>(run: () => T): T => {
  const scope = storage.getStore()
  if (!scope || (scope.preview && !scope.tenantId)) return run()
  return withPublicContext({ personal: true }, run)
}
