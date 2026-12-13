'use client'

import type { ToasterProps } from 'sonner'
import { Toaster as Sonner } from 'sonner'

import { useManagerTheme } from '@/state/theme'

const Toaster = ({ ...props }: ToasterProps) => {
  const { resolvedTheme } = useManagerTheme()

  return (
    <Sonner
      theme={resolvedTheme as ToasterProps['theme']}
      className="toaster group"
      style={
        {
          '--normal-bg': 'var(--popover)',
          '--normal-text': 'var(--popover-foreground)',
          '--normal-border': 'var(--border)',
          '--success-bg': 'var(--status-success-background)',
          '--success-text': 'var(--status-success-foreground)',
          '--success-border': 'var(--status-success-border)',
          '--warning-bg': 'var(--status-warning-background)',
          '--warning-text': 'var(--status-warning-foreground)',
          '--warning-border': 'var(--status-warning-border)',
          '--error-bg': 'var(--status-error-background)',
          '--error-text': 'var(--status-error-foreground)',
          '--error-border': 'var(--status-error-border)',
          '--info-bg': 'var(--status-draft-background)',
          '--info-text': 'var(--status-draft-foreground)',
          '--info-border': 'var(--status-draft-border)',
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
