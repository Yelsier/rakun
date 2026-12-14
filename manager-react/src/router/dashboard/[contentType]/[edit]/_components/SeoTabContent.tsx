'use client'

import type { Permission } from '@rakun-kit/core/client'
import {
  Braces,
  CheckCircle2,
  CircleX,
  History,
  RotateCcw,
  Search,
  Share2,
  Tags,
  TriangleAlert,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'

import ContentTypeEdit from '../ContentTypeEdit'
import { useEditPageContext } from '../_context/EditPageContext'
import { buildSeoChecks, getSeoScore, type SeoCheck } from './seo-analysis'
import type { SeoAnalysisReport } from '../_hooks/useContentPreview'

import { useManagerQuery } from '@/client/react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { useTranslations } from '@/i18n'
import { formatDate } from '@/helpers/formatDate'
import { getActionErrorMessage } from '@/helpers/get-action-error-message'
import { useSession } from '@/state/session'

const statusStyles = {
  good: 'manager-status manager-status-success',
  warning: 'manager-status manager-status-warning',
  error: 'border-destructive/30 bg-destructive/5 text-destructive',
} as const

const statusTextStyles = {
  good: 'text-[var(--status-success-foreground)]',
  warning: 'text-[var(--status-warning-foreground)]',
  error: 'text-destructive',
} as const

const StatusIcon = ({ status }: { status: SeoCheck['status'] }) => {
  if (status === 'good') return <CheckCircle2 className="size-4" />
  if (status === 'warning') return <TriangleAlert className="size-4" />

  return <CircleX className="size-4" />
}

const getDisplayUrl = (value: string) => {
  try {
    const url = new URL(value)
    return `${url.host}${url.pathname}`
  } catch {
    return value
  }
}

const formatJsonLd = (value: string) => {
  try {
    return JSON.stringify(JSON.parse(value), null, 2)
  } catch {
    return value
  }
}

type PageSeoAuditRecord = {
  _id: string
  score: number
  goodCount: number
  warningCount: number
  errorCount: number
  payload: string
  createdAt?: Date | string
}

type PageSeoAuditSnapshot = {
  report: SeoAnalysisReport | null
  checks: SeoCheck[]
}

const readSavedReport = (value: unknown): SeoAnalysisReport | null => {
  if (!value || typeof value !== 'object') return null

  const report = value as SeoAnalysisReport

  if (
    typeof report.url !== 'string' ||
    typeof report.title !== 'string' ||
    typeof report.description !== 'string' ||
    typeof report.canonical !== 'string' ||
    typeof report.siteUrl !== 'string' ||
    typeof report.robots !== 'string' ||
    typeof report.language !== 'string' ||
    !Array.isArray(report.headings) ||
    !report.images ||
    !Array.isArray(report.structuredData) ||
    !report.openGraph ||
    !report.twitter
  ) {
    return null
  }

  return report
}

const readSavedChecks = (value: unknown): SeoCheck[] => {
  if (!Array.isArray(value)) return []

  return value.flatMap((item) => {
    if (!item || typeof item !== 'object') return []

    const check = item as SeoCheck
    if (
      typeof check.id !== 'string' ||
      !['good', 'warning', 'error'].includes(check.status) ||
      typeof check.value !== 'number'
    ) {
      return []
    }

    return [check]
  })
}

const readPageSeoAuditSnapshot = (payload: string): PageSeoAuditSnapshot => {
  try {
    const value = JSON.parse(payload) as { report?: unknown; checks?: unknown }
    return {
      report: readSavedReport(value.report),
      checks: readSavedChecks(value.checks),
    }
  } catch {
    return { report: null, checks: [] }
  }
}

export const SeoTabContent = () => {
  const t = useTranslations()
  const [view, setView] = useState<'metadata' | 'analysis'>('metadata')
  const [selectedAuditId, setSelectedAuditId] = useState<string | null>(null)
  const {
    canPreview,
    contentType,
    contentTypeId,
    contentTypeName,
    form,
    languageCode,
    localeVariantRoute,
    previewState,
    sections,
  } = useEditPageContext()
  const { hasAnyPermission } = useSession()
  const canReadHistory = hasAnyPermission([
    'content.SeoSettings.own' as Permission,
    'content.SeoSettings.readAny' as Permission,
  ])
  const historyQuery = useManagerQuery({
    name: 'manager.list',
    input: {
      contentType: 'SeoAudit',
      query: {
        filter: {
          kind: 'page',
          contentType: contentTypeName,
          documentId: contentTypeId ?? '',
          languageCode,
          ...(localeVariantRoute ? { routeKey: localeVariantRoute.key } : {}),
        },
        options: { limit: 20, sort: { createdAt: 'desc' } },
      },
    },
    enabled: Boolean(canReadHistory && contentTypeId),
  })
  const history = (historyQuery.data?.items ?? []) as PageSeoAuditRecord[]
  const selectedAudit = history.find((audit) => audit._id === selectedAuditId)
  const selectedSnapshot = useMemo(
    () => (selectedAudit ? readPageSeoAuditSnapshot(selectedAudit.payload) : null),
    [selectedAudit]
  )
  const liveReport = previewState.seoAnalysis
  const report = selectedAudit ? (selectedSnapshot?.report ?? null) : liveReport
  const checks = selectedAudit
    ? (selectedSnapshot?.checks ?? [])
    : report
      ? buildSeoChecks(report)
      : []
  const score = selectedAudit?.score ?? getSeoScore(checks)

  useEffect(() => {
    setSelectedAuditId(null)
  }, [liveReport])

  useEffect(() => {
    setSelectedAuditId(null)
  }, [contentTypeId, languageCode, localeVariantRoute?.key])

  useEffect(() => {
    if (previewState.seoAnalysisHistoryRevision === 0) return
    void historyQuery.refetch()
  }, [historyQuery.refetch, previewState.seoAnalysisHistoryRevision])
  const missingSocialFields = [
    [report?.openGraph.title, t('contentEdit.seoSocialFieldTitle')],
    [report?.openGraph.description, t('contentEdit.seoSocialFieldDescription')],
    [report?.openGraph.image, t('contentEdit.seoSocialFieldImage')],
  ]
    .filter(([value]) => !value)
    .map(([, label]) => label)

  const getCheckCopy = (check: SeoCheck) => {
    switch (check.id) {
      case 'title':
        return {
          title: t('contentEdit.seoCheckTitle'),
          description:
            check.status === 'error'
              ? t('contentEdit.seoTitleMissing')
              : check.status === 'good'
                ? t('contentEdit.seoTitleGood', { count: check.value })
                : t('contentEdit.seoTitleImprove', { count: check.value }),
        }
      case 'description':
        return {
          title: t('contentEdit.seoCheckDescription'),
          description:
            check.status === 'error'
              ? t('contentEdit.seoDescriptionMissing')
              : check.status === 'good'
                ? t('contentEdit.seoDescriptionGood', { count: check.value })
                : t('contentEdit.seoDescriptionImprove', { count: check.value }),
        }
      case 'h1':
        return {
          title: t('contentEdit.seoCheckH1'),
          description:
            check.value === 1
              ? t('contentEdit.seoH1Good')
              : check.value === 0
                ? t('contentEdit.seoH1Missing')
                : t('contentEdit.seoH1Multiple', { count: check.value }),
        }
      case 'headings':
        return {
          title: t('contentEdit.seoCheckHeadings'),
          description: !report?.headings.length
            ? t('contentEdit.seoHeadingsMissing')
            : check.value === 0
              ? t('contentEdit.seoHeadingsGood')
              : t('contentEdit.seoHeadingsSkipped', { count: check.value }),
        }
      case 'images':
        return {
          title: t('contentEdit.seoCheckImages'),
          description:
            check.value === 0
              ? t('contentEdit.seoImagesGood', { count: report?.images.total ?? 0 })
              : t('contentEdit.seoImagesMissingAlt', { count: check.value }),
        }
      case 'canonical':
        return {
          title: t('contentEdit.seoCheckCanonical'),
          description: report?.canonical
            ? t('contentEdit.seoCanonicalGood')
            : report?.siteUrl
              ? t('contentEdit.seoCanonicalMissing')
              : t('contentEdit.seoCanonicalSiteUrlMissing'),
        }
      case 'language':
        return {
          title: t('contentEdit.seoCheckLanguage'),
          description: report?.language
            ? t('contentEdit.seoLanguageGood', { language: report.language })
            : t('contentEdit.seoLanguageMissing'),
        }
      case 'indexing':
        return {
          title: t('contentEdit.seoCheckIndexing'),
          description:
            check.status === 'good'
              ? t('contentEdit.seoIndexingGood')
              : t('contentEdit.seoIndexingBlocked'),
        }
      case 'social':
        return {
          title: t('contentEdit.seoCheckSocial'),
          description:
            check.value === 0
              ? t('contentEdit.seoSocialGood')
              : t('contentEdit.seoSocialMissing', {
                  fields: missingSocialFields.join(', '),
                }),
        }
      case 'structuredData':
        return {
          title: t('contentEdit.seoCheckStructuredData'),
          description:
            report?.structuredData.length === 0
              ? t('contentEdit.seoStructuredDataNone')
              : check.status === 'good'
                ? t('contentEdit.seoStructuredDataGood', {
                    count: report?.structuredData.length ?? 0,
                  })
                : t('contentEdit.seoStructuredDataInvalid', { count: check.value }),
        }
    }
  }

  const socialTitle = report?.openGraph.title || report?.twitter.title || report?.title || ''
  const socialDescription =
    report?.openGraph.description || report?.twitter.description || report?.description || ''
  const socialImage = report?.openGraph.image || report?.twitter.image || ''
  const resultUrl = report?.canonical || report?.url || ''

  return (
    <Tabs
      value={view}
      onValueChange={(value) => {
        form.saveState()
        setView(value as 'metadata' | 'analysis')
      }}
      className="@container/seo h-full min-h-0 gap-0 overflow-hidden"
    >
      <TabsList
        variant="line"
        className="flex h-11! w-full flex-row! items-center justify-start gap-4 border-b px-3 py-1"
      >
        <TabsTrigger
          value="metadata"
          className="-mb-px h-8 w-auto! flex-none justify-center! rounded-none border-x-0 border-t-0 border-b-2 border-b-transparent px-0 py-0 after:hidden data-[state=active]:border-b-primary! dark:data-[state=active]:border-b-primary!"
        >
          <Tags />
          {t('contentEdit.seoMetadataView')}
        </TabsTrigger>
        <TabsTrigger
          value="analysis"
          className="-mb-px h-8 w-auto! flex-none justify-center! rounded-none border-x-0 border-t-0 border-b-2 border-b-transparent px-0 py-0 after:hidden data-[state=active]:border-b-primary! dark:data-[state=active]:border-b-primary!"
        >
          <Search />
          {t('contentEdit.seoAnalysisView')}
        </TabsTrigger>
      </TabsList>

      <div hidden={view !== 'metadata'} className="min-h-0 flex-1 p-3">
        <ScrollArea asChild>
          <TabsContent
            value="metadata"
            forceMount
            hidden={view !== 'metadata'}
            className="h-full min-h-0 pr-1"
          >
            <ContentTypeEdit
              key={`seo:${form.formRevision}`}
              defaultData={form.draft.current}
              ref={form.seoRef}
              contentType={sections.seo}
              parentContentType={contentType}
              initializeSeoBindings={!contentTypeId}
              id={contentTypeName}
              hideTitle
              collaborative
            />
          </TabsContent>
        </ScrollArea>
      </div>

      <div hidden={view !== 'analysis'} className="min-h-0 flex-1 p-3">
        <ScrollArea asChild>
          <TabsContent
            value="analysis"
            forceMount
            hidden={view !== 'analysis'}
            className="h-full min-h-0 space-y-5 pr-1"
          >
            <section className="space-y-3 border-b pb-5">
              <header className="flex flex-col gap-3 @xl/seo:flex-row @xl/seo:items-center @xl/seo:justify-between">
                <div className="space-y-1.5">
                  <h3 className="text-sm font-semibold">{t('contentEdit.seoAnalysisTitle')}</h3>
                  <p className="text-sm text-muted-foreground">
                    {t('contentEdit.seoAnalysisDescription')}
                  </p>
                </div>
                <Button
                  className="shrink-0"
                  disabled={
                    !canPreview ||
                    previewState.isPreviewPending ||
                    previewState.isSeoAnalysisPending
                  }
                  loading={previewState.isSeoAnalysisPending}
                  onClick={() => void previewState.handleSeoAnalysis()}
                >
                  <Search />
                  {liveReport
                    ? t('contentEdit.seoRegenerateReport')
                    : t('contentEdit.seoGenerateReport')}
                </Button>
              </header>
              {!canPreview ? (
                <p className="text-muted-foreground text-sm">
                  {t('contentEdit.seoAnalysisUnavailable')}
                </p>
              ) : null}
              {previewState.seoAnalysisError ? (
                <p role="alert" className="text-destructive text-sm">
                  {previewState.seoAnalysisError}
                </p>
              ) : null}
            </section>

            {contentTypeId && canReadHistory ? (
              <section className="space-y-3 border-b pb-5">
                <header className="flex flex-col gap-3 @xl/seo:flex-row @xl/seo:items-center @xl/seo:justify-between">
                  <div className="space-y-1.5">
                    <h3 className="flex items-center gap-2 text-sm font-semibold">
                      <History className="size-4" />
                      {t('contentEdit.seoHistoryTitle')}
                    </h3>
                    <p className="text-sm text-muted-foreground">
                      {t('contentEdit.seoHistoryDescription')}
                    </p>
                  </div>
                  {selectedAudit ? (
                    <Button variant="outline" size="sm" onClick={() => setSelectedAuditId(null)}>
                      <RotateCcw />
                      {t('contentEdit.seoHistoryCurrent')}
                    </Button>
                  ) : null}
                </header>
                <div>
                  {historyQuery.isLoading ? (
                    <p className="text-sm text-muted-foreground">
                      {t('contentEdit.seoHistoryLoading')}
                    </p>
                  ) : historyQuery.isError ? (
                    <p className="text-sm text-destructive">
                      {getActionErrorMessage(
                        historyQuery.error,
                        t('contentEdit.seoHistoryLoadError')
                      )}
                    </p>
                  ) : history.length ? (
                    <div className="space-y-1">
                      {history.map((audit) => (
                        <button
                          key={audit._id}
                          type="button"
                          className={cn(
                            'w-full min-w-0 rounded-md p-2 text-left transition-colors hover:bg-accent',
                            selectedAuditId === audit._id && 'bg-accent'
                          )}
                          aria-pressed={selectedAuditId === audit._id}
                          onClick={() => setSelectedAuditId(audit._id)}
                        >
                          <span className="block text-xs text-muted-foreground">
                            {audit.createdAt
                              ? formatDate(new Date(audit.createdAt))
                              : t('common.unknown')}
                          </span>
                          <span className="mt-2 flex items-center justify-between gap-3">
                            <strong>
                              {t('contentEdit.seoHistoryScore', { score: audit.score })}
                            </strong>
                            <span className="flex gap-1">
                              {audit.errorCount ? (
                                <Badge variant="destructive">{audit.errorCount}</Badge>
                              ) : null}
                              {audit.warningCount ? (
                                <Badge variant="secondary">{audit.warningCount}</Badge>
                              ) : null}
                            </span>
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      {t('contentEdit.seoHistoryEmpty')}
                    </p>
                  )}
                </div>
              </section>
            ) : null}

            {selectedAudit ? (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <History className="size-4 text-primary" />
                <span className="font-medium">{t('contentEdit.seoHistoryViewing')}</span>
                <span className="text-muted-foreground">
                  {selectedAudit.createdAt
                    ? formatDate(new Date(selectedAudit.createdAt))
                    : t('common.unknown')}
                </span>
              </div>
            ) : null}

            {!report && selectedAudit && checks.length ? (
              <section className="space-y-3">
                <header className="space-y-1.5">
                  <h3 className="text-sm font-semibold">
                    {t('contentEdit.seoHistorySnapshotTitle')}
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    {t('contentEdit.seoHistorySnapshotDescription')}
                  </p>
                </header>
                <ul className="divide-y">
                  {checks.map((check) => {
                    const copy = getCheckCopy(check)

                    return (
                      <li key={check.id} className="py-3 first:pt-0 last:pb-0">
                        <div
                          className={cn(
                            'flex items-center gap-2 text-sm font-medium',
                            statusTextStyles[check.status]
                          )}
                        >
                          <StatusIcon status={check.status} />
                          {copy.title}
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </section>
            ) : !report ? (
              <div className="space-y-1 text-sm text-muted-foreground">
                <p className="font-medium text-foreground">{t('contentEdit.seoNoReportTitle')}</p>
                <p>{t('contentEdit.seoNoReportDescription')}</p>
              </div>
            ) : (
              <>
                <section className="flex flex-col gap-4 @xl/seo:flex-row @xl/seo:items-center">
                  <div
                    className={cn(
                      'flex size-24 shrink-0 items-center justify-center rounded-full border-8 text-2xl font-semibold',
                      score >= 80
                        ? statusStyles.good
                        : score >= 50
                          ? statusStyles.warning
                          : statusStyles.error
                    )}
                  >
                    {score}
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold">{t('contentEdit.seoScoreTitle')}</h3>
                    <p className="text-muted-foreground mt-1 text-sm">
                      {t('contentEdit.seoScoreDescription')}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {(['good', 'warning', 'error'] as const).map((status) => (
                        <Badge key={status} variant="outline" className={statusStyles[status]}>
                          <StatusIcon status={status} />
                          {t(
                            `contentEdit.seoStatus${status === 'good' ? 'Good' : status === 'warning' ? 'Warning' : 'Error'}`
                          )}
                          {' · '}
                          {checks.filter((check) => check.status === status).length}
                        </Badge>
                      ))}
                    </div>
                  </div>
                </section>

                <ul className="divide-y">
                  {checks.map((check) => {
                    const copy = getCheckCopy(check)

                    return (
                      <li key={check.id} className="py-3 first:pt-0 last:pb-0">
                        <div
                          className={cn(
                            'flex items-center gap-2 text-sm font-medium',
                            statusTextStyles[check.status]
                          )}
                        >
                          <StatusIcon status={check.status} />
                          {copy.title}
                        </div>
                        <p className="mt-1 text-sm text-muted-foreground">{copy.description}</p>
                      </li>
                    )
                  })}
                </ul>

                <div className="grid items-start gap-5 @3xl/seo:grid-cols-[minmax(0,3fr)_minmax(18rem,2fr)]">
                  <div className="grid gap-5">
                    <section className="min-w-0 space-y-3">
                      <h3 className="flex items-center gap-2 text-sm font-semibold">
                        <Search className="size-4" />
                        {t('contentEdit.seoGooglePreview')}
                      </h3>
                      <div className="rounded-lg border bg-white p-5 text-slate-900 shadow-sm">
                        <p className="truncate text-sm text-emerald-800">
                          {getDisplayUrl(resultUrl)}
                        </p>
                        <p className="mt-1 line-clamp-1 text-xl text-blue-800">{report.title}</p>
                        <p className="mt-1 line-clamp-2 text-sm leading-5 text-slate-600">
                          {report.description}
                        </p>
                      </div>
                    </section>

                    <section className="min-w-0 space-y-3">
                      <h3 className="flex items-center gap-2 text-sm font-semibold">
                        <Share2 className="size-4" />
                        {t('contentEdit.seoSocialPreview')}
                      </h3>
                      <div className="overflow-hidden rounded-lg border bg-muted/30">
                        {socialImage ? (
                          <img
                            src={socialImage}
                            alt=""
                            className="aspect-[1.91/1] w-full bg-muted object-cover"
                          />
                        ) : null}
                        <div className="space-y-1 p-4">
                          <p className="text-muted-foreground truncate text-xs uppercase">
                            {getDisplayUrl(report.openGraph.url || report.url)}
                          </p>
                          <p className="line-clamp-1 font-semibold">{socialTitle}</p>
                          <p className="text-muted-foreground line-clamp-2 text-sm">
                            {socialDescription}
                          </p>
                        </div>
                      </div>
                    </section>
                  </div>

                  <div className="grid gap-5">
                    <section className="min-w-0 space-y-3">
                      <header className="space-y-1.5">
                        <h3 className="text-sm font-semibold">
                          {t('contentEdit.seoHeadingOutline')}
                        </h3>
                        <p className="text-sm text-muted-foreground">
                          {t('contentEdit.seoHeadingCount', { count: report.headings.length })}
                        </p>
                      </header>
                      <div>
                        {report.headings.length ? (
                          <ol className="space-y-2">
                            {report.headings.map((heading, index) => (
                              <li
                                key={`${heading.level}:${index}`}
                                className="flex min-w-0 items-center gap-3 text-sm"
                                style={{
                                  paddingInlineStart: `${Math.max(0, heading.level - 1) * 1.25}rem`,
                                }}
                              >
                                <Badge variant="outline">
                                  {t('contentEdit.seoHeadingLevel', { level: heading.level })}
                                </Badge>
                                <span className="truncate">
                                  {heading.text || t('contentEdit.seoEmptyHeading')}
                                </span>
                              </li>
                            ))}
                          </ol>
                        ) : (
                          <p className="text-muted-foreground text-sm">
                            {t('contentEdit.seoHeadingsMissing')}
                          </p>
                        )}
                      </div>
                    </section>

                    <section className="min-w-0 space-y-3">
                      <header className="space-y-1.5">
                        <h3 className="flex items-center gap-2 text-sm font-semibold">
                          <Braces className="size-4" />
                          {t('contentEdit.seoStructuredDataTitle')}
                        </h3>
                        <p className="text-sm text-muted-foreground">
                          {t('contentEdit.seoStructuredDataCount', {
                            count: report.structuredData.length,
                          })}
                        </p>
                      </header>
                      <div>
                        {report.structuredData.length ? (
                          <div className="divide-y">
                            {report.structuredData.map((item, index) => {
                              const issues = [
                                !item.valid ? t('contentEdit.seoStructuredDataInvalidJson') : null,
                                item.valid && !item.hasContext
                                  ? t('contentEdit.seoStructuredDataMissingContext')
                                  : null,
                                item.valid && item.types.length === 0
                                  ? t('contentEdit.seoStructuredDataMissingType')
                                  : null,
                              ].filter(Boolean) as string[]
                              const valid = issues.length === 0

                              return (
                                <div key={index} className="py-3 first:pt-0 last:pb-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <Badge
                                      variant="outline"
                                      className={valid ? statusStyles.good : statusStyles.error}
                                    >
                                      <StatusIcon status={valid ? 'good' : 'error'} />
                                      {valid
                                        ? t('contentEdit.seoStructuredDataValid')
                                        : t('contentEdit.seoStructuredDataNeedsAttention')}
                                    </Badge>
                                    {item.types.map((type) => (
                                      <Badge key={type} variant="secondary">
                                        {type}
                                      </Badge>
                                    ))}
                                  </div>
                                  {issues.length ? (
                                    <ul className="mt-3 space-y-1 text-sm text-destructive">
                                      {issues.map((issue) => (
                                        <li key={issue}>{issue}</li>
                                      ))}
                                      {!item.valid && item.error ? (
                                        <li className="font-mono text-xs">{item.error}</li>
                                      ) : null}
                                    </ul>
                                  ) : null}
                                  <details className="mt-3">
                                    <summary className="text-muted-foreground cursor-pointer text-sm">
                                      {t('contentEdit.seoStructuredDataViewJson')}
                                    </summary>
                                    <pre className="mt-2 max-h-80 overflow-auto rounded-md bg-muted p-3 text-xs whitespace-pre-wrap">
                                      {formatJsonLd(item.raw)}
                                    </pre>
                                  </details>
                                </div>
                              )
                            })}
                          </div>
                        ) : (
                          <p className="text-muted-foreground text-sm">
                            {t('contentEdit.seoStructuredDataNone')}
                          </p>
                        )}
                      </div>
                    </section>
                  </div>
                </div>
              </>
            )}
          </TabsContent>
        </ScrollArea>
      </div>
    </Tabs>
  )
}
