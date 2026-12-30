import type { RealtimeProvider } from '@/client/realtime'
import { useManagerRuntimeAuth } from '@/app/runtime-auth'
import { ManagerUsersProvider } from '@/state/users'
import { ManagerMediaProvider, type ManagerMediaPickerRenderArgs } from '@/media'
import { renderDefaultManagerMediaPicker } from '@/app/media-picker'
import { useEditErrorStore } from '@/hooks/app-store'
import { QueryClientProvider, useQueryClient } from '@tanstack/react-query'
import { startTransition, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { EncodedContentType, ManagerUserSchema } from '@rakun-kit/core/client'
import { createManagerQueryClient } from '@/client/query-client'
import { ManagerProvider, useManagerClient, useManagerRealtime } from '@/client/react'
import { createSpaceManagerClient } from '@/client/request'
import { SessionProvider } from '@/state/session'
import { useOptionalManagerNavigation } from '@/state/navigation'
import { useTranslations } from '@/i18n'
import Loading from '@/components/loading'
import { Button } from '@/components/ui/button'
import { ManagerSpaceContext, type ManagerSpaces, type ManagerSpaceValue } from './context'

// A fresh query client and React subtree also isolate custom query keys, dialogs,
// selected media, form stores and in-flight reads that ignore cancellation.
export const SpaceSession = ({
  value,
  children,
}: {
  value: ManagerSpaceValue
  children: ReactNode
}) => {
  const realtime = value.realtime
  const parentQueryClient = useQueryClient()
  const queryClient = useMemo(
    () => (value.data.enabled ? createManagerQueryClient() : parentQueryClient),
    [parentQueryClient, value.data.enabled]
  )
  const client = useMemo(
    () =>
      value.data.enabled ? createSpaceManagerClient(value.client, value.tenantId) : value.client,
    [value.client, value.data.enabled, value.tenantId]
  )
  const permissions = value.tenantId
    ? (value.data.spaces.find((space) => space.id === value.tenantId)?.permissions ?? [])
    : value.data.globalPermissions
  const user = useMemo(
    () =>
      value.data.enabled
        ? {
            ...value.user,
            role: { ...value.user.role, name: 'space', permissions },
          }
        : value.user,
    [permissions, value.data.enabled, value.user]
  )
  const scopedRealtime = useMemo<RealtimeProvider>(
    () => ({
      ...realtime,
      subscribe: (topic, onChange, options) => {
        let scoped = topic
        if (value.tenantId) {
          try {
            scoped = JSON.stringify(['tenant', value.tenantId, ...JSON.parse(topic)])
          } catch {
            /* custom topic */
          }
        }
        return realtime.subscribe(scoped, onChange, options)
      },
    }),
    [realtime, value.tenantId]
  )

  useEffect(
    () => () => {
      if (value.data.enabled) {
        void queryClient.cancelQueries()
        queryClient.clear()
      }
      useEditErrorStore.getState().cleanErrors()
    },
    [queryClient, value.data.enabled]
  )

  return (
    <ManagerSpaceContext.Provider value={value}>
      <QueryClientProvider client={queryClient}>
        <ManagerProvider client={client} realtime={scopedRealtime}>
          <SessionProvider
            initialUser={user}
            contentTypes={value.contentTypes}
            tenantId={value.tenantId}
          >
            <ManagerUsersProvider>
              <ManagerMediaProvider
                renderPicker={value.renderMediaPicker ?? renderDefaultManagerMediaPicker}
              >
                {children}
              </ManagerMediaProvider>
            </ManagerUsersProvider>
          </SessionProvider>
        </ManagerProvider>
      </QueryClientProvider>
    </ManagerSpaceContext.Provider>
  )
}

export const ManagerSpaceProvider = ({
  initialUser,
  contentTypes = [],
  renderMediaPicker,
  children,
}: {
  initialUser: ManagerUserSchema
  contentTypes?: EncodedContentType[]
  renderMediaPicker?: (args: ManagerMediaPickerRenderArgs) => ReactNode
  children: ReactNode
}) => {
  const { refreshAuth } = useManagerRuntimeAuth()
  const upstream = useManagerClient()
  const realtime = useManagerRealtime()
  const client = useMemo(() => createSpaceManagerClient(upstream), [upstream])
  const navigation = useOptionalManagerNavigation()
  const t = useTranslations()
  const [data, setData] = useState<ManagerSpaces>()
  const lastData = useRef<ManagerSpaces | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const [navigationRevision, setNavigationRevision] = useState(0)
  const storageKey = `rakun:space:${initialUser._id}:${navigation?.hrefPath?.('/') ?? '/'}`
  const [tenantId, setTenantId] = useState<string | undefined>(() => {
    try {
      const stored = globalThis.sessionStorage?.getItem(storageKey)
      return stored && /^[a-f\d]{24}$/i.test(stored) ? stored : undefined
    } catch {
      return undefined
    }
  })
  useEffect(() => {
    try {
      if (tenantId) globalThis.sessionStorage?.setItem(storageKey, tenantId)
      else globalThis.sessionStorage?.removeItem(storageKey)
    } catch {
      /* Storage is optional; the API still validates every space. */
    }
  }, [storageKey, tenantId])
  const selectedRef = useRef(tenantId)
  selectedRef.current = tenantId
  const refreshRun = useRef(0)

  const refresh = useCallback(async () => {
    const run = ++refreshRun.current
    try {
      const next = await client.request('manager.spaces')
      if (run !== refreshRun.current) return
      lastData.current = next
      setFailed(false)
      startTransition(() => {
        setData((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next))
        if (selectedRef.current && !next.spaces.some((space) => space.id === selectedRef.current)) {
          setTenantId(undefined)
          navigation?.replacePath?.('/')
        }
      })
    } catch (error) {
      if (run !== refreshRun.current) return
      if (error && typeof error === 'object' && 'key' in error && error.key === 'AUTH_REQUIRED') {
        await refreshAuth()
      } else if (!lastData.current || (error && typeof error === 'object' && 'key' in error)) {
        setFailed(true)
      }
      // A transport outage keeps the last authorized offline editing session.
      // The server still rejects mutations until it can recheck authority.
    }
  }, [client, navigation, refreshAuth])

  useEffect(() => {
    void refresh()
    const onFocus = () => {
      void refresh()
    }
    const interval = setInterval(onFocus, 10_000)
    globalThis.addEventListener?.('focus', onFocus)
    return () => {
      ++refreshRun.current
      clearInterval(interval)
      globalThis.removeEventListener?.('focus', onFocus)
    }
  }, [refresh])

  const switchSpace = useCallback(
    (id?: string, href = '/') => {
      // Navigation uses a transition too. Commit the new space with its route
      // so the previous editor never queries its document in the destination.
      startTransition(() => {
        setTenantId(id)
        setNavigationRevision((revision) => revision + 1)
        navigation?.pushPath?.(href)
      })
      void refresh()
    },
    [navigation, refresh]
  )

  if (failed)
    return (
      <div role="alert" className="space-y-3 p-6">
        <p>{t('spaces.loadError')}</p>
        <Button onClick={() => void refresh()}>{t('common.retry')}</Button>
      </div>
    )
  if (!data) return <Loading />
  const authorityKey = JSON.stringify([
    navigationRevision,
    tenantId ?? 'personal',
    data.globalPermissions,
    data.spaces.find((space) => space.id === tenantId),
  ])
  return (
    <SpaceSession
      key={authorityKey}
      value={{
        tenantId,
        data,
        user: initialUser,
        contentTypes,
        client: upstream,
        realtime,
        renderMediaPicker,
        refresh,
        switchSpace,
      }}
    >
      {children}
    </SpaceSession>
  )
}
