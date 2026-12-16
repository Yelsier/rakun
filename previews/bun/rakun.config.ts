import { resolve } from 'node:path'
import type { RakunBootstrapOptions, RakunBunConfig } from '@rakun-kit/bun'
import { createLocalMediaServiceConfig } from '@rakun-kit/bun/media'
import tailwindcss from '@tailwindcss/postcss'

import {
  Counter,
  LinkSection,
  Page,
  PageSection,
  RichSection,
  TemplateSection,
  previewManagerLanguages,
} from './src/rakun'

export const bootstrap: RakunBootstrapOptions = {
  literals: {
    'previewBun.templateHeaderTitle': {
      description: 'Heading of the shared Bun preview template header',
      defaultMessage: 'Shared template header',
      usedBy: ['TemplateSection'],
    },
    'previewBun.templateHeaderBody': {
      description: 'Instructions in the shared Bun preview template header',
      defaultMessage:
        'Edit this module in Template. In Content, add page modules before or after it.',
      usedBy: ['TemplateSection'],
    },
    'previewBun.templateFooterTitle': {
      description: 'Heading of the shared Bun preview template footer',
      defaultMessage: 'Shared template footer',
      usedBy: ['TemplateSection'],
    },
    'previewBun.templateFooterBody': {
      description: 'Instructions in the shared Bun preview template footer',
      defaultMessage:
        'Each page has its own modules between the locked template modules. Try adding or moving one in Content.',
      usedBy: ['TemplateSection'],
    },
    'previewBun.counterLabel': {
      defaultMessage: 'Interactive island',
      description: 'Label shown beside the Bun preview client counter',
      usedBy: ['Counter'],
    },
    'previewBun.homeLink': {
      defaultMessage: 'Home page',
      description: 'Link from the Bun preview page to its home route',
      usedBy: ['NotFound', 'PageSection'],
    },
    'previewBun.managerLink': {
      defaultMessage: 'Manager',
      description: 'Link from the Bun preview page to the Rakun manager',
      usedBy: ['PageSection'],
    },
    'previewBun.navigationLabel': {
      defaultMessage: 'Preview routes',
      description: 'Accessible label for the Bun preview route links',
      usedBy: ['PageSection'],
    },
    'previewBun.notFoundTitle': {
      defaultMessage: 'Page not found',
      description: 'Heading shown for missing Bun preview routes',
      usedBy: ['NotFound'],
    },
  },
  internalContentTypes: {
    Page,
  },
  contentTypes: [PageSection, Counter, LinkSection, RichSection, TemplateSection],
  managerLanguages: previewManagerLanguages,
  eventSystem: {
    enabled: process.env.RAKUN_EVENT_SYSTEM_ENABLED === 'true',
    executor: { intervalMs: 1000, batchSize: 20, leaseMs: 30_000 },
  },
  routes: [
    {
      key: 'pages',
      contentType: Page.name,
      field: 'slug',
      hasPage: true,
      dynamic: false,
      defaultBasePath: '',
      layout: [{ type: 'content' }],
    },
  ],
  mongo: {
    MONGO_URI: process.env.MONGO_URI ?? 'mongodb://127.0.0.1:27017/rakun_preview_bun',
    ENVIRONMENT: process.env.NODE_ENV === 'production' ? 'production' : 'development',
  },
  media: createLocalMediaServiceConfig({
    rootDir: resolve(process.env.RAKUN_MEDIA_DIR ?? '.rakun/media'),
    baseUrl: '/api',
    tokenSecret: process.env.RAKUN_MEDIA_TOKEN_SECRET ?? 'preview-bun-local-media-secret',
    defaultAccess: 'public',
  }),
  logger: {
    level: 'debug',
    prettify: true,
  },
}

const bunConfig: RakunBunConfig = {
  bootstrap,
  css: {
    plugins: [tailwindcss()],
  },
  modulesDir: './src/modules',
  revalidation: {
    token: process.env.RAKUN_REVALIDATE_TOKEN ?? 'preview-bun-token',
  },
  server: {
    port: Number(process.env.PORT ?? 4200),
  },
}

export default bunConfig
