import { Title } from '@rakun-kit/react'
import type { ReactNode } from 'react'
import { Fragment } from 'react'

import type { Props } from '../rakun'

type RichTextNode = {
  type: string
  children?: RichTextNode[]
  text?: string
  format?: number
  tag?: string
  listType?: string
  url?: string
  src?: string
  alt?: string
}

const IS_BOLD = 1
const IS_ITALIC = 1 << 1
const IS_STRIKETHROUGH = 1 << 2
const IS_UNDERLINE = 1 << 3

function renderNodes(nodes: RichTextNode[] | undefined): ReactNode {
  if (!Array.isArray(nodes)) return null

  return nodes.map((node, index) => {
    const children = renderNodes(node.children)

    switch (node.type) {
      case 'text': {
        const format = node.format ?? 0
        let text: ReactNode = node.text
        if (format & IS_BOLD) text = <strong>{text}</strong>
        if (format & IS_ITALIC) text = <em>{text}</em>
        if (format & IS_STRIKETHROUGH) text = <s>{text}</s>
        if (format & IS_UNDERLINE) text = <u>{text}</u>
        return <span key={index}>{text}</span>
      }
      case 'paragraph':
        return <p key={index}>{children}</p>
      case 'heading': {
        const Heading = node.tag === 'h1' || node.tag === 'h3' ? node.tag : 'h2'
        return (
          <Heading key={index} className="font-serif text-2xl font-bold">
            {children}
          </Heading>
        )
      }
      case 'quote':
        return (
          <blockquote key={index} className="border-s-2 ps-4 italic">
            {children}
          </blockquote>
        )
      case 'list':
        return node.listType === 'number' ? (
          <ol key={index} className="list-decimal ps-6">
            {children}
          </ol>
        ) : (
          <ul key={index} className="list-disc ps-6">
            {children}
          </ul>
        )
      case 'listitem':
        return <li key={index}>{children}</li>
      case 'link':
      case 'autolink':
        return (
          <a key={index} href={node.url}>
            {children}
          </a>
        )
      case 'image':
        return node.src ? <img key={index} src={node.src} alt={node.alt ?? ''} /> : null
      case 'linebreak':
        return <br key={index} />
      default:
        return <Fragment key={index}>{children}</Fragment>
    }
  })
}

export default function RichSection({ title, body }: Props<'RichSection'>) {
  const root = body?.root as RichTextNode | undefined

  return (
    <section className="preview-card min-w-0 space-y-4 wrap-anywhere">
      <Title
        {...title}
        className="preview-card-title font-serif text-3xl font-bold"
        data-rakun-field="title"
      />
      <div className="space-y-4" data-rakun-field="body">
        {renderNodes(root?.children)}
      </div>
    </section>
  )
}
