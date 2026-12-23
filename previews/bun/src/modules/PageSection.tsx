import type { Props } from '../rakun'

export default function PageSection({ body, title }: Props<'PageSection'>) {
  return (
    <section className="preview-card">
      {title ? <h2 data-rakun-field="title">{title}</h2> : null}
      {body ? <p data-rakun-field="body">{body}</p> : null}
    </section>
  )
}
