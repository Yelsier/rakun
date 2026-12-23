'use client'

import type { ManagerOperationOutput } from '@rakun-kit/core/manager'
import { Play, Square, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'

import { useManagerMutation, useManagerQuery } from '@/client/react'
import { confirm } from '@/components/confirm'
import { DetailsButton } from '@/components/details-button'
import Loading from '@/components/loading'
import { ManagerPage, PageHeader } from '@/components/manager-page'
import { PageState } from '@/components/page-state'
import UnauthorizedMessage from '@/components/unauthorized'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { getActionErrorMessage } from '@/helpers/get-action-error-message'
import { useTranslations } from '@/i18n'
import { useSession } from '@/state/session'

type MemoryProfilerSession = ManagerOperationOutput<'manager.memoryProfiler.list'>['items'][number]
type MemoryProfilerDetail = ManagerOperationOutput<'manager.memoryProfiler.get'>
type MemoryProfilerSample = MemoryProfilerDetail['samples'][number]

const readPermission = 'system.memoryProfiler.read'
const managePermission = 'system.memoryProfiler.manage'
const LIVE_SAMPLE_LIMIT = 120
const HISTORY_SAMPLE_LIMIT = 1_000
const LIVE_REFRESH_INTERVAL_MS = 5_000

const formatDateTime = (value: string) =>
  new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' }).format(
    new Date(value)
  )

const formatBytes = (value: number) => `${(value / 1024 / 1024).toFixed(2)} MiB`

const getStatusKey = (status: MemoryProfilerSession['status']) =>
  `memoryProfiler.status.${status}` as const

const Sparkline = ({
  samples,
  labels,
}: {
  samples: MemoryProfilerDetail['samples']
  labels: { rss: string; jsHeap: string; other: string }
}) => {
  const [hoveredIndex, setHoveredIndex] = useState<number>()
  const points = useMemo(() => {
    const values = samples.map((sample) => sample.metrics.rssBytes)
    const min = Math.min(...values)
    const max = Math.max(...values)
    const range = Math.max(1, max - min)
    return samples.map((sample, index) => {
      const value = values[index]
      const x = values.length === 1 ? 0 : (index / (values.length - 1)) * 100
      const y = 100 - ((value - min) / range) * 100
      return { sample, x, y }
    })
  }, [samples])

  if (samples.length === 0) return null
  const hoveredPoint = hoveredIndex === undefined ? undefined : points[hoveredIndex]
  return (
    <div className="relative h-40 w-full" onPointerLeave={() => setHoveredIndex(undefined)}>
      <svg
        aria-label={labels.rss}
        className="h-full w-full overflow-visible"
        preserveAspectRatio="none"
        role="img"
        viewBox="0 0 100 100"
      >
        <polyline
          fill="none"
          points={points.map(({ x, y }) => `${x},${y}`).join(' ')}
          stroke="currentColor"
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
        />
        {hoveredPoint ? (
          <line
            stroke="currentColor"
            strokeDasharray="3 3"
            strokeOpacity="0.4"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
            x1={hoveredPoint.x}
            x2={hoveredPoint.x}
            y1="0"
            y2="100"
          />
        ) : null}
      </svg>
      {points.map(({ sample, x, y }, index) => (
        <div
          key={`${sample.capturedAt}-${index}`}
          aria-label={`${formatDateTime(sample.capturedAt)} · ${labels.rss}: ${formatBytes(sample.metrics.rssBytes)}`}
          className="absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 cursor-crosshair"
          onFocus={() => setHoveredIndex(index)}
          onPointerEnter={() => setHoveredIndex(index)}
          role="img"
          style={{ left: `${x}%`, top: `${y}%` }}
          tabIndex={0}
        >
          <div
            className={`absolute inset-1 rounded-full border border-current bg-background ${
              hoveredIndex === index ? 'scale-125' : ''
            }`}
          />
        </div>
      ))}
      {hoveredPoint ? (
        <div
          className="bg-popover text-popover-foreground pointer-events-none absolute top-2 z-10 min-w-48 rounded-md border p-3 text-xs shadow-md"
          style={{
            left: `${hoveredPoint.x}%`,
            transform: `translateX(${hoveredPoint.x > 70 ? '-100%' : '-50%'})`,
          }}
        >
          <p className="mb-2 font-medium">{formatDateTime(hoveredPoint.sample.capturedAt)}</p>
          <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
            <dt className="text-muted-foreground">{labels.rss}</dt>
            <dd className="font-mono">{formatBytes(hoveredPoint.sample.metrics.rssBytes)}</dd>
            <dt className="text-muted-foreground">{labels.jsHeap}</dt>
            <dd className="font-mono">{formatBytes(hoveredPoint.sample.metrics.jsHeapBytes)}</dd>
            <dt className="text-muted-foreground">{labels.other}</dt>
            <dd className="font-mono">
              {formatBytes(hoveredPoint.sample.metrics.rssMinusJsHeapBytes)}
            </dd>
          </dl>
        </div>
      ) : null}
    </div>
  )
}

const Metric = ({ label, value }: { label: string; value: string }) => (
  <div className="rounded-md border p-3">
    <div className="text-muted-foreground text-xs">{label}</div>
    <div className="mt-1 font-mono text-sm font-medium">{value}</div>
  </div>
)

export const ManagerMemoryProfilerScreen = () => {
  const t = useTranslations()
  const { hasPermissions } = useSession()
  const canRead = hasPermissions([readPermission])
  const canManage = hasPermissions([managePermission])
  const [selectedId, setSelectedId] = useState<string>()
  const [liveSamples, setLiveSamples] = useState<MemoryProfilerSample[]>([])
  const statusQuery = useManagerQuery({
    name: 'manager.memoryProfiler.status',
    input: undefined,
    enabled: canRead,
    refetchInterval: LIVE_REFRESH_INTERVAL_MS,
  })
  const sessionsQuery = useManagerQuery({
    name: 'manager.memoryProfiler.list',
    input: undefined,
    enabled: canRead,
  })
  const detailQuery = useManagerQuery({
    name: 'manager.memoryProfiler.get',
    input: {
      id: selectedId ?? '',
      sampleLimit:
        statusQuery.data?.activeSession?.id === selectedId
          ? LIVE_SAMPLE_LIMIT
          : HISTORY_SAMPLE_LIMIT,
    },
    enabled: canRead && Boolean(selectedId),
  })
  const start = useManagerMutation('manager.memoryProfiler.start')
  const stop = useManagerMutation('manager.memoryProfiler.stop')
  const remove = useManagerMutation('manager.memoryProfiler.delete')

  useEffect(() => {
    const activeId = statusQuery.data?.activeSession?.id
    if (activeId) setSelectedId((current) => current ?? activeId)
  }, [statusQuery.data?.activeSession?.id])

  useEffect(() => {
    if (!selectedId && sessionsQuery.data?.items[0]) setSelectedId(sessionsQuery.data.items[0].id)
  }, [selectedId, sessionsQuery.data?.items])

  useEffect(() => {
    const detail = detailQuery.data
    if (!detail || detail.id !== selectedId) return
    setLiveSamples(detail.samples.slice(-LIVE_SAMPLE_LIMIT))
  }, [detailQuery.data, selectedId])

  useEffect(() => {
    const activeSession = statusQuery.data?.activeSession
    const latestSample = activeSession?.latestSample
    if (!latestSample || activeSession.id !== selectedId) return
    setLiveSamples((samples) => {
      if (samples[samples.length - 1]?.capturedAt === latestSample.capturedAt) return samples
      return [...samples, latestSample].slice(-LIVE_SAMPLE_LIMIT)
    })
  }, [selectedId, statusQuery.data?.activeSession])

  if (!canRead) return <UnauthorizedMessage neededPermission={[readPermission]} />
  if (statusQuery.isLoading || sessionsQuery.isLoading) {
    return (
      <ManagerPage>
        <PageHeader
          title={t('memoryProfiler.title')}
          description={t('memoryProfiler.description')}
        />
        <PageState variant="loading">{t('common.loading')}</PageState>
      </ManagerPage>
    )
  }
  if (statusQuery.isError || sessionsQuery.isError) {
    return (
      <ManagerPage>
        <PageHeader
          title={t('memoryProfiler.title')}
          description={t('memoryProfiler.description')}
        />
        <PageState variant="error">{t('memoryProfiler.loadError')}</PageState>
      </ManagerPage>
    )
  }
  if (!statusQuery.data?.available) {
    return (
      <ManagerPage>
        <PageHeader
          title={t('memoryProfiler.title')}
          description={t('memoryProfiler.description')}
        />
        <PageState variant="empty">{t('memoryProfiler.unavailable')}</PageState>
      </ManagerPage>
    )
  }

  const activeSession = statusQuery.data.activeSession
  const detail = detailQuery.data
  const samples = activeSession?.id === selectedId ? liveSamples : detail?.samples
  const latest = detail?.latestSample ?? activeSession?.latestSample

  const refresh = async () => {
    await Promise.all([statusQuery.refetch(), sessionsQuery.refetch(), detailQuery.refetch()])
  }

  const startProfiling = async () => {
    try {
      const session = await start.mutateAsync(undefined)
      setSelectedId(session.id)
      await refresh()
      toast.success(t('memoryProfiler.started'))
    } catch (error) {
      toast.error(getActionErrorMessage(error, t('memoryProfiler.startError')))
    }
  }

  const stopProfiling = async () => {
    if (!activeSession) return
    try {
      await stop.mutateAsync({ id: activeSession.id })
      await refresh()
      toast.success(t('memoryProfiler.stopped'))
    } catch (error) {
      toast.error(getActionErrorMessage(error, t('memoryProfiler.stopError')))
    }
  }

  const deleteSession = async (session: MemoryProfilerSession) => {
    await confirm({
      title: t('memoryProfiler.deleteConfirmTitle'),
      description: t('memoryProfiler.deleteConfirmDescription'),
      confirmLabel: t('common.delete'),
      variant: 'destructive',
      onConfirm: async () => {
        try {
          await remove.mutateAsync({ id: session.id })
          setSelectedId((current) => (current === session.id ? undefined : current))
          await refresh()
          toast.success(t('memoryProfiler.deleted'))
        } catch (error) {
          toast.error(getActionErrorMessage(error, t('memoryProfiler.deleteError')))
          throw error
        }
      },
    })
  }

  return (
    <ManagerPage>
      <PageHeader
        title={t('memoryProfiler.title')}
        description={t('memoryProfiler.description')}
        actions={
          canManage ? (
            activeSession ? (
              <Button
                loading={stop.isPending}
                onClick={() => void stopProfiling()}
                variant="destructive"
              >
                <Square />
                {t('memoryProfiler.stop')}
              </Button>
            ) : (
              <Button loading={start.isPending} onClick={() => void startProfiling()}>
                <Play />
                {t('memoryProfiler.start')}
              </Button>
            )
          ) : null
        }
      />

      {activeSession ? (
        <Badge className="w-fit" variant="secondary">
          {t('memoryProfiler.active', { seconds: activeSession.sampleIntervalMs / 1_000 })}
        </Badge>
      ) : null}

      {latest ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
          <Metric label={t('memoryProfiler.rss')} value={formatBytes(latest.metrics.rssBytes)} />
          <Metric
            label={t('memoryProfiler.jsHeap')}
            value={formatBytes(latest.metrics.jsHeapBytes)}
          />
          <Metric
            label={t('memoryProfiler.other')}
            value={formatBytes(latest.metrics.rssMinusJsHeapBytes)}
          />
          <Metric
            label={t('memoryProfiler.collaboration')}
            value={`${latest.metrics.collaborationPersistedRooms} / ${formatBytes(latest.metrics.collaborationAdapterBytes)}`}
          />
          <Metric
            label={t('memoryProfiler.cache')}
            value={formatBytes(
              latest.metrics.routeCacheBytes + latest.metrics.compressedAssetCacheBytes
            )}
          />
          <Metric
            label={t('memoryProfiler.live')}
            value={`${latest.metrics.realtimeSubscribers} realtime · ${latest.metrics.pendingRequests} req`}
          />
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t('memoryProfiler.chart')}</CardTitle>
          <CardDescription>{t('memoryProfiler.chartDescription')}</CardDescription>
        </CardHeader>
        <CardContent className="text-primary">
          {detailQuery.isLoading ? (
            <Loading />
          ) : samples?.length ? (
            <Sparkline
              labels={{
                rss: t('memoryProfiler.rss'),
                jsHeap: t('memoryProfiler.jsHeap'),
                other: t('memoryProfiler.other'),
              }}
              samples={samples}
            />
          ) : (
            <PageState variant="empty">{t('memoryProfiler.noSamples')}</PageState>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('memoryProfiler.history')}</CardTitle>
          <CardDescription>{t('memoryProfiler.historyDescription')}</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {sessionsQuery.data?.items.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('memoryProfiler.title')}</TableHead>
                  <TableHead>{t('settings.logs.outcome')}</TableHead>
                  <TableHead>{t('memoryProfiler.sampleCount')}</TableHead>
                  <TableHead className="w-24">
                    <span className="sr-only">{t('settings.security.actions')}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sessionsQuery.data.items.map((session) => (
                  <TableRow
                    key={session.id}
                    data-state={session.id === selectedId ? 'selected' : undefined}
                  >
                    <TableCell>
                      {t('memoryProfiler.sessionTitle', {
                        date: formatDateTime(session.startedAt),
                      })}
                    </TableCell>
                    <TableCell>
                      <Badge variant={session.status === 'running' ? 'secondary' : 'outline'}>
                        {t(getStatusKey(session.status))}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {t('memoryProfiler.samples', { count: session.sampleCount })}
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-2">
                        <DetailsButton
                          label={t('settings.logs.details')}
                          onClick={() => setSelectedId(session.id)}
                        />
                        {canManage ? (
                          <Button
                            loading={remove.isPending && remove.variables?.id === session.id}
                            onClick={() => void deleteSession(session)}
                            size="icon"
                            type="button"
                            variant="ghost"
                          >
                            <Trash2 aria-hidden="true" />
                            <span className="sr-only">{t('memoryProfiler.delete')}</span>
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <PageState variant="empty">{t('memoryProfiler.empty')}</PageState>
          )}
        </CardContent>
      </Card>
    </ManagerPage>
  )
}
