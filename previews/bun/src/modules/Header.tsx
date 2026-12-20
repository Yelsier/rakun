import { useT } from '@rakun-kit/react'
import { Link } from '@rakun-kit/bun'

import type { Props } from '../rakun'

export default function Header({ brand, navigation }: Props<'Header'>) {
  const t = useT()

  return (
    <header className="preview-header">
      <Link className="preview-brand" href="/" data-rakun-field="brand">
        {brand}
      </Link>
      <nav aria-label={t({ key: 'previewBun.navigationLabel' })}>
        {navigation.map((link, index) => (
          <Link href={link.href} key={index} data-rakun-field={`navigation.${index}`}>
            {link.title}
            {index === navigation.length - 1 ? <span aria-hidden="true"> ↗</span> : null}
          </Link>
        ))}
      </nav>
    </header>
  )
}
