import { forwardRef } from 'react'
import type { ComponentPropsWithoutRef } from 'react'
import type { TitleValue } from '@rakun-kit/core'

export type TitleProps = TitleValue &
  Omit<ComponentPropsWithoutRef<'h2'>, 'children' | 'dangerouslySetInnerHTML'>

export const Title = forwardRef<HTMLHeadingElement, TitleProps>(function Title(
  { text, headingLevel: Heading, ...props },
  ref
) {
  return (
    <Heading
      ref={ref}
      data-rakun-preview={'data-rakun-field' in props ? 'title' : undefined}
      {...props}
    >
      {text}
    </Heading>
  )
})
