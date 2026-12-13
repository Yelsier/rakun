import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import * as React from 'react'

import { LoadingSpinner } from '../loading-spinner'

import { cn } from '../../lib/utils'

const buttonVariants = cva(
  "manager-control cursor-pointer inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors duration-[var(--manager-motion-fast)] ease-out disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 shrink-0 [&_svg]:shrink-0 outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive",
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground shadow-xs hover:bg-primary/90',
        destructive:
          'border bg-background text-destructive shadow-xs hover:bg-destructive hover:text-white focus-visible:ring-destructive/20 dark:bg-input/30 dark:border-input dark:hover:bg-destructive dark:focus-visible:ring-destructive/40',
        outline:
          'border bg-background shadow-xs hover:bg-accent hover:text-accent-foreground dark:bg-input/30 dark:border-input dark:hover:bg-input/50',
        secondary: 'bg-secondary text-secondary-foreground shadow-xs hover:bg-secondary/80',
        ghost: 'hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-[var(--manager-control-height)] px-4 py-2 has-[>svg]:px-3',
        sm: 'h-[var(--manager-control-height-compact)] rounded-md gap-1.5 px-3 has-[>svg]:px-2.5',
        lg: 'h-10 rounded-md px-6 has-[>svg]:px-4',
        icon: 'size-[var(--manager-control-height)]',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
)

function Button({
  children,
  className,
  variant,
  size,
  asChild = false,
  loading = false,
  ...props
}: React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
    loading?: boolean
  }) {
  const Comp = asChild ? Slot : 'button'
  const componentProps = asChild ? props : { type: 'button' as const, ...props }
  const loadingClassName = loading && 'relative text-transparent [&>svg]:invisible'
  const renderChildren = (content: React.ReactNode) => (
    <>
      {loading ? (
        <span
          data-slot="button-loading"
          className="absolute inset-0 flex items-center justify-center"
        >
          <LoadingSpinner />
        </span>
      ) : null}
      {content}
    </>
  )

  if (asChild) {
    const slottedChildren =
      loading && React.isValidElement<{ children?: React.ReactNode }>(children) ? (
        React.cloneElement(children, {
          children: renderChildren(children.props.children),
        })
      ) : loading ? (
        <LoadingSpinner />
      ) : (
        children
      )

    return (
      <Comp
        aria-busy={loading || undefined}
        data-slot="button"
        className={cn(buttonVariants({ variant, size, className }), loadingClassName)}
        {...componentProps}
      >
        {slottedChildren}
      </Comp>
    )
  }

  return (
    <Comp
      aria-busy={loading || undefined}
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }), loadingClassName)}
      {...componentProps}
    >
      {renderChildren(children)}
    </Comp>
  )
}

export { Button, buttonVariants }
