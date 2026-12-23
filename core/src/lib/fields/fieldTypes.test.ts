import { describe, expect, it } from 'bun:test'

import ContentType from '../ContentType'
import {
  encodeContentTypeForManager,
  getContentTypesForManager,
  registerContentType,
} from '../Registry'
import { ITERATOR_FIELD_NAME, SEO_FIELD_NAME, TEMPLATE_FIELD_NAME } from '../systemFields'
import { Fields, f } from './index'
import { getListField } from '../utils/getListField'
import type { DataInput } from '../types'

const TypeRegressionCT = new ContentType({
  name: 'TypeRegression',
  fields: {
    slug: Fields.string().translatable().required(),
  },
})

type TypeRegressionInput = DataInput<typeof TypeRegressionCT>

const _singleWrappedSlug: TypeRegressionInput['slug'] = {
  _tag: 'Translatable',
  en: 'hello',
}

const _nestedSlugIsRejected: TypeRegressionInput['slug'] = {
  _tag: 'Translatable',
  // @ts-expect-error Translatable fields should not be wrapped twice.
  en: {
    _tag: 'Translatable',
    en: 'hello',
  },
}

describe('field type inference', () => {
  it('exports f as the concise Fields alias', () => {
    expect(f).toBe(Fields)
  })

  it('marks a single image as the record thumbnail without changing its value', () => {
    const base = f.file().type('Image')
    const field = base.optional().thumbnail().optimize().translatable()
    expect(base.meta.isThumbnail).toBeUndefined()
    expect(field.meta.isThumbnail).toBe(true)
    expect(field.state.required).toBe(false)
    expect(field.state.translatable).toBe(true)
    expect(f.file().type('Image').thumbnail().optional().meta.isThumbnail).toBe(true)
    const reference = { type: 'existing', contentType: 'Media', _id: '507f1f77bcf86cd799439011' }
    expect(base.thumbnail().getInputSchema().parse(reference)).toEqual(reference)
    expect(() => base.thumbnail().multiple()).toThrow('single Image')
    expect(() => base.thumbnail().type('Video')).toThrow('single Image')
  })

  it('encodes the first manager-visible thumbnail for relations and content references', () => {
    const Target = new ContentType({
      name: 'ThumbnailTarget',
      fields: {
        hidden: f.file().type('Image').thumbnail().apiOnly(),
        image: f.file().type('Image').thumbnail().optional(),
        other: f.file().type('Image').thumbnail(),
      },
    })
    registerContentType(Target)
    const Parent = new ContentType({
      name: 'ThumbnailParent',
      fields: {
        relation: f.relation(Target, 'existing'),
        reference: f.contentReference(Target.name),
      },
    })
    const encoded = encodeContentTypeForManager(Parent)
    expect(encodeContentTypeForManager(Target).thumbnailField).toBe('image')
    expect(encoded.fields.relation.contentType).toHaveProperty('thumbnailField', 'image')
    expect(encoded.fields.reference.contentType).toHaveProperty('thumbnailField', 'image')
    expect(encodeContentTypeForManager(Target).fields.image.isThumbnail).toBe(true)
    expect(encodeContentTypeForManager(Parent).thumbnailField).toBeUndefined()
  })

  it('makes fields required by default and supports explicit optional fields', () => {
    const PresenceDefaults = new ContentType({
      name: 'PresenceDefaults',
      fields: {
        title: Fields.string(),
        description: Fields.string().optional(),
      },
    })
    const encoded = encodeContentTypeForManager(PresenceDefaults)

    expect(() => PresenceDefaults.validate({ _type: PresenceDefaults.name })).toThrow(
      'Required field is missing'
    )
    expect(
      PresenceDefaults.validate({
        _type: PresenceDefaults.name,
        title: 'Required by default',
      }).description
    ).toBeUndefined()
    expect(encoded.fields.title.isRequired).toBe(true)
    expect(encoded.fields.description.isRequired).toBe(false)
  })

  it('keeps translatable string fields runtime-compatible', () => {
    expect(
      TypeRegressionCT.getInputSchema().parse({
        _type: 'TypeRegression',
        slug: _singleWrappedSlug,
      }).slug
    ).toEqual(_singleWrappedSlug)
  })

  it('validates title text and the six heading levels, including legacy text', () => {
    const field = f.title('h1')
    const value = { text: 'Example', headingLevel: 'h3' }
    expect(field.getInputSchema().parse(value)).toEqual(value)
    expect(field.getSchema().parse('Previous title')).toEqual({
      text: 'Previous title',
      headingLevel: 'h1',
    })
    expect(field.getOutputSchema().parse('Previous title')).toEqual({
      text: 'Previous title',
      headingLevel: 'h1',
    })
    expect(field.getInputSchema().safeParse({ text: 'Example', headingLevel: 'h7' }).success).toBe(
      false
    )
    expect(field.getInputSchema().safeParse({ text: ' ', headingLevel: 'h2' }).success).toBe(false)
    expect(f.title().optional().getInputSchema().parse(null)).toBeNull()
    const contentType = new ContentType({
      name: 'TitleRegression',
      fields: { title: field.translatable() },
    })
    expect(encodeContentTypeForManager(contentType).fields.title.config).toMatchObject({
      type: 'Title',
      ui: 'Title',
      defaultLevel: 'h1',
    })
    expect(
      contentType
        .getInputSchema()
        .parse({ _type: contentType.name, title: { _tag: 'Translatable', en: value } }).title
    ).toEqual({ _tag: 'Translatable', en: value })
    expect(
      getListField({ _id: 'id', title: { _tag: 'Translatable', en: value } }, ['title'])
    ).toEqual({ _tag: 'Translatable', en: 'Example' })
  })

  it('enforces title text limits on input, persistence and output, including legacy values', () => {
    const title = f.title('h1').min(3).max(5)
    for (const schema of [title.getInputSchema(), title.getSchema(), title.getOutputSchema()]) {
      for (const text of ['abc', 'abcde']) {
        expect(schema.parse({ text: `  ${text}  `, headingLevel: 'h4' })).toEqual({
          text,
          headingLevel: 'h4',
        })
        expect(schema.parse(text)).toEqual({ text, headingLevel: 'h1' })
      }
      for (const text of ['ab', 'abcdef', '    ']) {
        expect(schema.safeParse({ text, headingLevel: 'h2' }).success).toBe(false)
        expect(schema.safeParse(text).success).toBe(false)
      }
    }
    expect(
      f.title().max(5).getInputSchema().safeParse({ text: 'a', headingLevel: 'h2' }).success
    ).toBe(true)
    expect(
      f.title().min(3).getInputSchema().safeParse({ text: 'a long title', headingLevel: 'h2' })
        .success
    ).toBe(true)
    expect(
      f.title().getInputSchema().safeParse({ text: 'a long title', headingLevel: 'h2' }).success
    ).toBe(true)
    expect(title.getConfig()).toMatchObject({ minLength: 3, maxLength: 5 })
  })

  it('preserves title limits and field modifiers regardless of chaining order', () => {
    const title = f.title('h3').min(3).optional().max(5).translatable().help('titleHelp')
    const Content = new ContentType({ name: 'LimitedTitle', fields: { title } })
    expect(encodeContentTypeForManager(Content).fields.title).toMatchObject({
      config: { defaultLevel: 'h3', minLength: 3, maxLength: 5 },
      isRequired: false,
      isTranslatable: true,
      help: 'titleHelp',
    })
    expect(title.getInputSchema().parse(null)).toBeNull()
    expect(
      title
        .getInputSchema()
        .parse({ _tag: 'Translatable', en: { text: 'Valid', headingLevel: 'h1' } })
    ).toEqual({ _tag: 'Translatable', en: { text: 'Valid', headingLevel: 'h1' } })
    expect(
      title
        .getInputSchema()
        .safeParse({
          _tag: 'Translatable',
          en: { text: 'Valid', headingLevel: 'h1' },
          es: { text: 'Too long', headingLevel: 'h4' },
        }).success
    ).toBe(false)
    expect(f.title().max(10).min(2).max(5).getConfig()).toMatchObject({
      minLength: 2,
      maxLength: 5,
    })
  })

  it('accepts direct URLs and internal route references in link fields', () => {
    const link = Fields.link().required()

    expect(link.getInputSchema().safeParse('https://example.com/docs').success).toBe(false)
    expect(link.getSchema().parse('https://example.com/docs')).toBe('https://example.com/docs')
    expect(
      link.getInputSchema().parse({
        routeId: '64f0c0000000000000000001',
        contentTypeId: '64f0c0000000000000000002',
        title: 'Documentation',
      })
    ).toEqual({
      routeId: '64f0c0000000000000000001',
      contentTypeId: '64f0c0000000000000000002',
      title: 'Documentation',
    })
    expect(
      link.getInputSchema().parse({
        href: 'https://example.com/docs',
        title: 'Documentation',
      })
    ).toEqual({
      href: 'https://example.com/docs',
      title: 'Documentation',
    })
    expect(
      link.getOutputSchema().parse({
        href: '/docs/',
        title: 'Documentation',
      })
    ).toEqual({ href: '/docs/', title: 'Documentation' })
    expect(link.getOutputSchema().parse('/legacy-docs/')).toEqual({
      href: '/legacy-docs/',
      title: '',
    })
    expect(link.getInputSchema().safeParse('').success).toBe(false)
  })

  it('validates recursive menu fields and exposes their manager type', () => {
    const Navigation = new ContentType({
      name: 'Navigation',
      fields: {
        items: Fields.menu(),
      },
    })
    const menu = [
      {
        href: '/products/',
        title: 'Products',
        children: [
          {
            routeId: '64f0c0000000000000000001',
            contentTypeId: '64f0c0000000000000000002',
            title: 'Featured',
            children: [],
          },
        ],
      },
    ]

    expect(
      Navigation.getInputSchema().parse({
        _type: Navigation.name,
        items: menu,
      }).items
    ).toEqual(menu)
    expect(
      Navigation.fields.items
        .getInputSchema()
        .safeParse([{ href: '/missing-children/', title: 'Invalid' }]).success
    ).toBe(false)
    expect(encodeContentTypeForManager(Navigation).fields.items.config).toEqual({
      type: 'Menu',
      ui: 'Menu',
      capabilities: { valueKind: 'array' },
    })
  })

  it('normalizes serialized date inputs and keeps persisted dates strict', () => {
    const serializedDate = '2026-08-06T00:00:00.000Z'
    const serializedDateTime = '2026-08-15T15:58:00.000Z'
    const date = Fields.date().type('Date').required()
    const dateTime = Fields.date().type('DateTime').required()
    const time = Fields.date().type('Time').required()

    expect(date.getInputSchema().parse(serializedDate)).toEqual(new Date(serializedDate))
    expect(dateTime.getInputSchema().parse(serializedDateTime)).toEqual(
      new Date(serializedDateTime)
    )
    expect(time.getInputSchema().parse('17:59:46')).toBe('17:59:46')

    expect(date.getSchema().safeParse(serializedDate).success).toBe(false)
    expect(dateTime.getSchema().safeParse(serializedDateTime).success).toBe(false)
    expect(date.getInputSchema().safeParse('2026-08-06').success).toBe(false)
    expect(time.getInputSchema().safeParse('not-a-time').success).toBe(false)
  })

  it('preserves segmented select presentation, values and modifiers in either chaining order', () => {
    const Segmented = new ContentType({
      name: 'SegmentedSelect',
      fields: {
        tone: f.select(['sage', 'sand']).optional().segmented().translatable(),
        tags: f.select(['one', 'two', 'three']).segmented().multiple().min(1).max(2),
        reverse: f.select(['one', 'two']).multiple().max(1).segmented().optional(),
        dropdown: f.select(['one', 'two']),
      },
    })
    const encoded = encodeContentTypeForManager(Segmented)
    expect(encoded.fields.tone).toMatchObject({
      segmented: true,
      isRequired: false,
      isTranslatable: true,
      config: { ui: 'Select', segmented: true },
    })
    expect(encoded.fields.tags).toMatchObject({
      segmented: true,
      isMultiple: true,
      minItems: 1,
      maxItems: 2,
      config: { ui: 'MultiSelect' },
    })
    expect(encoded.fields.reverse).toMatchObject({
      segmented: true,
      isMultiple: true,
      isRequired: false,
      maxItems: 1,
    })
    expect(encoded.fields.dropdown.config.segmented).toBeUndefined()

    const single: DataInput<typeof Segmented>['tone'] = { _tag: 'Translatable', en: 'sage' }
    const multiple: DataInput<typeof Segmented>['tags'] = ['one', 'two']
    expect(Segmented.fields.tone.getInputSchema().parse(single)).toEqual(single)
    expect(
      Segmented.fields.tone.getInputSchema().safeParse({ _tag: 'Translatable', en: 'other' })
        .success
    ).toBe(false)
    for (const schema of [
      Segmented.fields.tags.getInputSchema(),
      Segmented.fields.tags.getSchema(),
      Segmented.fields.tags.getOutputSchema(),
    ]) {
      expect(schema.parse(multiple)).toEqual(multiple)
      expect(schema.safeParse([]).success).toBe(false)
      expect(schema.safeParse(['one', 'two', 'three']).success).toBe(false)
      expect(schema.safeParse(['other']).success).toBe(false)
    }
  })

  it('limits arrays and multiple fields by item count', () => {
    const LimitedItem = new ContentType({
      name: 'LimitedItem',
      fields: {
        title: Fields.string().required(),
      },
    })
    const LimitedCollections = new ContentType({
      name: 'LimitedCollections',
      fields: {
        tags: Fields.array(Fields.string().required()).min(2).max(3).required(),
        items: Fields.relation(LimitedItem, 'existing').multiple().required().min(1).max(2),
        files: Fields.file().multiple().min(1).max(2),
        choices: Fields.select(['one', 'two', 'three']).multiple().min(1).max(2),
        references: Fields.contentReference(LimitedItem.name).multiple().min(1).max(2),
      },
    })
    const tags = LimitedCollections.fields.tags
    const items = LimitedCollections.fields.items
    const encoded = encodeContentTypeForManager(LimitedCollections)

    expect(tags.getInputSchema().safeParse(['one']).success).toBe(false)
    expect(tags.getInputSchema().safeParse(['one', 'two']).success).toBe(true)
    expect(tags.getSchema().safeParse(['one', 'two', 'three', 'four']).success).toBe(false)
    expect(
      items.getInputSchema().safeParse([
        {
          type: 'existing',
          _id: '64f0c0000000000000000001',
          contentType: LimitedItem.name,
        },
        {
          type: 'existing',
          _id: '64f0c0000000000000000002',
          contentType: LimitedItem.name,
        },
        {
          type: 'existing',
          _id: '64f0c0000000000000000003',
          contentType: LimitedItem.name,
        },
      ]).success
    ).toBe(false)
    expect(encoded.fields.tags.minItems).toBe(2)
    expect(encoded.fields.tags.maxItems).toBe(3)
    expect(encoded.fields.items.minItems).toBe(1)
    expect(encoded.fields.items.maxItems).toBe(2)
    expect(
      LimitedCollections.fields.files.getInputSchema().safeParse([
        {
          type: 'existing',
          _id: '64f0c0000000000000000001',
          contentType: 'Media',
        },
        {
          type: 'existing',
          _id: '64f0c0000000000000000002',
          contentType: 'Media',
        },
        {
          type: 'existing',
          _id: '64f0c0000000000000000003',
          contentType: 'Media',
        },
      ]).success
    ).toBe(false)
    expect(LimitedCollections.fields.choices.getInputSchema().safeParse([]).success).toBe(false)
    expect(
      LimitedCollections.fields.references
        .getInputSchema()
        .safeParse([
          '64f0c0000000000000000001',
          '64f0c0000000000000000002',
          '64f0c0000000000000000003',
        ]).success
    ).toBe(false)
    expect(encoded.fields.files.maxItems).toBe(2)
    expect(encoded.fields.choices.minItems).toBe(1)
    expect(encoded.fields.references.maxItems).toBe(2)
  })

  it('adds iterator fields from content type params', () => {
    const IteratorParamCT = new ContentType({
      name: 'IteratorParam',
      fields: {
        title: Fields.string().required(),
      },
      iterator: [
        {
          contentType: TypeRegressionCT,
          type: 'existing',
        },
      ],
    })

    expect(IteratorParamCT.hasIterator).toBe(true)
    expect(IteratorParamCT.fields[ITERATOR_FIELD_NAME]?.meta.ui).toBe('Iterator')
    expect(IteratorParamCT.fields[ITERATOR_FIELD_NAME]?.getIsRequired()).toBe(false)
    expect(
      IteratorParamCT.validate({
        _type: 'IteratorParam',
        title: 'Page without modules',
      })[ITERATOR_FIELD_NAME]
    ).toBeUndefined()

    expect(
      IteratorParamCT.validate({
        _type: 'IteratorParam',
        title: 'Page',
        [ITERATOR_FIELD_NAME]: [
          {
            name: TypeRegressionCT.name,
            value: {
              type: 'existing',
              _id: '64f0c0000000000000000001',
              contentType: TypeRegressionCT.name,
            },
            visibleWhen: {
              field: 'title',
              operator: 'notEmpty',
            },
          },
        ],
      })[ITERATOR_FIELD_NAME]?.[0]?.visibleWhen
    ).toEqual({
      field: 'title',
      operator: 'notEmpty',
    })

    expect(() =>
      IteratorParamCT.validate({
        _type: 'IteratorParam',
        title: 'Page',
        [ITERATOR_FIELD_NAME]: [
          {
            name: TypeRegressionCT.name,
            value: {
              type: 'existing',
              _id: '64f0c0000000000000000001',
              contentType: TypeRegressionCT.name,
            },
            visibleWhen: {
              field: 'title',
              operator: 'unknown',
            },
          },
        ],
      })
    ).toThrow()
  })

  it('enables templates from an iterator and encodes the same modules', () => {
    const InvalidTemplate = new ContentType({
      name: 'InvalidTemplate',
      fields: {},
    })
    expect(() => InvalidTemplate.enableTemplate()).toThrow('require ContentType.iterator')

    const TemplateCT = new ContentType({
      name: 'TemplateParam',
      fields: {},
      iterator: [
        {
          contentType: TypeRegressionCT,
          type: 'new',
        },
      ],
    }).enableTemplate()

    const encoded = encodeContentTypeForManager(TemplateCT)
    expect(TemplateCT.hasTemplate).toBe(true)
    expect(encoded.hasTemplate).toBe(true)
    expect(encoded.templateField).toBeDefined()
    expect(
      (encoded.templateField as { fields: Array<{ name: string }> }).fields.map(
        (entry) => entry.name
      )
    ).toContain(TypeRegressionCT.name)
    expect(TemplateCT.apiOnly().hasTemplate).toBe(true)
  })

  it('allows new iterator modules to be saved as existing relations', () => {
    const IteratorParamCT = new ContentType({
      name: 'IteratorNewToExisting',
      fields: {
        title: Fields.string().required(),
      },
      iterator: [
        {
          contentType: TypeRegressionCT,
          type: 'new',
        },
      ],
    })

    expect(
      IteratorParamCT.validate({
        _type: 'IteratorNewToExisting',
        title: 'Page',
        [ITERATOR_FIELD_NAME]: [
          {
            name: TypeRegressionCT.name,
            value: {
              type: 'existing',
              _id: '64f0c0000000000000000001',
              contentType: TypeRegressionCT.name,
            },
          },
        ],
      })[ITERATOR_FIELD_NAME]?.[0]?.value.type
    ).toBe('existing')
  })

  it('allows required fields to be supplied by dynamic bindings', () => {
    const DynamicBindingCT = new ContentType({
      name: 'DynamicBindingCT',
      fields: {
        title: Fields.string().required(),
      },
    })

    expect(
      DynamicBindingCT.validate({
        _type: 'DynamicBindingCT',
        _bindings: {
          fields: {
            title: {
              contentType: 'Article',
              id: '64f0c0000000000000000001',
              path: 'title',
            },
          },
        },
      })._bindings?.fields?.title?.path
    ).toBe('title')
  })

  it('accepts direct and item mappings for required structured arrays', () => {
    const DynamicArrayItem = new ContentType({
      name: 'DynamicArrayItem',
      fields: {
        title: Fields.string().required(),
      },
    })
    const DynamicArrays = new ContentType({
      name: 'DynamicArrays',
      fields: {
        links: Fields.array(Fields.link().required()).required(),
        relations: Fields.relation(DynamicArrayItem, 'new').multiple().required(),
      },
    })

    const parsed = DynamicArrays.validate({
      _type: DynamicArrays.name,
      _bindings: {
        fields: {
          links: {
            contentType: 'Navigation',
            path: 'links',
          },
        },
        lists: {
          relations: {
            contentType: 'Article',
            itemName: DynamicArrayItem.name,
            map: {
              title: {
                contentType: 'Article',
                path: 'title',
              },
            },
          },
        },
      },
    })

    expect(parsed._bindings?.fields?.links?.path).toBe('links')
    expect(parsed._bindings?.lists?.relations?.itemName).toBe(DynamicArrayItem.name)
  })

  it('keeps dynamic required fields required without a binding', () => {
    const DynamicRequiredCT = new ContentType({
      name: 'DynamicRequiredCT',
      fields: {
        title: Fields.string().required(),
      },
    })

    expect(() =>
      DynamicRequiredCT.validate({
        _type: 'DynamicRequiredCT',
      })
    ).toThrow('Required field is missing')
  })

  it('strips dynamic bindings when fields opt out', () => {
    const ClosedBindingCT = new ContentType({
      name: 'ClosedBindingCT',
      fields: {
        title: Fields.string().required().noDynamic(),
      },
    })

    const parsed = ClosedBindingCT.validate({
      _type: 'ClosedBindingCT',
      title: 'Manual',
      _bindings: {
        fields: {
          title: {
            contentType: 'Article',
            id: '64f0c0000000000000000001',
            path: 'title',
          },
        },
      },
    })

    expect('_bindings' in parsed).toBe(false)
  })

  it('rejects public fields that use reserved system fields', () => {
    expect(
      () =>
        new ContentType({
          name: 'ReservedIterator',
          fields: {
            [ITERATOR_FIELD_NAME]: Fields.string(),
          },
        })
    ).toThrow('reserved')

    expect(
      () =>
        new ContentType({
          name: 'ReservedTemplate',
          fields: {
            [TEMPLATE_FIELD_NAME]: Fields.boolean(),
          },
        })
    ).toThrow('reserved')

    expect(
      () =>
        new ContentType({
          name: 'ReservedSeo',
          fields: {
            [SEO_FIELD_NAME]: Fields.string(),
          },
        })
    ).toThrow('reserved')

    expect(
      () =>
        new ContentType({
          name: 'DirectIterator',
          fields: {
            modules: Fields.iterator([{ contentType: TypeRegressionCT, type: 'existing' }]),
          },
        })
    ).toThrow('ContentType.iterator')
  })

  it('adds conditions to fields and keeps them through modifiers', () => {
    const condition = { field: 'intent', equals: 'x' } as const
    const fields = [
      Fields.string(),
      Fields.select(['x', 'y'] as const),
      Fields.number(),
      Fields.boolean(),
      Fields.date(),
      Fields.link(),
      Fields.file(),
      Fields.contentReference('Page'),
      Fields.selfRelation(),
      Fields.array(Fields.string()),
      Fields.blocks([{ name: 'block', field: Fields.string() }]),
      Fields.iterator([{ contentType: TypeRegressionCT, type: 'existing' }]),
    ]

    for (const field of fields) {
      expect(
        field.condition(condition).required().translatable().noDynamic().getCondition()
      ).toEqual(condition)
      expect(field.noDynamic().getIsDynamic()).toBe(false)
    }
  })

  it('encodes field conditions for the manager', () => {
    const condition = { field: 'intent', equals: 'x' } as const
    const ConditionEncodedCT = new ContentType({
      name: 'ConditionEncoded',
      fields: {
        intent: Fields.select(['x', 'y'] as const),
        enabled: Fields.boolean().condition(condition),
      },
    })

    registerContentType(ConditionEncodedCT)

    const encoded = getContentTypesForManager().find(
      (contentType) => contentType.name === ConditionEncodedCT.name
    )

    expect(encoded?.fields.enabled.condition).toEqual(condition)
  })

  it('encodes field descriptions for the manager', () => {
    const DescriptionEncodedCT = new ContentType({
      name: 'DescriptionEncoded',
      fields: {
        title: Fields.string().description('Shown below the field label.'),
      },
    })

    registerContentType(DescriptionEncodedCT)

    const encoded = getContentTypesForManager().find(
      (contentType) => contentType.name === DescriptionEncodedCT.name
    )

    expect(encoded?.fields.title.description).toBe('Shown below the field label.')
  })

  it('encodes dynamic opt-out for the manager', () => {
    const DynamicOptOutEncodedCT = new ContentType({
      name: 'DynamicOptOutEncoded',
      fields: {
        title: Fields.string().noDynamic(),
      },
    })

    registerContentType(DynamicOptOutEncodedCT)

    const encoded = getContentTypesForManager().find(
      (contentType) => contentType.name === DynamicOptOutEncodedCT.name
    )

    expect(encoded?.fields.title.isDynamic).toBe(false)
  })

  it('encodes automatic SEO bindings for string fields', () => {
    const SeoBindingEncodedCT = new ContentType({
      name: 'SeoBindingEncoded',
      fields: {
        title: Fields.string().required().seo('title'),
      },
    })

    registerContentType(SeoBindingEncodedCT)

    const encoded = getContentTypesForManager().find(
      (contentType) => contentType.name === SeoBindingEncodedCT.name
    )

    expect(encoded?.fields.title.config.seo).toBe('title')
  })

  it('encodes module picker metadata for the manager', () => {
    const ModulePickerEncodedCT = new ContentType({
      name: 'ModulePickerEncoded',
      modulePicker: {
        title: 'Hero section',
        description: 'Large intro block with heading, copy, and CTA.',
        category: 'Marketing',
        preview: '/images/modules/hero.webp',
        keywords: ['banner', 'cover'],
      },
      fields: {
        title: Fields.string(),
      },
    })

    registerContentType(ModulePickerEncodedCT)

    const encoded = getContentTypesForManager().find(
      (contentType) => contentType.name === ModulePickerEncodedCT.name
    )

    expect(encoded?.modulePicker).toEqual({
      title: 'Hero section',
      description: 'Large intro block with heading, copy, and CTA.',
      category: 'Marketing',
      preview: '/images/modules/hero.webp',
      keywords: ['banner', 'cover'],
    })
  })

  it('encodes field help and preserves it through field modifiers', () => {
    const HelpEncodedCT = new ContentType({
      name: 'HelpEncoded',
      fields: {
        title: Fields.string()
          .help(' field.help ')
          .description('Visible guidance')
          .translatable()
          .optional(),
      },
    })

    const encoded = encodeContentTypeForManager(HelpEncodedCT)

    expect(encoded.fields.title.help).toBe('field.help')
    expect(encoded.fields.title.description).toBe('Visible guidance')
    expect(encoded.fields.title.isTranslatable).toBe(true)
    expect(encoded.fields.title.isRequired).toBe(false)
  })

  it('allows null for required fields when their condition is false', () => {
    const ConditionalRequiredCT = new ContentType({
      name: 'ConditionalRequired',
      fields: {
        intent: Fields.select(['x', 'y'] as const).required(),
        enabled: Fields.boolean().condition({ field: 'intent', equals: 'x' }).required(),
      },
    })

    expect(
      ConditionalRequiredCT.validate({
        _type: 'ConditionalRequired',
        intent: 'y',
        enabled: null,
      }).enabled
    ).toBeNull()
  })

  it('requires conditioned required fields when their condition is true', () => {
    const ConditionalRequiredCT = new ContentType({
      name: 'ConditionalRequiredStrict',
      fields: {
        intent: Fields.select(['x', 'y'] as const).required(),
        enabled: Fields.boolean().condition({ field: 'intent', equals: 'x' }).required(),
      },
    })

    expect(() =>
      ConditionalRequiredCT.validate({
        _type: 'ConditionalRequiredStrict',
        intent: 'x',
        enabled: null,
      })
    ).toThrow()
  })

  it('supports numeric conditional operators', () => {
    const NumericConditionCT = new ContentType({
      name: 'NumericCondition',
      fields: {
        score: Fields.number().required(),
        enabled: Fields.boolean().condition({ field: 'score', gte: 10 }).required(),
      },
    })

    expect(
      NumericConditionCT.validate({
        _type: 'NumericCondition',
        score: 9,
        enabled: null,
      }).enabled
    ).toBeNull()

    expect(() =>
      NumericConditionCT.validate({
        _type: 'NumericCondition',
        score: 10,
        enabled: null,
      })
    ).toThrow()
  })

  it('supports list inclusion and length conditional operators', () => {
    const ListConditionCT = new ContentType({
      name: 'ListCondition',
      fields: {
        tags: Fields.select(['featured', 'draft', 'news'] as const)
          .multiple()
          .required(),
        cta: Fields.string().condition({ field: 'tags', includes: 'featured' }).required(),
        summary: Fields.string()
          .condition({ field: 'tags', length: { gte: 2 } })
          .required(),
      },
    })

    expect(
      ListConditionCT.validate({
        _type: 'ListCondition',
        tags: ['draft'],
        cta: null,
        summary: null,
      }).cta
    ).toBeNull()

    expect(() =>
      ListConditionCT.validate({
        _type: 'ListCondition',
        tags: ['featured'],
        cta: null,
        summary: null,
      })
    ).toThrow()

    expect(() =>
      ListConditionCT.validate({
        _type: 'ListCondition',
        tags: ['draft', 'news'],
        cta: null,
        summary: null,
      })
    ).toThrow()
  })
})
