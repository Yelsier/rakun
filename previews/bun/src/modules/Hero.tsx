import { Title } from '@rakun-kit/react'
import { Link } from '@rakun-kit/bun'

import type { Props } from '../rakun'

export default function Hero({ eyebrow, title, body, link }: Props<'Hero'>) {
  return (
    <section className="preview-hero">
      {eyebrow ? (
        <p className="preview-eyebrow" data-rakun-field="eyebrow" data-rakun-preview="text">
          {eyebrow}
        </p>
      ) : null}
      <Title {...title} className="preview-hero-title" data-rakun-field="title" />
      {body ? (
        <p className="preview-intro" data-rakun-field="body" data-rakun-preview="text">
          {body}
        </p>
      ) : null}
      {link ? (
        <Link
          className="preview-button"
          href={link.href}
          data-rakun-field="link"
          data-rakun-preview="link"
        >
          {link.title}
          <span aria-hidden="true"> ↗</span>
        </Link>
      ) : null}
    </section>
  )
}
