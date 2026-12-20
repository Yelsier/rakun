import { useT } from '@rakun-kit/react'
import { Link } from '@rakun-kit/bun'

import type { Props } from '../rakun'

export default function TemplateSection({ placement }: Props<'TemplateSection'>) {
  const t = useT()

  if (placement === 'header') {
    return (
      <header className="preview-header" data-rakun-field="placement">
        <Link className="preview-brand" href="/">
          {t({ key: 'previewBun.brand' })}
        </Link>
        <nav aria-label={t({ key: 'previewBun.navigationLabel' })}>
          <Link href="/services">{t({ key: 'previewBun.servicesLink' })}</Link>
          <Link href="/about">{t({ key: 'previewBun.aboutLink' })}</Link>
          <Link href="/contact">
            {t({ key: 'previewBun.contactLink' })} <span aria-hidden="true">↗</span>
          </Link>
        </nav>
      </header>
    )
  }

  return (
    <footer className="preview-footer" data-rakun-field="placement">
      <h2>{t({ key: 'previewBun.templateFooterTitle' })}</h2>
      <p>{t({ key: 'previewBun.templateFooterBody' })}</p>
      <div className="preview-footer-links">
        <Link href="/contact">{t({ key: 'previewBun.contactLink' })} ↗</Link>
        <Link href="/manager">{t({ key: 'previewBun.managerLink' })}</Link>
      </div>
    </footer>
  )
}
