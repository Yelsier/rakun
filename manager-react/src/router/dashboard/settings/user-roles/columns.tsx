'use client'

import { RowActionsTrigger } from '@/components/row-actions-trigger'

import { isAdminRole, type Permission } from '@rakun-kit/core/client'
import type { ColumnDef } from '@tanstack/react-table'
import { Edit, Trash } from 'lucide-react'

import { ManagerLink } from '@/link'
import IDColumn from '@/components/IDColumnt'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu'
import type { useTranslations } from '@/i18n'

type Translate = ReturnType<typeof useTranslations>

export type ManagerRoleRecord = {
  _id: string
  name: string
  permissions?: string[]
}

export const columns = ({
  setDelete,
  hasPermissions,
  hasAnyPermission,
  t,
}: {
  setDelete: (role: ManagerRoleRecord | null) => void
  hasPermissions: (permissions: Permission[]) => boolean
  hasAnyPermission: (permissions: Permission[]) => boolean
  t: Translate
}): ColumnDef<ManagerRoleRecord>[] => [
  {
    accessorKey: '_id',
    header: () => <span className="ml-2">{t('contentList.id')}</span>,
    cell: ({ row }) => <IDColumn _id={row.getValue('_id') as string} />,
  },
  {
    accessorKey: 'name',
    header: () => <span className="ml-2">{t('fields.name')}</span>,
    cell: ({ row }) => <span className="ml-2">{row.getValue('name')}</span>,
  },
  {
    id: 'actions',
    cell: ({ row }) => {
      const role = row.original
      if (isAdminRole(role)) return null

      return (
        <DropdownMenu>
          {hasAnyPermission(['content.ManagerRole.updateAny', 'content.ManagerRole.deleteAny']) && (
            <RowActionsTrigger />
          )}
          <DropdownMenuContent align="end">
            {hasPermissions(['content.ManagerRole.deleteAny']) && (
              <DropdownMenuItem className="text-destructive" onClick={() => setDelete(role)}>
                <Trash className="text-destructive" />
                {t('common.delete')} {role.name}
              </DropdownMenuItem>
            )}
            {hasPermissions(['content.ManagerRole.updateAny']) && (
              <DropdownMenuItem asChild>
                <ManagerLink href={`/settings/user-roles/${role._id}`}>
                  <Edit />
                  {t('common.edit')} {role.name}
                </ManagerLink>
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )
    },
  },
]
