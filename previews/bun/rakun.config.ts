import { resolve } from 'node:path'
import type { RakunBootstrapOptions, RakunBunConfig } from '@rakun-kit/bun'
import { createLocalMediaServiceConfig } from '@rakun-kit/bun/media'
import tailwindcss from '@tailwindcss/postcss'

import {
  Carousel,
  CarouselSlide,
  Counter,
  Hero,
  LinkSection,
  Page,
  PageSection,
  RichSection,
  Service,
  ServiceCategory,
  ServiceGrid,
  TemplateSection,
  previewManagerLanguages,
} from './src/rakun'

export const bootstrap: RakunBootstrapOptions = {
  literals: {
    'previewBun.brand': {
      defaultMessage: 'Forma Studio',
      description: 'Demo studio name',
      usedBy: ['TemplateSection'],
    },
    'previewBun.servicesLink': {
      defaultMessage: 'Services',
      description: 'Services navigation link',
      usedBy: ['TemplateSection'],
    },
    'previewBun.aboutLink': {
      defaultMessage: 'Studio',
      description: 'Studio navigation link',
      usedBy: ['TemplateSection'],
    },
    'previewBun.contactLink': {
      defaultMessage: 'Let’s talk',
      description: 'Contact navigation link',
      usedBy: ['TemplateSection'],
    },
    'previewBun.carouselRole': {
      defaultMessage: 'carousel',
      description: 'Accessible carousel role description',
      usedBy: ['Carousel'],
    },
    'previewBun.previousSlide': {
      defaultMessage: 'Previous project',
      description: 'Previous carousel slide button',
      usedBy: ['Carousel'],
    },
    'previewBun.nextSlide': {
      defaultMessage: 'Next project',
      description: 'Next carousel slide button',
      usedBy: ['Carousel'],
    },
    'previewBun.templateFooterTitle': {
      description: 'Heading of the shared Bun preview template footer',
      defaultMessage: 'Good things start with a conversation.',
      usedBy: ['TemplateSection'],
    },
    'previewBun.templateFooterBody': {
      description: 'Studio description in the shared footer',
      defaultMessage: 'Design, development and a little clarity. Working everywhere, from Madrid.',
      usedBy: ['TemplateSection'],
    },
    'previewBun.counterLabel': {
      defaultMessage: 'Interactive island',
      description: 'Label shown beside the Bun preview client counter',
      usedBy: ['Counter'],
    },
    'previewBun.homeLink': {
      defaultMessage: 'Home',
      description: 'Link from the Bun preview page to its home route',
      usedBy: ['NotFound'],
    },
    'previewBun.managerLink': {
      defaultMessage: 'Manager',
      description: 'Link from the Bun preview page to the Rakun manager',
      usedBy: ['TemplateSection'],
    },
    'previewBun.navigationLabel': {
      defaultMessage: 'Main navigation',
      description: 'Accessible label for the Bun preview route links',
      usedBy: ['TemplateSection'],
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
  contentTypes: [
    PageSection,
    Counter,
    LinkSection,
    RichSection,
    TemplateSection,
    Hero,
    ServiceCategory,
    Service,
    ServiceGrid,
    CarouselSlide,
    Carousel,
  ],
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
