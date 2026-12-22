'use client'

import { useState } from 'react'
import { Link } from '@rakun-kit/bun'
import { Title, useClientT } from '@rakun-kit/react'

import type { Props } from '../rakun'

export default function Carousel({ title, slides }: Props<'Carousel'>) {
  const [active, setActive] = useState(0)
  const t = useClientT()
  const index = slides.length ? active % slides.length : 0
  const slide = slides[index]

  return (
    <section
      className="preview-section"
      aria-label={title.text}
      data-rakun-field="title"
      data-rakun-preview="title"
      data-rakun-preview-attribute="aria-label"
      aria-roledescription={t({ key: 'previewBun.carouselRole' })}
    >
      <div className="preview-section-heading preview-carousel-heading">
        <Title {...title} className="preview-section-title" data-rakun-field="title" />
        {slides.length > 1 ? (
          <div className="preview-carousel-controls">
            <button
              type="button"
              aria-label={t({ key: 'previewBun.previousSlide' })}
              onClick={() => setActive((index + slides.length - 1) % slides.length)}
            >
              ←
            </button>
            <span>
              {index + 1} / {slides.length}
            </span>
            <button
              type="button"
              aria-label={t({ key: 'previewBun.nextSlide' })}
              onClick={() => setActive((index + 1) % slides.length)}
            >
              →
            </button>
          </div>
        ) : null}
      </div>
      {slide ? (
        <article
          data-rakun-field={`slides.${index}.tone`}
          className={`preview-slide preview-slide-${slide.tone}`}
          aria-live="polite"
          aria-atomic="true"
        >
          <div className="preview-slide-art" aria-hidden="true">
            <span />
            <span />
          </div>
          <div className="preview-slide-copy">
            {slide.eyebrow ? (
              <p
                className="preview-eyebrow"
                data-rakun-field={`slides.${index}.eyebrow`}
                data-rakun-preview="text"
              >
                {slide.eyebrow}
              </p>
            ) : null}
            <h3 data-rakun-field={`slides.${index}.title`} data-rakun-preview="text">
              {slide.title}
            </h3>
            {slide.body ? (
              <p data-rakun-field={`slides.${index}.body`} data-rakun-preview="text">
                {slide.body}
              </p>
            ) : null}
            {slide.link ? (
              <Link href={slide.link.href} data-rakun-field={`slides.${index}.link`}>
                {slide.link.title} <span aria-hidden="true">↗</span>
              </Link>
            ) : null}
          </div>
        </article>
      ) : null}
    </section>
  )
}
