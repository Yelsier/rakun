import { describe, expect, it } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { Title } from './Title'

import type { TitleValue } from '@rakun-kit/core'

describe('Title', () => {
  it('renders the selected heading and forwards native heading attributes', () => {
    const title: TitleValue = { text: 'A < heading', headingLevel: 'h4' }
    expect(
      renderToStaticMarkup(<Title {...title} className="headline" id="intro" aria-label="Intro" />)
    ).toBe('<h4 class="headline" id="intro" aria-label="Intro">A &lt; heading</h4>')
  })

  it('marks explicitly bound titles for local preview updates', () => {
    expect(
      renderToStaticMarkup(<Title text="Heading" headingLevel="h2" data-rakun-field="title" />)
    ).toContain('data-rakun-preview="title"')
    expect(
      renderToStaticMarkup(
        <Title
          text="Heading"
          headingLevel="h2"
          data-rakun-field="title"
          data-rakun-preview="server"
        />
      )
    ).toContain('data-rakun-preview="server"')
  })
})
