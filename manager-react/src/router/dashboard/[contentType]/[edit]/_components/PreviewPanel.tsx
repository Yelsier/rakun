'use client'

import { useEffect, useRef, useState } from 'react'
import {
  Maximize2,
  Minimize2,
  Monitor,
  RefreshCw,
  Smartphone,
  SquareDashedMousePointer,
} from 'lucide-react'
import { useEditPageContext } from '../_context/EditPageContext'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslations } from '@/i18n'
import { cn } from '@/lib/utils'

export const PreviewPanel = ({ className }: { className?: string }) => {
  const t = useTranslations()
  const { previewState } = useEditPageContext()
  const [width, setWidth] = useState<1440 | 390>(1440)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [fullscreen, setFullscreen] = useState(false)
  const panel = useRef<HTMLElement>(null)
  const canvas = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = canvas.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setSize((current) =>
        current.width === width && current.height === height ? current : { width, height }
      )
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const update = () => setFullscreen(document.fullscreenElement === panel.current)
    document.addEventListener('fullscreenchange', update)
    return () => document.removeEventListener('fullscreenchange', update)
  }, [])
  const scale = Math.min(1, Math.max(1, size.width - 32) / width)
  const height = Math.max(1, size.height - 32)
  const action = (
    label: string,
    icon: React.ReactNode,
    onClick: () => void,
    disabled = false,
    pressed?: boolean
  ) => (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant={pressed ? 'secondary' : 'ghost'}
          size="icon"
          disabled={disabled}
          onClick={onClick}
          aria-label={label}
          aria-pressed={pressed}
        >
          {icon}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
  return (
    <section
      ref={panel}
      className={cn('flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-muted/40', className)}
      aria-label={t('common.preview')}
    >
      <div className="flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-1 border-b bg-background px-2 py-1">
        <div className="flex min-w-0 items-center gap-1">
          {action(
            t('contentEdit.desktopPreview'),
            <Monitor />,
            () => setWidth(1440),
            false,
            width === 1440
          )}
          {action(
            t('contentEdit.mobilePreview'),
            <Smartphone />,
            () => setWidth(390),
            false,
            width === 390
          )}
          <span className="whitespace-nowrap px-1 text-xs tabular-nums">
            {t('contentEdit.previewWidth', { width })}
          </span>
          <span
            className="whitespace-nowrap border-l pl-2 text-xs text-muted-foreground"
            aria-live="polite"
          >
            {t('contentEdit.previewFit', { percent: Math.round(scale * 100) })}
          </span>
        </div>
        <div className="flex items-center">
          {action(
            previewState.previewInspectorEnabled
              ? t('contentEdit.stopSelectingModules')
              : t('contentEdit.selectModule'),
            <SquareDashedMousePointer />,
            () => previewState.setPreviewInspectorEnabled((enabled) => !enabled),
            !previewState.previewUrl,
            previewState.previewInspectorEnabled
          )}
          {action(
            t('contentEdit.updatePreview'),
            <RefreshCw className={previewState.isPreviewPending ? 'animate-spin' : undefined} />,
            () => void previewState.handlePreview(),
            previewState.isPreviewPending || previewState.isSeoAnalysisPending
          )}
          {action(
            fullscreen ? t('contentEdit.closeLargePreview') : t('contentEdit.openLargePreview'),
            fullscreen ? <Minimize2 /> : <Maximize2 />,
            () => {
              if (fullscreen) void document.exitFullscreen()
              else void panel.current?.requestFullscreen().catch(() => {})
            },
            !previewState.previewUrl ||
              (typeof document !== 'undefined' && !document.fullscreenEnabled)
          )}
        </div>
      </div>
      {previewState.previewError ? (
        <p role="alert" className="border-b bg-background px-3 py-2 text-sm text-destructive">
          {previewState.previewError}
        </p>
      ) : null}
      <div
        ref={canvas}
        className="relative min-h-0 flex-1 overflow-hidden"
        aria-busy={previewState.isPreviewPending}
      >
        {previewState.isPreviewPending ||
        (previewState.previewWaitingForFields && previewState.previewUrl) ? (
          <span
            role="status"
            className="absolute right-4 top-1 z-10 max-w-[calc(100%_-_2rem)] rounded bg-background px-2 text-xs text-muted-foreground"
          >
            {t(
              previewState.isPreviewPending
                ? 'contentEdit.updating'
                : 'contentEdit.previewWaitingForFields'
            )}
          </span>
        ) : null}
        {previewState.previewUrl ? (
          <div
            className="absolute left-1/2 top-4 overflow-hidden rounded border bg-background shadow-sm"
            style={{ width: width * scale, height, transform: 'translateX(-50%)' }}
          >
            <iframe
              ref={previewState.previewFrameRef}
              allow="fullscreen"
              className="block border-0"
              src={previewState.previewUrl}
              style={{
                width,
                height: height / scale,
                transform: `scale(${scale})`,
                transformOrigin: 'top left',
              }}
              title={t('common.preview')}
            />
          </div>
        ) : (
          <div
            role="status"
            className="flex h-full items-center justify-center p-4 text-sm text-muted-foreground"
          >
            {t(
              previewState.previewWaitingForFields
                ? 'contentEdit.previewWaitingForFields'
                : 'contentEdit.loadingPreview'
            )}
          </div>
        )}
      </div>
    </section>
  )
}
