import { describe, expect, it } from 'bun:test'

import ContentType from '../../../lib/ContentType'
import { f } from '../../../lib/fields'
import { toEditableContentSnapshot } from './contentCollaboration'

const Page = new ContentType({
  name: 'TemplateOrderCollaborationTestPage',
  fields: { title: f.string() },
})

describe('content collaboration editable snapshot', () => {
  it('excludes publication state from both saved and legacy working snapshots', () => {
    for (const _visibility of ['draft', 'published', 'hidden']) {
      expect(
        toEditableContentSnapshot(Page, {
          title: 'Pending edits',
          _visibility,
          _type: Page.name,
        })
      ).toEqual({ title: 'Pending edits', _type: Page.name })
    }
  })
  it('hydrates the saved per-page shared order without copying read-only metadata', () => {
    expect(
      toEditableContentSnapshot(Page, {
        _id: 'page',
        _type: Page.name,
        _revision: 4,
        title: 'Title',
        _templateOrder: ['footer', 'hero'],
        createdBy: 'owner',
      })
    ).toEqual({ _type: Page.name, title: 'Title', _templateOrder: ['footer', 'hero'] })
  })

  it('keeps pages with no order override on their default composition', () => {
    expect(toEditableContentSnapshot(Page, { title: 'Title' })).toEqual({ title: 'Title' })
  })
})
