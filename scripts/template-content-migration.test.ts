import { describe, expect, it } from 'bun:test'

import { composeTemplateModules } from '../core/src/lib/templateComposition'
import { planTemplateContentMigration } from './template-content-migration'

const slot = { name: 'TemplateContent', value: { type: 'new', data: { _type: 'TemplateContent' } } }
const hero = { name: 'Hero', value: { type: 'new', data: { _type: 'Hero', title: 'Shared' } } }
const body = { name: 'Body', value: { type: 'new', data: { _type: 'Body', text: 'Page' } } }
const footer = { ...hero, uid: 'footer' }

describe('legacy template migration', () => {
  it('preserves the position and order of existing page content', () => {
    const plan = planTemplateContentMigration([hero, slot, footer])!
    const content = plan.migrateContent([body, body])
    expect(composeTemplateModules(plan.template, content).map(({ module }) => module.name)).toEqual(
      ['Hero', 'Body', 'Body', 'Hero']
    )
    expect(content.every((module) => module.templateBefore === 'footer')).toBe(true)
    expect(planTemplateContentMigration(plan.template)).toBeUndefined()
  })

  it('preserves nested layouts by making the container page-owned', () => {
    const container = {
      name: 'Layout',
      value: { type: 'new', data: { _type: 'Layout', blocks: [slot], aside: 'Shared aside' } },
    }
    const plan = planTemplateContentMigration([hero, container, footer])!
    expect(plan.nested).toBe(true)
    expect(plan.template.map((module) => module.name)).toEqual(['Hero', 'Hero'])
    expect(plan.migrateContent([body])).toEqual([
      {
        ...container,
        value: { type: 'new', data: { _type: 'Layout', blocks: [body], aside: 'Shared aside' } },
        templateBefore: 'footer',
      },
    ])
    expect(plan.migrateContent([])).toHaveLength(1)
  })

  it('handles a slot at either edge and pages with no modules', () => {
    const first = planTemplateContentMigration([slot, hero])!
    expect(first.migrateContent([body])[0]?.templateBefore).toBe('template-1')
    const last = planTemplateContentMigration([hero, slot])!
    expect(last.migrateContent([body])[0]?.templateBefore).toBeUndefined()
    expect(last.migrateContent(undefined)).toEqual([])
  })

  it('rejects ambiguous legacy data before migrating it', () => {
    expect(() => planTemplateContentMigration([slot, slot])).toThrow('exactly one')
    expect(() => planTemplateContentMigration([slot])!.migrateContent('invalid')).toThrow(
      'iterator'
    )
  })
})
