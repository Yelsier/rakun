import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

export function PageState({
  variant,
  title,
  children,
  actions,
  className,
}: {
  variant: 'loading' | 'empty' | 'error' | 'permission'
  title?: ReactNode
  children?: ReactNode
  actions?: ReactNode
  className?: string
}) {
  const isError = variant === 'error' || variant === 'permission'
  return (
    <div
      data-slot="page-state"
      data-variant={variant}
      role={isError ? 'alert' : variant === 'loading' ? 'status' : undefined}
      aria-busy={variant === 'loading' || undefined}
      className={cn(
        'min-w-0 rounded-lg border p-4 text-sm [&_pre]:overflow-auto [&_pre]:whitespace-pre-wrap [&_pre]:break-words',
        isError ? 'manager-status manager-status-error' : 'text-muted-foreground',
        className
      )}
    >
      {title && <h2 className="manager-section-title mb-2">{title}</h2>}
      {children}
      {actions && <div className="mt-4 flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}
