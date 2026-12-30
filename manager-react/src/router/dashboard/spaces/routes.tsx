import { useState } from 'react'
import { useManagerQuery } from '@/client/react'
import type { ManagerOperationOutput } from '@/client/operations'
import { confirm } from '@/components/confirm'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useTranslations } from '@/i18n'
import { SpaceQueryState, useSpaceMutation } from '@/spaces/ui'

type Data = ManagerOperationOutput<'manager.tenant.routes.list'>
type Mapping = Data['items'][number]

const MappingEditor = ({
  data,
  mapping,
  close,
}: {
  data: Data
  mapping?: Mapping
  close: () => void
}) => {
  const t = useTranslations()
  const [routeId, setRouteId] = useState(mapping?.routeId ?? '')
  const [pageId, setPageId] = useState(mapping?.pageId ?? '')
  const [slug, setSlug] = useState(mapping?.slug ?? '')
  const save = useSpaceMutation('manager.tenant.routes.save')
  return (
    <form
      className="space-y-4 rounded-lg border p-4"
      onSubmit={(event) => {
        event.preventDefault()
        void save
          .mutateAsync({
            id: mapping?.id,
            expectedRevision: mapping?.revision,
            routeId,
            pageId: pageId || undefined,
            slug: pageId ? slug.trim() : undefined,
          })
          .then(close)
          .catch(() => {})
      }}
    >
      <div className="space-y-2">
        <Label htmlFor="tenant-route">{t('spaces.route')}</Label>
        <Select value={routeId || undefined} onValueChange={setRouteId}>
          <SelectTrigger id="tenant-route">
            <SelectValue placeholder={t('spaces.route')} />
          </SelectTrigger>
          <SelectContent>
            {data.routes.map((route) => (
              <SelectItem key={route.id} value={route.id}>
                {route.key} · {route.contentType}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="tenant-route-page">{t('spaces.routePage')}</Label>
        <Select
          value={pageId || 'shared'}
          onValueChange={(value) => setPageId(value === 'shared' ? '' : value)}
        >
          <SelectTrigger id="tenant-route-page">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="shared">{t('spaces.routeShared')}</SelectItem>
            {data.pages.map((page) => (
              <SelectItem key={page.id} value={page.id}>
                {page.title}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {pageId && (
        <div className="space-y-2">
          <Label htmlFor="tenant-route-slug">{t('spaces.routeSlug')}</Label>
          <Input
            id="tenant-route-slug"
            value={slug}
            onChange={(event) => setSlug(event.target.value)}
            required
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            maxLength={100}
          />
        </div>
      )}
      <p className="text-sm text-muted-foreground">{t('spaces.routeHint')}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending || !routeId || (!!pageId && !slug.trim())}>
          {t('common.save')}
        </Button>
        <Button type="button" variant="outline" onClick={close}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  )
}

export const TenantRoutes = () => {
  const t = useTranslations()
  const query = useManagerQuery({ name: 'manager.tenant.routes.list', input: undefined })
  const remove = useSpaceMutation('manager.tenant.routes.delete')
  const [editing, setEditing] = useState<Mapping | 'new'>()
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="manager-section-title">{t('spaces.routes')}</h2>
        <Button disabled={!query.data?.routes.length} onClick={() => setEditing('new')}>
          {t('spaces.createMapping')}
        </Button>
      </div>
      <SpaceQueryState query={query} empty={query.data?.items.length === 0} />
      {editing && query.data && (
        <MappingEditor
          key={editing === 'new' ? 'new' : editing.id}
          data={query.data}
          mapping={editing === 'new' ? undefined : editing}
          close={() => setEditing(undefined)}
        />
      )}
      {query.data?.items.map((mapping) => (
        <div
          key={mapping.id}
          className="flex flex-wrap items-center justify-between gap-3 border-b py-3"
        >
          <div className="min-w-0 break-words text-sm">
            <strong>
              {query.data.routes.find((route) => route.id === mapping.routeId)?.key ??
                mapping.routeId}
            </strong>
            <p>
              {mapping.slug
                ? `${query.data.pages.find((page) => page.id === mapping.pageId)?.title ?? mapping.pageId} / ${mapping.slug}`
                : t('spaces.routeShared')}
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setEditing(mapping)}>
              {t('common.edit')}
            </Button>
            <Button
              variant="destructive"
              disabled={remove.isPending}
              onClick={() =>
                void confirm({
                  title: t('spaces.deleteMapping'),
                  description: t('spaces.routeDeleteWarning'),
                  confirmLabel: t('common.delete'),
                  onConfirm: async () => {
                    await remove.mutateAsync({ id: mapping.id, expectedRevision: mapping.revision })
                  },
                })
              }
            >
              {t('common.delete')}
            </Button>
          </div>
        </div>
      ))}
    </section>
  )
}
