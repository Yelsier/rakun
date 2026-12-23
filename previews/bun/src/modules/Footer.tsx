import { Link } from '@rakun-kit/bun'

import type { Props } from '../rakun'

export default function Footer({ title, body, links }: Props<'Footer'>) {
  return (
    <footer className="preview-footer">
      <h2 data-rakun-field="title">{title}</h2>
      {body ? <p data-rakun-field="body">{body}</p> : null}
      <div className="preview-footer-links">
        {links.map((link, index) => (
          <Link href={link.href} key={index} data-rakun-field={`links.${index}`}>
            {link.title}
            {index === 0 ? <span aria-hidden="true"> ↗</span> : null}
          </Link>
        ))}
      </div>
    </footer>
  )
}
