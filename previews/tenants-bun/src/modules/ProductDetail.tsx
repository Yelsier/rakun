import { Link } from '@rakun-kit/bun'
import { useT } from '@rakun-kit/react'

export default function ProductDetail({
  title,
  description,
}: {
  title?: string
  description?: string
}) {
  const t = useT()
  return (
    <main>
      <Link href="/">{t({ key: 'tenantsPreview.home' })}</Link>
      <article>
        <h1 data-rakun-field="title">{title}</h1>
        <p data-rakun-field="description">{description}</p>
      </article>
    </main>
  )
}
