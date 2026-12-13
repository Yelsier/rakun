'use client'

import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslations } from '@/i18n'

const IDColumn: React.FC<{ _id: string }> = ({ _id }) => {
  const t = useTranslations()
  const [copiedID, setCopiedID] = useState(false)
  const [open, setOpen] = useState(false)

  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger asChild>
        <Button
          onClick={() => {
            navigator.clipboard.writeText(_id)
            setCopiedID(true)
          }}
          className="cursor-pointer justify-start font-mono text-xs text-muted-foreground"
          variant="ghost"
          size="sm"
          aria-label={t('idColumn.copyToClipboard', { id: _id })}
          onMouseOver={() => setOpen(true)}
          onMouseOut={() => {
            setOpen(false)
            setTimeout(() => setCopiedID(false), 500)
          }}
        >
          {t('idColumn.truncated', { id: _id.slice(0, 6) })}
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        <p>{copiedID ? t('idColumn.copied') : t('idColumn.copyToClipboard', { id: _id })}</p>
      </TooltipContent>
    </Tooltip>
  )
}
export default IDColumn
