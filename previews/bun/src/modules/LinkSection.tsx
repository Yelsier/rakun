import { Link } from '@rakun-kit/bun'

import type { Props } from '../rakun'

export default function LinkSection({ label, link }: Props<'LinkSection'>) {
  return (
    <section className="preview-card">
      <Link href={link.href} data-rakun-field="link" data-rakun-preview="link">
        <span data-rakun-field={link.title ? 'link' : 'label'}>{link.title || label}</span>
        <span aria-hidden="true"> ↗</span>
      </Link>
    </section>
  )
}
