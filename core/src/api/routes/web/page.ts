import { withoutSpace } from '../../../tenants/context'
import { getRakunBootstrapOptions } from '../../../bootstrapState'
import {
  getPublicContext,
  resolvePublicContext,
  withPublicContext,
  withPublicDependencies,
  withPublicSiteContent,
} from '../../../tenants/publicContext'
import { isCurrentTenantRoute } from '../../../tenants/routeMappings'
import { composeTemplateModules } from '../../../lib/templateComposition'
import {
  RouteMap,
  Route,
  RouteLayoutModule,
  RouteLayoutModuleOverride,
  Language,
  LiteralTranslation,
  SeoSettings,
} from '../../../internal-content-types'
import type ContentType from '../../../lib/ContentType'
import { isAppError, throwAppError } from '../../../lib/errors'
import { Logger } from '../../../lib/Logger'
import { getContentTypeByName } from '../../../lib/Registry'
import {
  ITERATOR_FIELD_NAME,
  SEO_FIELD_NAME,
  TEMPLATE_ORDER_FIELD_NAME,
} from '../../../lib/systemFields'
import type { DBOutput } from '../../../lib/types'
import { translateObject } from '../../../lib/utils/translateObject'
import { getLiteralDefinitions } from '../../../literals'
import { getMongoService } from '../../../orm'
import { DEFAULT_STATIC_PAGE_TTL } from '../../../schemas/web/page'
import type { PageInput, PageModule, PageOutput } from '../../../schemas/web/page'
import { runContentHookContext } from '../../hooks/context'
import { resolveContentOutput } from '../../utils/dynamicData'
import { getLanguages } from '../../utils/getLanguages'
import { populateFields } from '../../utils/populates/populateLinks'
import { populateRelations } from '../../utils/populates/populateRelations'
import { resolveRedirect } from '../../utils/redirects/resolveRedirect'
import { validateModule } from '../../utils/validateModule'
import { resolveSeo } from './seo'
import { getContentTemplate } from '../../utils/contentTemplate'
import { isIteratorItemVisible } from '../../utils/iteratorVisibility'
import type { IteratorItemVisibilityCondition } from '../../../lib/fields/List'
import { getRouteBreadcrums, hasBreadcrumsFields } from '../../utils/breadcrums'
import { filterVisibleRouteMapEntries } from '../../utils/routes/routeMapHelpers'

export const NotFoundResponse: PageOutput = {
  renderMode: 'static',
  ttl: DEFAULT_STATIC_PAGE_TTL,
  layout: [
    {
      type: 'content',
      modules: [
        {
          _id: 'not-found',
          _type: 'NotFound',
        },
      ],
    },
  ],
}

type IterableContentTypes = {
  name: string
  value: Record<string, unknown> & { _type: string; _id: string }
  visibleWhen?: IteratorItemVisibilityCondition
}[]

export const filterNestedVisibleIteratorItems = (
  value: unknown,
  visible: (item: IterableContentTypes[number]) => boolean
): unknown => {
  if (Array.isArray(value)) {
    return value.flatMap((item) => {
      if (
        item &&
        typeof item === 'object' &&
        'name' in item &&
        'value' in item &&
        !visible(item as IterableContentTypes[number])
      ) {
        return []
      }

      return [filterNestedVisibleIteratorItems(item, visible)]
    })
  }

  if (!value || typeof value !== 'object' || value instanceof Date) {
    return value
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      filterNestedVisibleIteratorItems(item, visible),
    ])
  )
}

const PAGE_INFO_COMPOSITION_FIELDS = new Set([
  ITERATOR_FIELD_NAME,
  TEMPLATE_ORDER_FIELD_NAME,
  SEO_FIELD_NAME,
  '_iteratorUnlinked',
])

const stripPageInfoCompositionValue = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(stripPageInfoCompositionValue)
  }

  if (!value || typeof value !== 'object' || value instanceof Date) {
    return value
  }

  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !PAGE_INFO_COMPOSITION_FIELDS.has(key))
      .map(([key, item]) => [key, stripPageInfoCompositionValue(item)])
  )
}

export const stripPageInfoCompositionFields = (
  info: Record<string, unknown>
): Record<string, unknown> => stripPageInfoCompositionValue(info) as Record<string, unknown>

// Add trailing slash
export const normalizePagePath = (path: string): string => {
  if (!path.startsWith('/')) {
    path = `/${path}`
  }

  if (!path.endsWith('/')) {
    path = `${path}/`
  }

  return path
}

type PageContentData = Record<string, unknown> & {
  _id: string
  _type: string
  _trashed?: boolean
  _visibility?: string
}

export const isPublicPageContent = (
  contentType: Pick<ContentType, 'documentVisibility'>,
  data: PageContentData,
  path: string
) => {
  if (data._trashed === true || data._visibility === 'trash') return false
  if (data._visibility === 'hidden' && !normalizePagePath(path).endsWith(`/${data._id}/`)) {
    return false
  }

  return contentType.documentVisibility
    ? data._visibility === 'published' || data._visibility === 'hidden'
    : data._visibility !== 'draft'
}

const getSeoAlternatePaths = async ({
  contentType,
  contentTypeId,
  variantGroupId,
  routeId,
  languages,
  tenantMappingId,
}: {
  contentType: string
  contentTypeId: string
  variantGroupId?: string
  routeId: string
  tenantMappingId?: string
  languages: readonly DBOutput<Language>[]
}): Promise<Record<string, string> | undefined> => {
  const db = await getMongoService()
  const languageCodeById = new Map(
    languages.map((language) => [String(language._id), language.code])
  )
  const routeMaps = (
    await db.list(RouteMap, {
      filter: {
        contentType,
        routeId,
        tenantMappingId: tenantMappingId ?? null,
        ...(variantGroupId
          ? { variantGroupId }
          : {
              $or: [{ contentTypeId }, { variantGroupId: contentTypeId }],
            }),
      },
      options: {
        limit: 'all',
        fields: ['path', 'languageId', 'contentType', 'contentTypeId'],
      },
    })
  ).items

  const visibleRouteMaps = await filterVisibleRouteMapEntries(db, routeMaps)
  const entries = visibleRouteMaps
    .map((routeMap) => {
      const code = languageCodeById.get(String(routeMap.languageId))
      return code ? ([code, routeMap.path] as const) : null
    })
    .filter((entry): entry is readonly [string, string] => entry !== null)
    .sort(([a], [b]) => a.localeCompare(b))

  return entries.length > 0 ? Object.fromEntries(entries) : undefined
}

export const buildPageOutput = async ({
  path,
  route,
  contentType,
  contentTypeId,
  variantGroupId,
  data,
  language,
  tracePrefix = 'web.page',
  templateModules,
  tenantMappingId,
}: {
  path: string
  route: DBOutput<Route>
  contentType: ContentType
  contentTypeId: string
  variantGroupId?: string
  data: PageContentData
  language: DBOutput<Language>
  tracePrefix?: string
  templateModules?: unknown[]
  tenantMappingId?: string
}): Promise<PageOutput> => {
  const db = await getMongoService()
  const languages = await getLanguages()
  const breadcrums = hasBreadcrumsFields()
    ? await getRouteBreadcrums({
        db,
        route,
        document: data,
        language,
        languages,
        path,
      })
    : null
  const surface = tracePrefix === 'web.previewPage' ? 'preview' : 'web'
  const localeCode = language.code || 'en'
  const iterator = contentType.hasIterator ? data[ITERATOR_FIELD_NAME] : []
  const iteratorModules = Array.isArray(iterator) ? iterator : []
  const configuredTemplate = contentType.hasTemplate
    ? (templateModules ??
      (await withPublicDependencies(() => getContentTemplate(db, contentType))).modules)
    : undefined
  const order = data[TEMPLATE_ORDER_FIELD_NAME]
  const templateOrder = Array.isArray(order)
    ? order.filter((key): key is string => typeof key === 'string')
    : []
  const composition = configuredTemplate
    ? composeTemplateModules(configuredTemplate, iteratorModules, templateOrder)
    : iteratorModules.map((module, index) => ({ module, index, source: 'content' as const }))
  const templateModuleIndexes = new Set(
    composition.flatMap((entry, index) => (entry.source === 'template' ? [index] : []))
  )
  const sourceData = {
    ...data,
    [ITERATOR_FIELD_NAME]: composition.map(({ module }) => module),
  }

  return runContentHookContext(
    {
      locale: localeCode,
      surface,
      route: {
        tenantId: getPublicContext()?.tenantId,
        path,
        routeId: route._id,
        contentTypeId,
        type: contentType.name,
        breadcrums,
      },
    },
    async () => {
      const linksPopulated = await withPublicDependencies(() =>
        populateFields(sourceData as DBOutput<ContentType>)
      )
      Logger.addTrace(`${tracePrefix}: links populated`)

      const populated = await withPublicDependencies(() =>
        populateRelations(linksPopulated as DBOutput<ContentType>)
      )
      Logger.addTrace(`${tracePrefix}: relations populated`)

      const output = await resolveContentOutput({
        db,
        contentType,
        data: populated as never,
        surface,
      })
      Logger.addTrace(`${tracePrefix}: output resolved`)

      const populatedTranslated = translateObject(output, language, languages)
      Logger.addTrace(`${tracePrefix}: content translated`)

      const literalDefinitions = getLiteralDefinitions()
      const literalDefaults = Object.fromEntries(
        literalDefinitions.map((literal) => [literal.key, literal.defaultMessage])
      )

      const literalTranslations = await db.list(LiteralTranslation, {
        filter: { locale: localeCode },
        options: { limit: 'all' },
      })

      const literalMap = {
        ...literalDefaults,
        ...Object.fromEntries(literalTranslations.items.map((item) => [item.key, item.message])),
      }
      Logger.addTrace(`${tracePrefix}: literals resolved`, {
        locale: localeCode,
        count: Object.keys(literalMap).length,
      })

      const {
        [ITERATOR_FIELD_NAME]: modules = iteratorModules,
        [SEO_FIELD_NAME]: seo,
        _iteratorUnlinked: _legacyIteratorUnlinked,
        ...info
      } = populatedTranslated
      const contentModulesSource = Array.isArray(modules) ? modules : []

      return runContentHookContext(
        {
          locale: localeCode,
          surface,
          route: {
            tenantId: getPublicContext()?.tenantId,
            path,
            routeId: route._id,
            contentTypeId,
            type: contentType.name,
            info: info as Record<string, unknown>,
            breadcrums,
          },
        },
        async () => {
          const seoSettingsRaw = await db.find(SeoSettings, {
            key: 'default',
          })
          const seoSettings = seoSettingsRaw
            ? translateObject(
                await withPublicSiteContent(async () =>
                  populateRelations(await populateFields(seoSettingsRaw))
                ),
                language,
                languages
              )
            : null
          const seoSettingsRecord = seoSettings as Record<string, unknown> | null
          const alternatePaths = await getSeoAlternatePaths({
            contentType: contentType.name,
            contentTypeId,
            variantGroupId,
            routeId: route._id,
            tenantMappingId,
            languages,
          })
          const resolvedSeo = resolveSeo({
            pageSeo: seo as Record<string, unknown> | undefined,
            defaultSeo: seoSettingsRecord?.defaultSeo as Record<string, unknown> | undefined,
            settings: seoSettingsRecord,
            alternatePaths,
            path,
          })

          const layoutModuleSelections = (
            await withoutSpace(() =>
              withPublicSiteContent(() =>
                db.list(RouteLayoutModule, {
                  filter: { routeId: route._id },
                  options: { limit: 'all' },
                })
              )
            )
          ).items
          const layoutModuleOverrides = (
            await withPublicDependencies(() =>
              db.list(RouteLayoutModuleOverride, {
                filter: {
                  routeId: route._id,
                  contentTypeId,
                },
                options: { limit: 'all' },
              })
            )
          ).items
          const layoutModuleOverrideByKey = new Map(
            layoutModuleOverrides.map((override) => [override.key, override])
          )

          const layoutModuleByKey = Object.fromEntries(
            await Promise.all(
              layoutModuleSelections.map(async (selection) => {
                const override = layoutModuleOverrideByKey.get(selection.key)
                const moduleId = override ? override.moduleId : selection.moduleId

                if (!moduleId) {
                  return [selection.key, null] as const
                }

                const layoutContentType = getContentTypeByName(selection.contentType)
                if (!layoutContentType) {
                  return [selection.key, null] as const
                }

                const loadLayout = <T>(load: () => T): T =>
                  override
                    ? withPublicDependencies(load)
                    : withoutSpace(() => withPublicSiteContent(load))
                const layoutData = await loadLayout(() =>
                  db.find(layoutContentType, { _id: moduleId })
                )
                if (!layoutData) {
                  return [selection.key, null] as const
                }

                const layoutPopulated = await loadLayout(async () =>
                  populateRelations(await populateFields(layoutData))
                )
                const layoutResolved = await resolveContentOutput({
                  db,
                  contentType: layoutContentType,
                  data: layoutPopulated as never,
                  surface,
                })
                const layoutTranslated = translateObject(layoutResolved, language, languages)

                return [selection.key, validateModule(layoutTranslated as PageModule)] as const
              })
            )
          )

          const resolveEntry = async (
            entry: IterableContentTypes[number],
            templateEntry = false
          ) => {
            const moduleContentType = getContentTypeByName(entry.value._type)
            const resolved = moduleContentType
              ? await resolveContentOutput({
                  db,
                  contentType: moduleContentType,
                  data: entry.value as never,
                  surface,
                })
              : entry.value

            if (!templateEntry) {
              return { ...entry, value: validateModule(resolved as PageModule) }
            }

            return { ...entry, value: resolved }
          }
          const visible = (item: IterableContentTypes[number]) =>
            isIteratorItemVisible(item, info as Record<string, unknown>)
          const assembledEntries = await Promise.all(
            (contentModulesSource as IterableContentTypes)
              .map((entry, index) => ({ entry, index }))
              .filter(({ entry }) => visible(entry))
              .map(async ({ entry, index }) => ({
                entry: await resolveEntry(
                  {
                    ...entry,
                    value: filterNestedVisibleIteratorItems(
                      entry.value,
                      visible
                    ) as typeof entry.value,
                  },
                  templateModuleIndexes.has(index)
                ),
                index,
              }))
          )
          const contentModules = assembledEntries.map(({ entry }) => entry.value as PageModule)
          const templateModuleIds = configuredTemplate
            ? assembledEntries.flatMap(({ entry, index }) =>
                templateModuleIndexes.has(index) ? [(entry.value as PageModule)._id] : []
              )
            : undefined

          const layout = [
            ...layoutModuleSelections
              .sort((a, b) => a.order - b.order)
              .map((selection) => ({
                type: 'module' as const,
                key: selection.key,
                module: layoutModuleByKey[selection.key] ?? null,
                order: selection.order,
              })),
            {
              type: 'content' as const,
              modules: contentModules,
              order: route.layoutContentOrder,
            },
          ]
            .sort((a, b) => a.order - b.order)
            .map(({ order: _order, ...item }) => item)
          const publicInfo = stripPageInfoCompositionFields(info)

          return {
            renderMode: route.dynamic ? 'dynamic' : 'static',
            ttl: route.dynamic ? undefined : DEFAULT_STATIC_PAGE_TTL,
            templateModuleIds,
            language,
            seo: resolvedSeo,
            layout,
            literals: literalMap,
            info: {
              ...publicInfo,
              publicTenantId: getPublicContext()?.tenantId,
              locale: localeCode,
              variantGroupId: variantGroupId ?? contentTypeId,
            },
          }
        }
      )
    }
  )
}

const getPageImpl = async (input: PageInput): Promise<PageOutput> => {
  const path = normalizePagePath(input.path)
  try {
    const db = await getMongoService()

    const selected = await resolvePublicContext(input)
    const routeMapEntry = await db.find(RouteMap, { path })
    const redirect = await resolveRedirect({
      path,
      ignoreRouteChanges: Boolean(routeMapEntry),
      search: input.search,
      headers: input.headers,
    })
    if (redirect) {
      if (selected.tenantId && redirect.to.startsWith('/')) {
        const target = await db.find(RouteMap, {
          path: normalizePagePath(redirect.to.split('?')[0]),
        })
        if (target?.publicTenantId && target.publicTenantId !== selected.tenantId)
          return NotFoundResponse
      }
      Logger.addTrace('web.page: redirect resolved', redirect)
      return {
        renderMode: 'dynamic',
        layout: [],
        redirect,
      }
    }

    Logger.addTrace('web.page: route map lookup', {
      found: !!routeMapEntry,
    })

    if (!routeMapEntry || !(await isCurrentTenantRoute(routeMapEntry))) return NotFoundResponse
    if (
      selected.tenantId &&
      routeMapEntry.publicTenantId &&
      selected.tenantId !== routeMapEntry.publicTenantId
    )
      return NotFoundResponse

    const contentType = getContentTypeByName(routeMapEntry.contentType)

    if (!contentType) return NotFoundResponse

    const route = await db.get(Route, routeMapEntry.routeId)
    Logger.addTrace('web.page: route loaded', {
      found: !!route,
      hasPage: route?.hasPage,
    })

    if (!route || !route.hasPage) return NotFoundResponse

    const data = await db.get(contentType, routeMapEntry.contentTypeId)
    Logger.addTrace('web.page: content loaded', {
      found: !!data,
      contentType: contentType.name,
    })

    if (!data) return NotFoundResponse
    if (selected.tenantId && contentType.name !== 'Page' && data.tenantId !== selected.tenantId)
      return NotFoundResponse
    if (
      (data.tenantId ?? undefined) !==
      (routeMapEntry.contextualListing ? undefined : (routeMapEntry.publicTenantId ?? undefined))
    )
      return NotFoundResponse

    if (!isPublicPageContent(contentType, data, path)) {
      return NotFoundResponse
    }

    const language = await db.get(Language, routeMapEntry.languageId)
    Logger.addTrace('web.page: language loaded', {
      found: !!language,
    })

    const tenantId = routeMapEntry.publicTenantId ?? selected.tenantId
    const output = await withPublicContext({ tenantId, contentTenantId: data.tenantId }, () =>
      buildPageOutput({
        path,
        route,
        contentType,
        contentTypeId: routeMapEntry.contentTypeId,
        variantGroupId: routeMapEntry.variantGroupId,
        data,
        language,
        tenantMappingId: routeMapEntry.tenantMappingId,
      })
    )
    return output
  } catch (error) {
    if (isAppError(error)) throw error
    Logger.addTrace('web.page: handler failed')
    Logger.error(`Error fetching page for path ${path}:`, error as Error)
    throwAppError('INTERNAL', {
      traceId: 'getPageError',
    })
  }
}

export const getPage = async (input: PageInput): Promise<PageOutput> => {
  const page = await getPageImpl(input)
  return getRakunBootstrapOptions()?.tenants?.publicContext ||
    input.tenantId ||
    input.headers?.['x-rakun-public-tenant']
    ? { ...page, renderMode: 'dynamic', ttl: undefined }
    : page
}
