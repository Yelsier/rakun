import type { UseMutationResult, DefaultError } from '@tanstack/react-query'
import type { ManagerOperationInput, ManagerOperationOutput } from '@/client/operations'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useManagerMutation } from '@/client/react'
import type { ManagerMutationOperationName } from '@/client/operations'
import { PageState } from '@/components/page-state'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { useManagerSpace } from './context'

export const useSpaceMutation = <N extends ManagerMutationOperationName>(
  name: N
): UseMutationResult<
  ManagerOperationOutput<N>,
  DefaultError,
  ManagerOperationInput<N>,
  unknown
> => {
  const t = useTranslations()
  const space = useManagerSpace()
  const queryClient = useQueryClient()
  return useManagerMutation(name, {
    onSuccess: async () => {
      toast.success(t('spaces.saved'))
      await Promise.all([queryClient.invalidateQueries(), space?.refresh()])
    },
    onError: () => {
      toast.error(t('spaces.actionError'))
    },
  })
}

export const SpaceQueryState = ({
  query,
  empty = false,
}: {
  query: { isPending: boolean; isError: boolean; refetch: () => unknown }
  empty?: boolean
}) => {
  const t = useTranslations()
  if (query.isError)
    return (
      <PageState
        variant="error"
        actions={
          <Button variant="outline" onClick={() => query.refetch()}>
            {t('common.retry')}
          </Button>
        }
      >
        {t('spaces.loadError')}
      </PageState>
    )
  if (query.isPending) return <PageState variant="loading">{t('common.loading')}</PageState>
  if (empty) return <PageState variant="empty">{t('spaces.empty')}</PageState>
  return null
}
