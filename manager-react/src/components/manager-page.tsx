import type { ComponentProps, ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'

import { ManagerLink } from '@/link'
import { cn } from '@/lib/utils'

export function ManagerPage({
  variant = 'list',
  className,
  ...props
}: ComponentProps<'div'> & { variant?: 'list' | 'form' | 'workspace' }) {
  return (
    <div
      data-slot="manager-page-content"
      data-variant={variant}
      className={cn('manager-page', className)}
      {...props}
    />
  )
}

export function PageHeader({
  title,
  description,
  actions,
  className,
  ...props
}: Omit<ComponentProps<'header'>, 'title'> & {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
}) {
  return (
    <header className={cn('manager-page-header', className)} {...props}>
      <div className="min-w-0 flex-1">
        <h1 className="manager-page-title">{title}</h1>
        {description && <div className="mt-2 text-sm text-muted-foreground">{description}</div>}
      </div>
      {actions && <div className="manager-page-actions">{actions}</div>}
    </header>
  )
}

export function FormActions(props: ComponentProps<typeof PageHeader>) {
  return <PageHeader {...props} className={cn('manager-form-actions', props.className)} />
}

export function ListToolbar({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="list-toolbar"
      className={cn('flex min-w-0 flex-wrap items-center gap-4', className)}
      {...props}
    />
  )
}

export function WorkspaceToolbar({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="workspace-toolbar"
      className={cn('flex min-w-0 flex-wrap items-center justify-between gap-3', className)}
      {...props}
    />
  )
}

export function SettingsLink({
  icon,
  children,
  className,
  ...props
}: ComponentProps<typeof ManagerLink> & { icon: ReactNode }) {
  return (
    <ManagerLink {...props} className={cn('manager-settings-link', className)}>
      <span aria-hidden="true" className="shrink-0 [&_svg]:size-5">
        {icon}
      </span>
      <span className="min-w-0 flex-1">{children}</span>
      <ChevronRight aria-hidden="true" className="size-4 shrink-0 rtl:rotate-180" />
    </ManagerLink>
  )
}
