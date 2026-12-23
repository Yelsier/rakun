import z from 'zod'

import {
  createField,
  defaultFieldState,
  sameSchemas,
  withFieldModifiers,
  type DefaultFieldState,
  type EncodedField,
  type FieldCapabilities,
  type FieldLike,
  type FieldState,
  type FieldStateOf,
  type FieldWithModifiers,
  type WithFieldState,
} from './Field'

export const HeadingLevelSchema = z.enum(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'])
export type HeadingLevel = z.infer<typeof HeadingLevelSchema>

export const TitleValueSchema = z.object({
  text: z.string().trim().min(1),
  headingLevel: HeadingLevelSchema,
})
export type TitleValue = z.infer<typeof TitleValueSchema>

export function getTitleText(value: unknown): string | undefined {
  const result = TitleValueSchema.safeParse(value)
  return result.success ? result.data.text : undefined
}

export type TitleMeta = {
  type: 'Title'
  ui: 'Title'
  defaultLevel: HeadingLevel
  minLength?: number
  maxLength?: number
  capabilities: FieldCapabilities
}

export type EncodedTitleField = EncodedField

type TitleOptions = {
  defaultLevel: HeadingLevel
  minLength?: number
  maxLength?: number
}

type TitleFieldCore<State extends FieldState> = TitleFieldBase<State> & {
  min: <TThis extends TitleFieldBase<any>>(
    this: TThis,
    length: number
  ) => TitleField<FieldStateOf<TThis>>
  max: <TThis extends TitleFieldBase<any>>(
    this: TThis,
    length: number
  ) => TitleField<FieldStateOf<TThis>>
}

type TitleFieldBase<State extends FieldState> = FieldLike<
  TitleValue,
  TitleValue,
  TitleValue,
  TitleMeta,
  State
>

export type TitleField<State extends FieldState = DefaultFieldState> = FieldWithModifiers<
  TitleFieldCore<State>
>

export function titleField(defaultLevel: HeadingLevel = 'h2'): TitleField {
  return makeTitleField({ defaultLevel: HeadingLevelSchema.parse(defaultLevel) }, defaultFieldState)
}

function makeTitleField<State extends FieldState>(
  options: TitleOptions,
  state: State
): TitleField<State> {
  const { defaultLevel, minLength, maxLength } = options
  let textSchema = TitleValueSchema.shape.text
  if (minLength !== undefined) textSchema = textSchema.min(minLength)
  if (maxLength !== undefined) textSchema = textSchema.max(maxLength)

  // Existing string fields can be upgraded without losing their stored text.
  const normalize = (value: unknown) =>
    typeof value === 'string' ? { text: value, headingLevel: defaultLevel } : value
  const schema = z.preprocess(normalize, TitleValueSchema.extend({ text: textSchema }))
  const field: TitleFieldCore<State> = {
    ...createField({
      meta: {
        type: 'Title',
        ui: 'Title',
        defaultLevel,
        minLength,
        maxLength,
        capabilities: {
          valueKind: 'object',
          dynamic: {
            properties: { text: 'string', headingLevel: 'string' },
            mapProperties: true,
          },
        },
      },
      state,
      schemas: sameSchemas(() => schema),
      runtime: { populate: normalize },
    }),
    min: function <TThis extends TitleFieldBase<any>>(this: TThis, length: number) {
      return makeTitleField({ ...options, minLength: length }, this.state as FieldStateOf<TThis>)
    },
    max: function <TThis extends TitleFieldBase<any>>(this: TThis, length: number) {
      return makeTitleField({ ...options, maxLength: length }, this.state as FieldStateOf<TThis>)
    },
  }

  return withFieldModifiers({
    field,
    rebuild: <NextState extends FieldState>(nextState: NextState) =>
      makeTitleField(options, nextState) as WithFieldState<TitleFieldCore<State>, NextState>,
  })
}
