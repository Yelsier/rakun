import { f } from '../src/lib/fields'
import type { InferInput } from '../src/lib/fields'

const thumbnail = f.file().type('Image').optional().thumbnail().translatable()
const _value: InferInput<typeof thumbnail> = {
  _tag: 'Translatable',
  en: { type: 'existing', contentType: 'Media', _id: '507f1f77bcf86cd799439011' },
}

// @ts-expect-error Only image fields can represent a record.
f.file().thumbnail()
// @ts-expect-error Videos cannot represent a record.
f.file().type('Video').thumbnail()
// @ts-expect-error A thumbnail is a single image.
f.file().type('Image').multiple().thumbnail()
