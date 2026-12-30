import type { EncodedContentType, LoginAdapterMetadata } from '@rakun-kit/core/client'
import type { ReactNode } from 'react'

import type { ManagerLayoutRendererProps } from '../../layouts'
import type { RakunManagerPluginDefinition } from '../../plugins'

export type ManagerResolvedRoute =
  | { kind: 'login' }
  | {
      kind: 'login-callback'
      provider?: string
      code?: string
      state?: string
      error?: string
    }
  | { kind: 'forgot-password' }
  | { kind: 'reset-password'; token?: string }
  | { kind: 'mfa'; challenge?: string; method?: string; expiresAt?: string }
  | { kind: 'dashboard-home' }
  | { kind: 'account' }
  | { kind: 'media-library' }
  | { kind: 'seo' }
  | { kind: 'schedules'; jobId?: string; resourceType?: string; resourceId?: string }
  | { kind: 'api-routes' }
  | { kind: 'users' }
  | { kind: 'spaces' }
  | { kind: 'transfers'; contentType?: string; documentId?: string }
  | { kind: 'debugging-home' }
  | { kind: 'debugging-memory-profiler' }
  | { kind: 'debugging-logs'; correlationId?: string }
  | { kind: 'debugging-events'; correlationId?: string; jobId?: string }
  | { kind: 'debugging-security' }
  | { kind: 'settings-home' }
  | { kind: 'settings-system' }
  | { kind: 'settings-review-policies' }
  | { kind: 'settings-languages' }
  | { kind: 'settings-routes' }
  | { kind: 'settings-route-paths' }
  | { kind: 'settings-user-roles' }
  | { kind: 'settings-user-roles-create' }
  | { kind: 'settings-user-roles-edit'; id: string }
  | { kind: 'settings-literals' }
  | { kind: 'settings-redirects' }
  | { kind: 'settings-robots' }
  | { kind: 'settings-seo' }
  | { kind: 'settings-llms' }
  | { kind: 'content-list'; contentType: string }
  | { kind: 'content-create'; contentType: string }
  | { kind: 'content-edit'; contentType: string; id: string }
  | {
      kind: 'plugin'
      pluginId: string
      routeId: string
      params: Record<string, string>
    }
  | { kind: 'unknown'; pathname: string }

export type ManagerResolvedRouteKind = Exclude<ManagerResolvedRoute['kind'], 'unknown' | 'plugin'>

export type ManagerSearchParams =
  | URLSearchParams
  | Record<string, string | string[] | undefined>
  | undefined

export type ManagerPreviewConfig = {
  webBaseUrl: string | URL
  tokenParam?: string
}

export type ManagerLoginConfig = {
  password: boolean
  adapters: LoginAdapterMetadata[]
}

export type ManagerRouteRendererProps = {
  authenticated?: boolean
  passwordRecoveryEnabled?: boolean
  login?: ManagerLoginConfig
  route: ManagerResolvedRoute
  contentTypes?: EncodedContentType[]
  pathname?: string
  basePath?: string
  siteUrl?: string
  preview?: ManagerPreviewConfig
  plugins?: readonly RakunManagerPluginDefinition[]
  searchParams?: ManagerSearchParams
  renderLogin?: () => ReactNode
  renderLoginCallback?: (
    route: Extract<ManagerResolvedRoute, { kind: 'login-callback' }>
  ) => ReactNode
  renderForgotPassword?: () => ReactNode
  renderResetPassword?: (
    route: Extract<ManagerResolvedRoute, { kind: 'reset-password' }>
  ) => ReactNode
  renderMfa?: (route: Extract<ManagerResolvedRoute, { kind: 'mfa' }>) => ReactNode
  renderDashboardHome?: (
    route: Extract<ManagerResolvedRoute, { kind: 'dashboard-home' }>
  ) => ReactNode
  renderSettingsHome?: (
    route: Extract<ManagerResolvedRoute, { kind: 'settings-home' }>
  ) => ReactNode
  renderContentCreate?: (
    route: Extract<ManagerResolvedRoute, { kind: 'content-create' }>,
    contentType?: EncodedContentType
  ) => ReactNode
  renderContentEdit?: (
    route: Extract<ManagerResolvedRoute, { kind: 'content-edit' }>,
    contentType?: EncodedContentType
  ) => ReactNode
  renderUnknown?: (route: Extract<ManagerResolvedRoute, { kind: 'unknown' }>) => ReactNode
  renderAuthLayout?: (props: ManagerLayoutRendererProps) => ReactNode
  renderDashboardLayout?: (props: ManagerLayoutRendererProps) => ReactNode
}

export type ManagerAppOverrides = Omit<
  ManagerRouteRendererProps,
  'route' | 'pathname' | 'contentTypes' | 'preview' | 'plugins'
>

export type ManagerAppProps = Omit<ManagerRouteRendererProps, 'route'> & {
  pathname: string
  searchParams?: ManagerSearchParams
}
