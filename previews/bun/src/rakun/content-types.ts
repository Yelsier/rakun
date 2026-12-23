import type { DataFront } from '@rakun-kit/core/types'
import { ContentType, f } from '@rakun-kit/core'

export const PageSection = new ContentType({
  name: 'PageSection',
  menu: {
    title: 'previewBun.contentTypes.pageSection.menu',
    icon: 'LayoutTemplate',
    category: 'previewBun.contentTypes.category',
  },
  fields: {
    title: f.string().required(),
    body: f.string().type('Textarea').optional(),
  },
  listFields: ['title'],
})

export const Counter = new ContentType({
  name: 'Counter',
  fields: {
    initial: f.number().optional(),
  },
})

export const LinkSection = new ContentType({
  name: 'LinkSection',
  fields: {
    label: f.string().required(),
    link: f.link().required(),
  },
})

export const RichSection = new ContentType({
  name: 'RichSection',
  fields: {
    title: f.title('h2'),
    body: f.string().type('RichText').optional(),
  },
  listFields: ['title'],
})

export const Header = new ContentType({
  name: 'Header',
  menu: {
    title: 'previewBun.contentTypes.header.menu',
    icon: 'PanelTop',
    category: 'previewBun.contentTypes.layout.category',
  },
  fields: {
    brand: f.string().required(),
    navigation: f.array(f.link()).required(),
  },
  listFields: ['brand'],
})

export const Footer = new ContentType({
  name: 'Footer',
  menu: {
    title: 'previewBun.contentTypes.footer.menu',
    icon: 'PanelBottom',
    category: 'previewBun.contentTypes.layout.category',
  },
  fields: {
    title: f.string().required(),
    body: f.string().type('Textarea').optional(),
    links: f.array(f.link()).required(),
  },
  listFields: ['title'],
})

export const Hero = new ContentType({
  name: 'Hero',
  modulePicker: {
    title: 'previewBun.modules.hero.title',
    description: 'previewBun.modules.hero.description',
  },
  fields: {
    eyebrow: f.string().optional(),
    title: f.title('h1').min(5).max(60),
    body: f.string().type('Textarea').optional(),
    link: f.link().optional(),
  },
  listFields: ['title'],
})

export const ServiceCategory = new ContentType({
  name: 'ServiceCategory',
  menu: {
    title: 'previewBun.contentTypes.serviceCategory.menu',
    icon: 'Tags',
    category: 'previewBun.contentTypes.category',
  },
  fields: {
    title: f.string(),
    slug: f.string().type('Slug'),
    description: f.string().type('Textarea').optional(),
    image: f.file().type('Image').thumbnail().optional(),
  },
  listFields: ['title', 'slug'],
  uniques: [['slug']],
})

export const Service = new ContentType({
  name: 'Service',
  dynamicDataSource: true,
  menu: {
    title: 'previewBun.contentTypes.service.menu',
    icon: 'BriefcaseBusiness',
    category: 'previewBun.contentTypes.category',
  },
  fields: {
    title: f.string(),
    slug: f.string().type('Slug'),
    summary: f.string().type('Textarea'),
    image: f.file().type('Image').thumbnail().optional(),
    category: f.relation(ServiceCategory, 'existing'),
    duration: f.string().optional(),
    featured: f.boolean().optional(),
    deliverables: f.array(f.string()).optional(),
    link: f.link().optional(),
  },
  listFields: ['title', 'category.title', 'featured'],
  uniques: [['slug']],
})

export const ServiceGrid = new ContentType({
  name: 'ServiceGrid',
  modulePicker: {
    title: 'previewBun.modules.serviceGrid.title',
    description: 'previewBun.modules.serviceGrid.description',
  },
  fields: {
    title: f.title('h2'),
    body: f.string().type('Textarea').optional(),
    services: f.relation(Service, 'existing').multiple(),
  },
  listFields: ['title'],
})

export const CarouselSlide = new ContentType({
  name: 'CarouselSlide',
  fields: {
    eyebrow: f.string().optional(),
    title: f.string(),
    body: f.string().type('Textarea').optional(),
    tone: f.select(['sage', 'sand', 'lavender']).segmented(),
    link: f.link().optional(),
  },
}).hideFromManager()

export const Carousel = new ContentType({
  name: 'Carousel',
  modulePicker: {
    title: 'previewBun.modules.carousel.title',
    description: 'previewBun.modules.carousel.description',
  },
  fields: {
    title: f.title('h2'),
    slides: f.relation(CarouselSlide, 'new').multiple().min(1),
  },
  listFields: ['title'],
})

export const Page = new ContentType({
  name: 'Page',
  permissions: 'Page',
  menu: {
    title: 'previewBun.contentTypes.page.menu',
    icon: 'FileText',
    category: 'previewBun.contentTypes.category',
  },
  fields: {
    title: f.string().translatable().required(),
    slug: f.string().type('Slug').translatable().required(),
  },
  iterator: [
    { contentType: Hero, type: 'new' },
    { contentType: ServiceGrid, type: 'new' },
    { contentType: Carousel, type: 'new' },
    { contentType: PageSection, type: 'existing' },
    { contentType: Counter, type: 'new' },
    { contentType: LinkSection, type: 'new' },
    { contentType: RichSection, type: 'new' },
  ],
  listFields: ['title', 'slug'],
  uniques: [['slug']],
})

export const keyedContentTypes = {
  Carousel,
  CarouselSlide,
  Counter,
  Footer,
  Header,
  Hero,
  LinkSection,
  Page,
  PageSection,
  RichSection,
  Service,
  ServiceCategory,
  ServiceGrid,
}

export type Props<T extends keyof typeof keyedContentTypes> = DataFront<
  (typeof keyedContentTypes)[T]
>
