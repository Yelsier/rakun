'use client'

import { Box, ChevronRight } from 'lucide-react'

import { useVisualSurface } from '../_context/VisualEditorContext'
import type { VisualModuleItem } from '../_context/visual-editor-store'

/** A nested item's fields stay mounted in its own inspector portal. */
export const VisualModuleLink = ({ item }: { item: VisualModuleItem }) => {
  const surface = useVisualSurface()
  return (
    <button
      type="button"
      onClick={() => surface?.select(item.id)}
      className="flex w-full min-w-0 items-center gap-3 rounded-md border bg-card p-3 text-left text-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Box className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{item.title}</span>
        {item.typeTitle && item.typeTitle !== item.title ? (
          <span className="mt-0.5 block truncate text-xs text-muted-foreground">
            {item.typeTitle}
          </span>
        ) : null}
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
    </button>
  )
}
