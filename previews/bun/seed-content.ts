import type { Db, Document } from 'mongodb'
import { getMediaService, ITERATOR_FIELD_NAME } from '@rakun-kit/core'
import { updateSingleRouteMap } from '@rakun-kit/core/api-utils'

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
} from './src/rakun'
import { seedPreviewLayout } from './seed-layout'

const existing = (contentType: string, document: Document) => ({
  type: 'existing',
  contentType,
  _id: document._id,
})

const inline = (name: string, data: Document) => ({
  name,
  value: { type: 'new', data: { _type: name, ...data } },
})

const richText = (text: string) => ({
  root: {
    type: 'root',
    version: 1,
    direction: 'ltr',
    format: '',
    indent: 0,
    children: [
      {
        type: 'paragraph',
        version: 1,
        direction: 'ltr',
        format: '',
        indent: 0,
        children: [
          { type: 'text', version: 1, text, detail: 0, format: 0, mode: 'normal', style: '' },
        ],
      },
    ],
  },
})

export const seedPreviewContent = async (db: Db, language: Document) => {
  const upsert = async (name: string, filter: Document, data: Document) => {
    const document = await db.collection(name).findOneAndUpdate(
      filter,
      {
        $set: { ...data, _type: name, updatedAt: new Date() },
        $setOnInsert: { createdAt: new Date() },
        $inc: { _revision: 1 },
      },
      { upsert: true, returnDocument: 'after' }
    )
    if (!document) throw new Error(`Failed to seed ${name}`)
    return document
  }

  const categories: Record<string, Document> = {}
  const media = getMediaService()
  const images: Document[] = []
  for (const artwork of ['aurora', 'borealis', 'canopy', 'ember', 'lagoon', 'studio']) {
    const key = `public/bun-preview/${artwork}.svg`
    const content = new Uint8Array(await Bun.file(new URL(`./seed-media/${artwork}.svg`, import.meta.url)).arrayBuffer())
    await media.rawAdapter.putObject({ key, mime: 'image/svg+xml', content, access: 'public' })
    images.push(await upsert('Media', { key }, {
      key,
      name: artwork,
      originalName: `${artwork}.svg`,
      access: 'public',
      mime: 'image/svg+xml',
      extension: 'svg',
      size: content.byteLength,
      width: 1200,
      height: 900,
      orientation: 'landscape',
      status: 'uploaded',
      uploadedAt: new Date(),
    }))
  }
  for (const [slug, title, description] of [
    ['strategy', 'Strategy', 'A clear direction before making anything.'],
    ['design', 'Design', 'Identity and interfaces with a sense of purpose.'],
    ['development', 'Development', 'Fast, accessible websites that are easy to look after.'],
  ]) {
    categories[slug] = await upsert(ServiceCategory.name, { slug }, {
      slug, title, description,
      image: existing('Media', images[Object.keys(categories).length]),
    })
  }

  const serviceData = [
    {
      slug: 'brand-workshop',
      title: 'Brand workshop',
      category: 'strategy',
      summary:
        'A focused session to understand your audience, sharpen your positioning and agree on the next step.',
      duration: '1 week',
      featured: true,
      deliverables: ['Discovery session', 'Positioning notes', 'Action plan'],
    },
    {
      slug: 'content-strategy',
      title: 'Content strategy',
      category: 'strategy',
      summary:
        'Give every page a job. We turn scattered ideas into a clear structure and a practical editorial plan.',
      duration: '2 weeks',
      featured: false,
      deliverables: ['Content audit', 'Sitemap', 'Editorial guidelines'],
    },
    {
      slug: 'visual-identity',
      title: 'Visual identity',
      category: 'design',
      summary:
        'A considered identity with the essentials you need to show up consistently, online and in print.',
      duration: '3–4 weeks',
      featured: true,
      deliverables: ['Logo family', 'Color and typography', 'Brand guidelines'],
    },
    {
      slug: 'web-design',
      title: 'Web design',
      category: 'design',
      summary: 'Simple, expressive websites built around your content and the people who use them.',
      duration: '3 weeks',
      featured: false,
      deliverables: ['Page layouts', 'Responsive prototype', 'Component library'],
    },
    {
      slug: 'cms-website',
      title: 'CMS website',
      category: 'development',
      summary:
        'A quick, accessible website with reusable modules and a content manager your team can make its own.',
      duration: '4–6 weeks',
      featured: true,
      deliverables: ['Website development', 'CMS setup', 'Team handover'],
    },
    {
      slug: 'website-care',
      title: 'Website care',
      category: 'development',
      summary:
        'Small improvements, regular reviews and a familiar pair of hands when your website needs attention.',
      duration: 'Monthly',
      featured: false,
      deliverables: ['Performance review', 'Content support', 'Small improvements'],
    },
  ]
  const services: Document[] = []
  for (const service of serviceData) {
    services.push(
      await upsert(
        Service.name,
        { slug: service.slug },
        {
          ...service,
          image: existing('Media', images[services.length]),
          category: existing(ServiceCategory.name, categories[service.category]),
          link: { href: '/contact', title: 'Talk about your project' },
        }
      )
    )
  }

  const section = await upsert(
    PageSection.name,
    { title: 'Small team. Close collaboration.' },
    {
      title: 'Small team. Close collaboration.',
      body: 'We are an independent studio working with people who care about what they make. You work directly with the people designing and building your project, from the first sketch to the final details.',
    }
  )

  const grid = (title: string, body: string, selected: Document[]) =>
    inline(ServiceGrid.name, {
      title: { text: title, headingLevel: 'h2' },
      body,
      services: selected.map((service) => existing(Service.name, service)),
    })
  const project = (title: string, eyebrow: string, body: string, tone: string) => ({
    type: 'new',
    data: {
      _type: CarouselSlide.name,
      title,
      eyebrow,
      body,
      tone,
      link: { href: '/contact', title: 'Make something like this' },
    },
  })

  const pages = [
    {
      slug: 'home',
      title: 'Home',
      modules: [
        inline(Hero.name, {
          eyebrow: 'Independent studio · Madrid & everywhere',
          title: { text: 'Thoughtful brands. Useful websites.', headingLevel: 'h1' },
          body: 'We help small teams find their voice and build a better presence online. Clear thinking, careful design and just enough technology.',
          link: { href: '/services', title: 'Explore our services' },
        }),
        grid(
          'A little clarity. A lot of care.',
          'From the first conversation to the day you launch, we keep things focused.',
          services.filter((service) => service.featured)
        ),
        inline(Carousel.name, {
          title: { text: 'A few things we could make together', headingLevel: 'h2' },
          slides: [
            project(
              'A slower kind of stay',
              'Olive House · Hospitality',
              'A warm identity and a welcoming website for a small guesthouse by the coast.',
              'sage'
            ),
            project(
              'Everyday objects, considered',
              'Common Goods · Retail',
              'A quiet visual world and an easy-to-browse catalogue for an independent homeware shop.',
              'sand'
            ),
            project(
              'Space for good ideas',
              'Open Room · Culture',
              'A flexible programme and a playful digital home for a neighbourhood creative space.',
              'lavender'
            ),
          ],
        }),
        { name: PageSection.name, value: existing(PageSection.name, section) },
        inline(LinkSection.name, {
          label: 'Meet the studio',
          link: { href: '/about', title: 'Meet the studio' },
        }),
      ],
    },
    {
      slug: 'services',
      title: 'Services',
      modules: [
        inline(Hero.name, {
          eyebrow: 'What we do',
          title: { text: 'The right help, at the right moment.', headingLevel: 'h1' },
          body: 'Start with one small piece or bring us in for the whole journey. Our services work well together, but each can stand on its own.',
        }),
        ...Object.entries(categories).map(([slug, category]) =>
          grid(
            category.title,
            category.description,
            services.filter(
              (service) => serviceData.find((item) => item.slug === service.slug)?.category === slug
            )
          )
        ),
        inline(LinkSection.name, {
          label: 'Tell us what you need',
          link: { href: '/contact', title: 'Tell us what you need' },
        }),
      ],
    },
    {
      slug: 'about',
      title: 'Studio',
      modules: [
        inline(Hero.name, {
          eyebrow: 'The studio',
          title: { text: 'Small by choice. Curious by nature.', headingLevel: 'h1' },
          body: 'Forma is a small design and development studio based in Madrid. We work with independent businesses, cultural projects and teams doing useful things.',
        }),
        { name: PageSection.name, value: existing(PageSection.name, section) },
        inline(RichSection.name, {
          title: { text: 'How we work', headingLevel: 'h2' },
          body: richText(
            'We start by listening. Then we make a clear plan, share work early and refine it together. We prefer a few useful pages to an endless sitemap, and simple tools your team can use with confidence. After launch, we stay close enough to help things grow.'
          ),
        }),
        inline(LinkSection.name, {
          label: 'Find your starting point',
          link: { href: '/services', title: 'Find your starting point' },
        }),
        inline(Counter.name, { initial: 1 }),
      ],
    },
    {
      slug: 'contact',
      title: 'Contact',
      modules: [
        inline(Hero.name, {
          eyebrow: 'Say hello',
          title: { text: 'What are you working on?', headingLevel: 'h1' },
          body: 'Tell us a little about your project, your timing and what you have in mind. A short email is a good place to start.',
          link: { href: 'mailto:hello@forma.example', title: 'hello@forma.example' },
        }),
        inline(RichSection.name, {
          title: { text: 'A useful first conversation', headingLevel: 'h2' },
          body: richText(
            'You do not need a finished brief. A few lines about your team, the challenge and your preferred launch date are enough. We can work out the rest together. This is a fictional studio for the Rakun demo; the example email address does not receive messages.'
          ),
        }),
      ],
    },
  ]

  const seededPages = []
  for (const page of pages) {
    seededPages.push(
      await upsert(
        Page.name,
        { 'slug.en': page.slug },
        {
          title: { _tag: 'Translatable', en: page.title },
          slug: { _tag: 'Translatable', en: page.slug },
          _trashed: false,
          _visibility: 'published',
          [ITERATOR_FIELD_NAME]: page.modules.map((module, index) => ({
            ...module,
            uid: `bun-preview-${page.slug}-${index}`,
          })),
        }
      )
    )
  }

  await db.collection('RouteSettings').updateOne(
    { key: 'default' },
    {
      $set: {
        key: 'default',
        homePage: existing(Page.name, seededPages[0]),
        _type: 'RouteSettings',
        updatedAt: new Date(),
      },
      $setOnInsert: { createdAt: new Date() },
    },
    { upsert: true }
  )

  await seedPreviewLayout(db)
  const route = await db.collection('Route').findOne({ contentType: Page.name, field: 'slug' })
  if (!route) throw new Error('Failed to find the configured page route')
  for (const page of seededPages) {
    await db.collection('RouteLocaleVariant').updateOne(
      { routeId: route._id, groupId: page._id, languageId: language._id },
      {
        $set: {
          routeId: route._id,
          routeKey: 'pages',
          contentType: Page.name,
          groupId: page._id,
          languageId: language._id,
          documentId: page._id,
          _type: 'RouteLocaleVariant',
          updatedAt: new Date(),
        },
        $setOnInsert: { createdAt: new Date() },
      },
      { upsert: true }
    )
    await updateSingleRouteMap({ contentType: Page.name, contentTypeId: page._id.toString() })
  }
  return {
    pages: seededPages.length,
    services: services.length,
    categories: Object.keys(categories).length,
    images: images.length,
  }
}
