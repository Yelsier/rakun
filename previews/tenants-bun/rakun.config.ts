import { resolve } from 'node:path'
import type { RakunBootstrapOptions, RakunBunConfig } from '@rakun-kit/bun'
import { getMongoService } from '@rakun-kit/core'
import { Tenant } from '@rakun-kit/core/internal-content-types'
import { createLocalMediaServiceConfig } from '@rakun-kit/bun/media'

import { Catalog, Page, Product, ProductDetail } from './src/rakun/content-types'
import { managerLanguages } from './src/rakun/manager-locales'

export const bootstrap: RakunBootstrapOptions = {
  literals: {
    'tenantsPreview.home': {
      defaultMessage: 'All products',
      description: 'Shared catalog link',
      usedBy: ['Catalog', 'ProductDetail'],
    },
    'tenantsPreview.acme': {
      defaultMessage: 'Acme catalog',
      description: 'Acme listing link',
      usedBy: ['Catalog'],
    },
    'tenantsPreview.beta': {
      defaultMessage: 'Beta catalog',
      description: 'Beta listing link',
      usedBy: ['Catalog'],
    },
    'tenantsPreview.manager': {
      defaultMessage: 'Open manager',
      description: 'Manager entry link',
      usedBy: ['Catalog'],
    },
    'tenantsPreview.navigation': {
      defaultMessage: 'Preview navigation',
      description: 'Navigation accessible label',
      usedBy: ['Catalog'],
    },
    'tenantsPreview.shared': {
      defaultMessage: 'Shared catalog · all spaces',
      description: 'Unscoped catalog badge',
      usedBy: ['Catalog'],
    },
    'tenantsPreview.scoped': {
      defaultMessage: 'Organization catalog',
      description: 'Tenant catalog badge',
      usedBy: ['Catalog'],
    },
    'tenantsPreview.empty': {
      defaultMessage: 'No published products in this space.',
      description: 'Empty catalog message',
      usedBy: ['Catalog'],
    },
    'tenantsPreview.detail': {
      defaultMessage: 'View product',
      description: 'Product detail link',
      usedBy: ['Catalog'],
    },
    'tenantsPreview.notFound': {
      defaultMessage: 'Page not found',
      description: 'Missing page heading',
      usedBy: ['NotFound'],
    },
  },
  internalContentTypes: { Page },
  contentTypes: [Catalog, Product, ProductDetail],
  managerLanguages,
  tenants: {
    enabled: true,
    ...(process.env.RAKUN_TENANT_DOMAINS === 'true'
      ? {
          publicContext: async ({ headers }) => {
            const rawHost = headers?.['x-rakun-public-host'] ?? headers?.host
            const host = typeof rawHost === 'string' ? rawHost.toLowerCase().split(':')[0] : ''
            const name =
              host === 'acme.localhost' ? 'Acme' : host === 'beta.localhost' ? 'Beta' : undefined
            if (!name) return undefined
            const tenant = await (await getMongoService()).find(Tenant, { name })
            return tenant ? { tenantId: tenant._id } : undefined
          },
        }
      : {}),
  },
  routes: [
    {
      key: 'pages',
      contentType: Page.name,
      field: 'slug',
      hasPage: true,
      dynamic: false,
      defaultBasePath: '',
    },
    {
      key: 'products',
      contentType: Product.name,
      field: 'slug',
      hasPage: true,
      dynamic: false,
      defaultBasePath: 'products',
      tenantMapping: true,
    },
  ],
  mongo: {
    MONGO_URI: process.env.MONGO_URI ?? 'mongodb://127.0.0.1:27017/rakun_preview_tenants_bun',
    ENVIRONMENT: process.env.NODE_ENV === 'production' ? 'production' : 'development',
  },
  media: createLocalMediaServiceConfig({
    rootDir: resolve(process.env.RAKUN_MEDIA_DIR ?? '.rakun/media'),
    baseUrl: '/api',
    tokenSecret: process.env.RAKUN_MEDIA_TOKEN_SECRET ?? 'preview-tenants-bun-local-media-secret',
    defaultAccess: 'private',
  }),
  eventSystem: { enabled: process.env.RAKUN_EVENT_SYSTEM_ENABLED === 'true' },
  logger: { level: 'info', prettify: true },
}

export default {
  bootstrap,
  modulesDir: './src/modules',
  revalidation: { token: process.env.RAKUN_REVALIDATE_TOKEN ?? 'preview-tenants-bun-token' },
  server: { port: Number(process.env.PORT ?? 4300) },
} satisfies RakunBunConfig
