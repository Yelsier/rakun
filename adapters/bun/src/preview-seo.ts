import type { PageOutput } from '@rakun-kit/core/contracts'

const getSeoImageUrl = (value: unknown): string => {
  if (!value || typeof value !== 'object' || !('url' in value)) return ''
  return typeof value.url === 'string' ? value.url : ''
}

export const createPreviewSeoConfig = (page: PageOutput, tokenParam: string) => {
  const { seo, language } = page
  return {
    tokenParam,
    title: seo?.title ?? '',
    description: seo?.description ?? '',
    canonical: seo?.canonicalUrl ?? '',
    siteUrl: seo?.siteUrl ?? '',
    robots: seo?.noIndex ? 'noindex' : '',
    language: language?.code ?? '',
    openGraph: {
      title: seo?.openGraphTitle ?? '',
      description: seo?.openGraphDescription ?? '',
      image: getSeoImageUrl(seo?.openGraphImage),
      url: seo?.openGraphUrl ?? '',
      type: seo?.openGraphType ?? '',
    },
    twitter: {
      card: seo?.twitterCard ?? '',
      title: seo?.twitterTitle ?? '',
      description: seo?.twitterDescription ?? '',
      image: getSeoImageUrl(seo?.twitterImage),
    },
  }
}

export type PreviewSeoConfig = ReturnType<typeof createPreviewSeoConfig>

const getStructuredDataNodes = (value: unknown): unknown[] => {
  if (Array.isArray(value)) return value
  if (!value || typeof value !== 'object') return []
  if ('@graph' in value && Array.isArray(value['@graph'])) return value['@graph']
  return [value]
}

const hasStructuredDataContext = (value: unknown): boolean => {
  if (!value || typeof value !== 'object' || !('@context' in value)) return false
  const context = value['@context']
  if (typeof context === 'string') return Boolean(context.trim())
  if (Array.isArray(context)) return context.length > 0
  return Boolean(context && typeof context === 'object')
}

const getStructuredDataTypes = (node: unknown): string[] => {
  if (!node || typeof node !== 'object' || !('@type' in node)) return []
  const type = node['@type']
  if (typeof type === 'string') return [type]
  return Array.isArray(type) ? type.filter((item): item is string => typeof item === 'string') : []
}

const readStructuredData = (script: Element) => {
  const raw = (script.textContent ?? '').trim()
  try {
    const value: unknown = JSON.parse(raw)
    const nodes = getStructuredDataNodes(value)
    return {
      raw,
      valid: true,
      hasContext: hasStructuredDataContext(value) || nodes.some(hasStructuredDataContext),
      types: Array.from(new Set(nodes.flatMap(getStructuredDataTypes))),
      error: '',
    }
  } catch (error) {
    return {
      raw,
      valid: false,
      hasContext: false,
      types: [],
      error: error instanceof Error ? error.message : 'Invalid JSON',
    }
  }
}

export const collectPreviewSeoReport = (
  document: Document,
  href: string,
  config: PreviewSeoConfig
) => {
  const { tokenParam, ...seo } = config
  const publicUrl = new URL(href)
  publicUrl.searchParams.delete(tokenParam)
  const images = Array.from(document.images)

  return {
    ...seo,
    url: seo.canonical || publicUrl.toString(),
    language: seo.language || document.documentElement.lang.trim(),
    headings: Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6')).map((heading) => ({
      level: Number(heading.tagName.slice(1)),
      text: (heading.textContent ?? '').trim().replace(/\s+/g, ' '),
    })),
    images: {
      total: images.length,
      missingAlt: images.filter((image) => !image.hasAttribute('alt')).length,
      emptyAlt: images.filter((image) => image.hasAttribute('alt') && !image.alt.trim()).length,
    },
    structuredData: Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map(
      readStructuredData
    ),
  }
}
