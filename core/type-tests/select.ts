import { f } from '../src/lib/fields'
import type { InferInput, InferOutput } from '../src/lib/fields'

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false

type Expect<T extends true> = T

const single = f.select(['sage', 'sand']).segmented()
const optional = f.select(['sage', 'sand']).optional().segmented()
const multiple = f.select(['sage', 'sand']).segmented().multiple().min(1).max(2)
const reverse = f.select(['sage', 'sand']).multiple().max(1).segmented().optional()
const translated = f.select(['sage', 'sand']).translatable().segmented().optional()
const translatedMultiple = f.select(['sage', 'sand']).translatable().segmented().multiple().max(2)

type _Single = Expect<Equal<InferOutput<typeof single>, 'sage' | 'sand'>>
type _Optional = Expect<Equal<InferOutput<typeof optional>, 'sage' | 'sand' | undefined>>
type _Multiple = Expect<Equal<InferOutput<typeof multiple>, ('sage' | 'sand')[]>>
type _Reverse = Expect<Equal<InferOutput<typeof reverse>, ('sage' | 'sand')[] | undefined>>

const _Translated: InferInput<typeof translated> = { _tag: 'Translatable', en: 'sage' }
const _TranslatedMultiple: InferInput<typeof translatedMultiple> = {
  _tag: 'Translatable',
  en: ['sage'],
}

// @ts-expect-error Segmented presentation preserves the literal option union.
const _Invalid: InferInput<typeof single> = 'other'

// @ts-expect-error Collection limits still require multiple selection.
single.min(1)
