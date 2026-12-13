'use client'

import { ManagerPage, PageHeader } from '@/components/manager-page'

import { keepPreviousData } from '@tanstack/react-query'
import { startTransition, useCallback, useState, type Dispatch, type SetStateAction } from 'react'

import { ManagerLink } from '@/link'
import { columns, type ManagerRoleRecord } from './columns'
import { DeleteRole } from './delete'

import { useManagerQuery } from '@/client/react'
import Loading from '@/components/loading'
import { PaginationController } from '@/components/PaginationController'
import { Button } from '@/components/ui/button'
import { DataTable } from '@/components/ui/data-table'
import { useTranslations } from '@/i18n'
import { useSession } from '@/state/session'

export const ManagerSettingsUserRolesScreen = () => {
  const t = useTranslations()
  const [page, setPage] = useState(1)
  const [itemsPerPage, setItemsPerPage] = useState(10)
  const [deleteRole, setDeleteRole] = useState<ManagerRoleRecord | null>(null)
  const listQuery = useManagerQuery({
    name: 'manager.list',
    input: {
      contentType: 'ManagerRole',
      query: { options: { limit: itemsPerPage, page } },
    },
    placeholderData: keepPreviousData,
  })
  const { hasPermissions, hasAnyPermission } = useSession()

  const setPageTransition = useCallback<Dispatch<SetStateAction<number>>>((value) => {
    startTransition(() => {
      setPage(value)
    })
  }, [])

  const setItemsPerPageTransition = useCallback<Dispatch<SetStateAction<number>>>((value) => {
    startTransition(() => {
      setItemsPerPage(value)
    })
  }, [])

  if (listQuery.isPending && !listQuery.data) {
    return <Loading />
  }

  if (!listQuery.data) {
    return <Loading />
  }

  return (
    <ManagerPage>
      <PageHeader
        title={t('settings.userRoles')}
        actions={
          <>
            {hasPermissions(['content.ManagerRole.updateAny']) && (
              <Button asChild>
                <ManagerLink href="/settings/user-roles/create">
                  {t('settings.roles.add')}
                </ManagerLink>
              </Button>
            )}
          </>
        }
      />
      <DeleteRole
        role={deleteRole}
        refetch={() => void listQuery.refetch()}
        setDelete={setDeleteRole}
      />
      <DataTable
        columns={columns({
          setDelete: setDeleteRole,
          hasPermissions,
          hasAnyPermission,
          t,
        })}
        data={listQuery.data.items as ManagerRoleRecord[]}
      />
      <PaginationController
        page={page}
        setPage={setPageTransition}
        totalItems={listQuery.data.totalItems}
        itemsPerPage={itemsPerPage}
        setItemsPerPage={setItemsPerPageTransition}
      />
    </ManagerPage>
  )
}
