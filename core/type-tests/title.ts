import { f } from '../src/lib/fields'
import type { InferInput, InferOutput, TitleValue } from '../src/lib/fields'

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false

type Expect<T extends true> = T

const required = f.title('h1').min(5).max(80)
const optional = f.title().min(5).optional().max(80)
const translated = f.title().translatable().max(80).min(5)

type _Required = Expect<Equal<InferOutput<typeof required>, TitleValue>>
type _Optional = Expect<Equal<InferOutput<typeof optional>, TitleValue | undefined>>

const _Translated: InferInput<typeof translated> = {
  _tag: 'Translatable',
  en: { text: 'Heading', headingLevel: 'h3' },
}
