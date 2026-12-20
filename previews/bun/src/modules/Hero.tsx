import { Link } from '@rakun-kit/bun'

import type { Props } from '../rakun'

export default function Hero({ eyebrow, title, body, link }: Props<'Hero'>) {
  return (
    <section className="preview-hero">
      {eyebrow ? (
        <p className="preview-eyebrow" data-rakun-field="eyebrow">
          {eyebrow}
        </p>
      ) : null}
      <h1 data-rakun-field="title">{title}</h1>
      {body ? (
        <p className="preview-intro" data-rakun-field="body">
          {body}
        </p>
      ) : null}
      {link ? (
        <Link className="preview-button" href={link.href} data-rakun-field="link">
          {link.title}
          <span aria-hidden="true"> ↗</span>
        </Link>
      ) : null}
    </section>
  )
}
