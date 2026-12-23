import { Title } from '@rakun-kit/react'
import { Link } from '@rakun-kit/bun'

import type { Props } from '../rakun'

export default function ServiceGrid({ title, body, services }: Props<'ServiceGrid'>) {
  return (
    <section className="preview-section">
      <div className="preview-section-heading">
        <Title {...title} className="preview-section-title" data-rakun-field="title" />
        {body ? <p data-rakun-field="body">{body}</p> : null}
      </div>
      <div className="preview-service-grid" data-rakun-field="services">
        {services.map((service) => (
          <article className="preview-service" key={service._id} data-rakun-field="services">
            <p className="preview-eyebrow">{service.category.title}</p>
            <h3>{service.title}</h3>
            <p>{service.summary}</p>
            {service.deliverables?.length ? (
              <ul>
                {service.deliverables.map((item, index) => (
                  <li key={index}>{item}</li>
                ))}
              </ul>
            ) : null}
            <div className="preview-service-meta">
              {service.duration ? <span>{service.duration}</span> : null}
              {service.link ? (
                <Link href={service.link.href}>
                  {service.link.title} <span aria-hidden="true">↗</span>
                </Link>
              ) : null}
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}
