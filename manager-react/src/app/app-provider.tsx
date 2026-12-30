import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { useMemo, type ReactNode } from 'react'
import type { LanguageSchema, ManagerUserSchema } from '@rakun-kit/core/client'
import type { RealtimeMetadata } from '@rakun-kit/core/client'

import { ManagerLinkProvider, type ManagerLinkComponent } from '@/link'
import { LanguageProvider } from '@/state/language'
import type { ManagerMediaPickerRenderArgs } from '@/media'
import { ManagerNavigationProvider, type ManagerNavigation } from '@/state/navigation'
import { ManagerProvider, type ManagerProviderProps } from '@/client/react'
import type { RealtimeProvider } from '@/client/realtime'
import { ManagerSpaceProvider } from '@/spaces/provider'

export { createManagerQueryClient } from '@/client/query-client'
import { createManagerQueryClient } from '@/client/query-client'

export type ManagerAppProviderProps = {
  client: ManagerProviderProps['client']
  navigation: ManagerNavigation
  initialUser: ManagerUserSchema
  languages: LanguageSchema[]
  initialLanguage?: LanguageSchema
  queryClient?: QueryClient
  realtime?: RealtimeProvider | RealtimeMetadata
  renderMediaPicker?: (args: ManagerMediaPickerRenderArgs) => ReactNode
  linkComponent?: ManagerLinkComponent
  children: ReactNode
}

export const ManagerAppProvider = ({
  client,
  navigation,
  initialUser,
  languages,
  initialLanguage,
  queryClient,
  realtime,
  renderMediaPicker,
  linkComponent,
  children,
}: ManagerAppProviderProps) => {
  const ownedQueryClient = useMemo(() => queryClient ?? createManagerQueryClient(), [queryClient])
  const fallbackLanguage =
    initialLanguage ?? languages.find((language) => language.default) ?? languages[0]

  if (!fallbackLanguage) {
    throw new Error('ManagerAppProvider requires at least one language.')
  }

  const content = (
    <ManagerSpaceProvider initialUser={initialUser} renderMediaPicker={renderMediaPicker}>
      <LanguageProvider languages={languages} initialLanguage={fallbackLanguage}>
        {children}
      </LanguageProvider>
    </ManagerSpaceProvider>
  )

  return (
    <QueryClientProvider client={ownedQueryClient}>
      <ManagerProvider client={client} realtime={realtime}>
        <ManagerNavigationProvider navigation={navigation}>
          <ManagerLinkProvider component={linkComponent}>{content}</ManagerLinkProvider>
        </ManagerNavigationProvider>
      </ManagerProvider>
    </QueryClientProvider>
  )
}
