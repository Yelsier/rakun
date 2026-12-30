import type { ManagerOperationOutput } from '@/client/operations'
import type { UseManagerQueryArgs } from '@/client/react'

const cannotReadProposal = (error: unknown) => {
  if (!error || typeof error !== 'object') return false
  const { key, status } = error as { key?: unknown; status?: unknown }
  return (
    key === 'AUTH_REQUIRED' ||
    key === 'FORBIDDEN' ||
    key === 'NOT_FOUND' ||
    status === 401 ||
    status === 403 ||
    status === 404
  )
}

const canRefreshProposal = (state: {
  data?: ManagerOperationOutput<'manager.transfers.get'>
  error: unknown
}) => !cannotReadProposal(state.error) && (!state.data || state.data.proposal.status === 'pending')

// Completed proposals cannot change again. Access failures require an explicit
// retry after checking the active account/space, rather than background requests.
export const proposalQueryOptions = {
  consumeSignal: true,
  enabled: (query) => !cannotReadProposal(query.state.error),
  refetchOnMount: 'always',
  retry: (count, error) => !cannotReadProposal(error) && count < 3,
  refetchInterval: (query) =>
    canRefreshProposal(query.state) && query.state.data?.proposal.status === 'pending'
      ? 10_000
      : false,
  refetchOnWindowFocus: (query) => canRefreshProposal(query.state),
  refetchOnReconnect: (query) => canRefreshProposal(query.state),
} satisfies Pick<
  UseManagerQueryArgs<'manager.transfers.get'>,
  | 'consumeSignal'
  | 'enabled'
  | 'retry'
  | 'refetchOnMount'
  | 'refetchInterval'
  | 'refetchOnWindowFocus'
  | 'refetchOnReconnect'
>
