import { ContentType, f, getPublicContext } from '@rakun-kit/core'
import { getTranslatedLink } from '@rakun-kit/core/api-utils'

export const ProductDetail = new ContentType({
  name: 'ProductDetail',
  permissions: 'Product',
  modulePicker: { title: 'tenantsPreview.productDetail' },
  fields: {},
  hooks: {
    onGet: ({ data, context }) => ({
      ...data,
      title: context.route?.info?.title,
      description: context.route?.info?.description,
    }),
  },
}).hideFromManager()

export const Product = new ContentType({
  name: 'Product',
  permissions: 'Product',
  versioning: true,
  documentVisibility: true,
  menu: {
    title: 'tenantsPreview.products',
    category: 'tenantsPreview.category',
    icon: 'Package',
  },
  fields: {
    title: f.string().required(),
    slug: f.string().type('Slug').required(),
    description: f.string().type('Textarea').required(),
    image: f.file().type('Image').thumbnail().optional(),
  },
  listFields: ['title', 'slug'],
  uniques: [['slug']],
  iterator: [{ contentType: ProductDetail, type: 'new' }],
})

export type CatalogProduct = {
  id: string
  title: string
  description: string
  href: string
}

export const Catalog = new ContentType({
  name: 'Catalog',
  permissions: 'Catalog',
  modulePicker: { title: 'tenantsPreview.catalog' },
  fields: {
    title: f.string().required(),
    body: f.string().type('Textarea').optional(),
  },
  hooks: {
    onGet: async ({ data, context }) => {
      if (context.surface !== 'web' && context.surface !== 'preview') return data
      // The public route context narrows this query before pagination and counts.
      const { items } = await context.db.list(Product, {
        options: { limit: 'all' },
      })
      const products: CatalogProduct[] = []
      for (const product of items) {
        products.push({
          id: product._id,
          title: product.title,
          description: product.description,
          href: await getTranslatedLink('products', product._id, 'en'),
        })
      }
      return { ...data, products, publicTenantId: getPublicContext()?.tenantId }
    },
  },
}).hideFromManager()

export const Page = new ContentType({
  name: 'Page',
  permissions: 'Page',
  versioning: true,
  menu: { title: 'tenantsPreview.pages', icon: 'FileText' },
  fields: {
    title: f.string().translatable().required(),
    slug: f.string().type('Slug').translatable().required(),
  },
  iterator: [{ contentType: Catalog, type: 'new' }],
  listFields: ['title', 'slug'],
  uniques: [['slug']],
})
