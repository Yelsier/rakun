import { useT } from '@rakun-kit/react'

export default function NotFound() {
  const t = useT()
  return (
    <main>
      <h1>{t({ key: 'tenantsPreview.notFound' })}</h1>
    </main>
  )
}
