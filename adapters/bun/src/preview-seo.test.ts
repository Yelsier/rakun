import { expect, test } from 'bun:test'
import type { PageOutput } from '@rakun-kit/core/contracts'

import { collectPreviewSeoReport, createPreviewSeoConfig } from './preview-seo'

const createDocument = () =>
  ({
    documentElement: { lang: 'es' },
    images: [
      { hasAttribute: () => false, alt: '' },
      { hasAttribute: () => true, alt: ' ' },
      { hasAttribute: () => true, alt: 'Photo' },
    ],
    querySelectorAll: (selector: string) =>
      selector.startsWith('h1')
        ? [
            { tagName: 'H1', textContent: ' Heading\n  text ' },
            { tagName: 'H3', textContent: 'Subheading' },
          ]
        : [
            {
              textContent: JSON.stringify({
                '@context': 'https://schema.org',
                '@graph': [
                  { '@type': ['Organization', 'LocalBusiness'] },
                  { '@type': 'Organization' },
                ],
              }),
            },
            { textContent: '{ invalid json' },
          ],
  }) as unknown as Document

test('collects rendered headings, images and JSON-LD without including the preview token', () => {
  const config = createPreviewSeoConfig({ renderMode: 'dynamic', layout: [] }, 'preview')
  const report = collectPreviewSeoReport(
    createDocument(),
    'https://example.com/page?preview=temporary-token&filter=active',
    config
  )

  expect(report.url).toBe('https://example.com/page?filter=active')
  expect(report.language).toBe('es')
  expect(report.headings).toEqual([
    { level: 1, text: 'Heading text' },
    { level: 3, text: 'Subheading' },
  ])
  expect(report.images).toEqual({ total: 3, missingAlt: 1, emptyAlt: 1 })
  expect(report.structuredData[0]).toMatchObject({
    valid: true,
    hasContext: true,
    types: ['Organization', 'LocalBusiness'],
  })
  expect(report.structuredData[1]).toMatchObject({ valid: false, hasContext: false, types: [] })
  expect(report.structuredData[1]?.error).not.toBe('')
  expect(report.robots).toBe('')
})

test('uses resolved preview SEO metadata and respects the document indexing setting', () => {
  const page = {
    renderMode: 'dynamic',
    layout: [],
    language: { code: 'en' },
    seo: {
      title: 'Preview title',
      description: 'Preview description',
      canonicalUrl: 'https://example.com/canonical',
      siteUrl: 'https://example.com',
      noIndex: true,
      openGraphTitle: 'Sharing title',
      openGraphImage: { url: 'https://example.com/image.jpg' },
      twitterCard: 'summary_large_image',
    },
  } as PageOutput

  const report = collectPreviewSeoReport(
    createDocument(),
    'https://preview.example.com/page?rakun_preview=temporary-token',
    createPreviewSeoConfig(page, 'rakun_preview')
  )
  expect(report).toMatchObject({
    url: 'https://example.com/canonical',
    title: 'Preview title',
    description: 'Preview description',
    canonical: 'https://example.com/canonical',
    siteUrl: 'https://example.com',
    language: 'en',
    robots: 'noindex',
    openGraph: { title: 'Sharing title', image: 'https://example.com/image.jpg' },
    twitter: { card: 'summary_large_image' },
  })
})
