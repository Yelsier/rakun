import type { ManagerLanguagePack } from '@rakun-kit/core/contracts'
import { esManagerMessages } from '@rakun-kit/manager-locales/es'

export const managerLanguages: ManagerLanguagePack[] = [
  {
    code: 'en',
    name: 'English',
    messages: {
      'tenantsPreview.category': 'Tenant preview',
      'tenantsPreview.products': 'Products',
      'tenantsPreview.productDetail': 'Product details',
      'tenantsPreview.catalog': 'Public product catalog',
      'tenantsPreview.pages': 'Pages',
      'field.description': 'Description',
      'field.image': 'Image',
    },
  },
  {
    code: 'es',
    name: 'Español',
    messages: {
      ...esManagerMessages,
      'tenantsPreview.category': 'Pruebas de tenants',
      'tenantsPreview.products': 'Productos',
      'tenantsPreview.productDetail': 'Detalle del producto',
      'tenantsPreview.catalog': 'Catálogo público de productos',
      'tenantsPreview.pages': 'Páginas',
      'field.description': 'Descripción',
      'field.image': 'Imagen',
    },
  },
]
