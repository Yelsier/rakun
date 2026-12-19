import type { Props } from '../rakun'

export default function PageSection({ body, title }: Props<'PageSection'>) {
  return (
    <section className="preview-card">
      {title ? <h2>{title}</h2> : null}
      {body ? <p>{body}</p> : null}
    </section>
  )
}
