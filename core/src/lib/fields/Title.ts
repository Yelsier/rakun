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
  capabilities: FieldCapabilities
}

export type EncodedTitleField = EncodedField

type TitleFieldCore<State extends FieldState> = FieldLike<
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
  return makeTitleField(HeadingLevelSchema.parse(defaultLevel), defaultFieldState)
}

function makeTitleField<State extends FieldState>(
  defaultLevel: HeadingLevel,
  state: State
): TitleField<State> {
  // Existing string fields can be upgraded without losing their stored text.
  const normalize = (value: unknown) =>
    typeof value === 'string' ? { text: value, headingLevel: defaultLevel } : value
  const schema = z.preprocess(normalize, TitleValueSchema)
  const field: TitleFieldCore<State> = createField({
    meta: {
      type: 'Title',
      ui: 'Title',
      defaultLevel,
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
  })

  return withFieldModifiers({
    field,
    rebuild: <NextState extends FieldState>(nextState: NextState) =>
      makeTitleField(defaultLevel, nextState) as WithFieldState<TitleFieldCore<State>, NextState>,
  })
}
