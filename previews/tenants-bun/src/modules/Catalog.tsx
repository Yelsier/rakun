import { Link } from '@rakun-kit/bun'
import { useT } from '@rakun-kit/react'
import type { CatalogProduct } from '../rakun/content-types'

export default function Catalog({
  title,
  body,
  products = [],
  publicTenantId,
}: {
  title: string
  body?: string
  products?: CatalogProduct[]
  publicTenantId?: string
}) {
  const t = useT()
  return (
    <main>
      <nav aria-label={t({ key: 'tenantsPreview.navigation' })}>
        <Link href="/">{t({ key: 'tenantsPreview.home' })}</Link>
        <Link href="/products/acme/">{t({ key: 'tenantsPreview.acme' })}</Link>
        <Link href="/products/beta/">{t({ key: 'tenantsPreview.beta' })}</Link>
        <a href="/manager">{t({ key: 'tenantsPreview.manager' })}</a>
      </nav>
      <p className="scope">
        {t({ key: publicTenantId ? 'tenantsPreview.scoped' : 'tenantsPreview.shared' })}
      </p>
      <h1 data-rakun-field="title">{title}</h1>
      {body && <p data-rakun-field="body">{body}</p>}
      <div className="products">
        {products.map((product) => (
          <article key={product.id}>
            <h2>{product.title}</h2>
            <p>{product.description}</p>
            {product.href && <Link href={product.href}>{t({ key: 'tenantsPreview.detail' })}</Link>}
          </article>
        ))}
      </div>
      {!products.length && <p>{t({ key: 'tenantsPreview.empty' })}</p>}
    </main>
  )
}
