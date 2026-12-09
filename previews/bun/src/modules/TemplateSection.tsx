import { useT } from '@rakun-kit/react'

import type { Props } from '../rakun'

export default function TemplateSection({ placement }: Props<'TemplateSection'>) {
  const t = useT()

  return (
    <section className="rounded-2xl border border-dashed border-preview-accent bg-preview-paper px-6 py-5">
      <h2 className="m-0 text-xl font-bold text-preview-accent">
        {placement === 'header'
          ? t({ key: 'previewBun.templateHeaderTitle' })
          : t({ key: 'previewBun.templateFooterTitle' })}
      </h2>
      <p className="mb-0 text-sm leading-relaxed text-preview-muted">
        {placement === 'header'
          ? t({ key: 'previewBun.templateHeaderBody' })
          : t({ key: 'previewBun.templateFooterBody' })}
      </p>
    </section>
  )
}
