'use client'

import { ContentOptionLabel } from '@/components/content-option-label'
import type { FileFieldOutput } from '@rakun-kit/core/client'

import { RowActionsTrigger } from '@/components/row-actions-trigger'

import type { ColumnDef } from '@tanstack/react-table'
import { Check, Copy, Edit, ListFilter, RotateCcw, Trash, X } from 'lucide-react'
import { getTitleText } from '@rakun-kit/core/client'
import type { MaybeTranslatableValue, MentionUser, Permission } from '@rakun-kit/core/client'

import IDColumn from '../../../../components/IDColumnt'

import { BooleanIndicator } from '@/components/boolean-indicator'
import { UserAvatar } from '@/components/user-avatar'
import { ManagerLink } from '@/link'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'
import { translateFieldLabel } from '@/i18n/fieldLabel'

export const columns = ({
  fields,
  thumbnailField,
  contentType,
  t,
  getTranslation,
  setDeleteItem,
  setPermanentDeleteItem,
  setRestoreItem,
  onDuplicateItem,
  duplicatingItemId,
  enableSelection,
  showVisibility,
  showVariantCount,
  creators,
  creatorsById,
  creatorFilterIds,
  onCreatorFilterChange,
  currentUserId,
  isTrash,
  hasPermissions,
}: {
  fields: string[]
  thumbnailField?: string
  contentType: string
  t: (key: string, values?: Record<string, string | number | boolean>) => string
  getTranslation: <T>(object: MaybeTranslatableValue<T>) => T
  setDeleteItem: (item: { _id: string } | null) => void
  setPermanentDeleteItem: (item: { _id: string } | null) => void
  setRestoreItem: (item: Record<string, unknown> | null) => void
  onDuplicateItem: (item: Record<string, unknown>) => void
  duplicatingItemId: string | null
  enableSelection: boolean
  showVisibility: boolean
  showVariantCount: boolean
  creators: MentionUser[]
  creatorsById: ReadonlyMap<string, MentionUser>
  creatorFilterIds: string[]
  onCreatorFilterChange: (creatorIds: string[]) => void
  currentUserId: string
  isTrash: boolean
  hasPermissions: (permissions: Permission[]) => boolean
}): ColumnDef<object>[] => {
  type DocumentVisibility = 'draft' | 'hidden' | 'published' | 'trash'

  const visibilityStyles: Record<DocumentVisibility, string> = {
    draft: 'manager-status manager-status-draft',
    hidden: 'manager-status manager-status-hidden',
    published: 'manager-status manager-status-published',
    trash: 'manager-status manager-status-error',
  }

  const getVisibility = (item: Record<string, unknown>): DocumentVisibility => {
    if (isTrash || item._trashed === true || item._visibility === 'trash') {
      return 'trash'
    }

    if (
      item._visibility === 'draft' ||
      item._visibility === 'hidden' ||
      item._visibility === 'published'
    ) {
      return item._visibility
    }

    return 'published'
  }

  const selectionColumn = {
    id: 'select',
    header: ({ table }) => {
      const hasRows = table.getRowModel().rows.length > 0

      return (
        <div className="flex items-center justify-center">
          <Checkbox
            checked={
              table.getIsAllPageRowsSelected() ||
              (table.getIsSomePageRowsSelected() && 'indeterminate')
            }
            disabled={!hasRows}
            onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
            aria-label={t('common.selectAll')}
          />
        </div>
      )
    },
    cell: ({ row }) => (
      <div className="flex items-center justify-center">
        <Checkbox
          checked={row.getIsSelected()}
          onCheckedChange={(value) => row.toggleSelected(!!value)}
          aria-label={t('common.selectRow')}
        />
      </div>
    ),
    enableSorting: false,
    enableHiding: false,
  } satisfies ColumnDef<object>

  return [
    ...(enableSelection ? [selectionColumn] : []),
    {
      accessorKey: '_id',
      header: () => <span className="ml-2">{t('contentList.id')}</span>,
      cell: ({ row }) => {
        const id = row.getValue('_id') as string
        return <IDColumn _id={id} />
      },
    },
    ...(showVisibility
      ? [
          {
            id: 'visibility',
            header: () => <span className="ml-2">{t('contentList.status')}</span>,
            cell: ({ row }) => {
              const visibility = getVisibility(row.original as Record<string, unknown>)

              return (
                <Badge variant="outline" className={`ml-2 ${visibilityStyles[visibility]}`}>
                  {t(`visibility.${visibility}`)}
                </Badge>
              )
            },
          } satisfies ColumnDef<object>,
        ]
      : []),
    ...fields.map(
      (key, i) =>
        ({
          accessorKey: key,
          header: () => <span className="ml-2">{translateFieldLabel(t, key)}</span>,
          cell: ({ row }) => {
            const value = key.split('.').reduce((acc, key) => acc?.[key], row.original as any)

            if (typeof value === 'boolean') {
              return <BooleanIndicator value={value} className="ml-2" />
            }

            const translated = getTranslation(value)
            const label = getTitleText(translated) ?? translated

            if (i === 0 && typeof label === 'string') {
              return (
                <Button asChild variant={'link'} className="p-0">
                  <ManagerLink
                    href={`/${contentType}/${row.getValue('_id')}`}
                    className="flex items-center ml-2"
                  >
                    <ContentOptionLabel
                      option={{
                        value: String(row.getValue('_id')),
                        label,
                        image: thumbnailField
                          ? getTranslation((row.original as Record<string, unknown>)[thumbnailField] as FileFieldOutput) ?? null
                          : undefined,
                      }}
                    />
                  </ManagerLink>
                </Button>
              )
            }

            return <span className="flex items-center ml-2">{label}</span>
          },
        }) as ColumnDef<object>
    ),
    {
      accessorKey: 'createdBy',
      header: () => (
        <HoverCard openDelay={150} closeDelay={300}>
          <HoverCardTrigger asChild>
            <button
              type="button"
              className="ml-2 inline-flex items-center gap-1.5 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={t('contentList.filterByCreator')}
            >
              <span>{t('contentList.createdBy')}</span>
              {creatorFilterIds.length ? (
                <Badge variant="secondary" className="h-5 min-w-5 px-1.5 text-[10px]">
                  {creatorFilterIds.length}
                </Badge>
              ) : (
                <ListFilter className="size-3.5 text-muted-foreground" />
              )}
            </button>
          </HoverCardTrigger>
          <HoverCardContent align="start" className="w-72 p-0">
            <Command>
              <CommandInput placeholder={t('contentList.searchPeople')} />
              <CommandList>
                <CommandEmpty>{t('contentList.noPeopleFound')}</CommandEmpty>
                <CommandGroup heading={t('contentList.createdBy')}>
                  {creators.map((creator) => {
                    const creatorName =
                      creator.name?.trim() || creator.user || t('common.unknownUser')
                    const selected = creatorFilterIds.includes(creator._id)

                    return (
                      <CommandItem
                        key={creator._id}
                        value={`${creatorName} ${creator.user} ${creator._id}`}
                        onSelect={() =>
                          onCreatorFilterChange(
                            selected
                              ? creatorFilterIds.filter((creatorId) => creatorId !== creator._id)
                              : [...creatorFilterIds, creator._id]
                          )
                        }
                        className="cursor-pointer gap-2"
                      >
                        <span className="grid size-4 place-items-center">
                          {selected ? <Check className="size-4" /> : null}
                        </span>
                        <UserAvatar
                          name={creatorName}
                          avatar={creator.avatar}
                          className="size-7"
                          fallbackClassName="text-xs"
                        />
                        <span className="min-w-0 flex-1 truncate">{creatorName}</span>
                      </CommandItem>
                    )
                  })}
                </CommandGroup>
              </CommandList>
              {creatorFilterIds.length ? (
                <div className="border-t p-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="w-full justify-start"
                    onClick={() => onCreatorFilterChange([])}
                  >
                    <X />
                    {t('contentList.clearFilter')}
                  </Button>
                </div>
              ) : null}
            </Command>
          </HoverCardContent>
        </HoverCard>
      ),
      cell: ({ row }) => {
        const creatorId = row.getValue('createdBy')
        if (typeof creatorId !== 'string') {
          return <span className="ml-2 text-muted-foreground">-</span>
        }

        const creator = creatorsById.get(creatorId)
        const creatorName = creator?.name?.trim() || creator?.user || t('common.unknownUser')

        return (
          <span className="ml-2 flex items-center gap-2">
            <UserAvatar
              name={creatorName}
              avatar={creator?.avatar}
              className="size-6"
              fallbackClassName="text-xs"
            />
            <span>{creatorName}</span>
          </span>
        )
      },
    },
    ...(showVariantCount
      ? [
          {
            accessorKey: '_variantCount',
            header: () => <span className="ml-2">{t('contentList.variants')}</span>,
            cell: ({ row }) => (
              <span className="ml-2">{Number(row.getValue('_variantCount') ?? 0)}</span>
            ),
          } satisfies ColumnDef<object>,
        ]
      : []),
    {
      id: 'actions',
      cell: ({ row }) => {
        const id = row.getValue('_id') as string
        const isDuplicating = duplicatingItemId === id
        const item = row.original as Record<string, unknown>
        const createdBy = item.createdBy
        const creatorId =
          typeof createdBy === 'string'
            ? createdBy
            : createdBy &&
                typeof createdBy === 'object' &&
                typeof (createdBy as { _id?: unknown })._id === 'string'
              ? (createdBy as { _id: string })._id
              : null
        const ownsItem = creatorId === currentUserId
        const hasOwnPermission = hasPermissions([`content.${contentType}.own` as Permission])
        const canReadAny = hasPermissions([`content.${contentType}.readAny` as Permission])
        const canUpdate =
          hasPermissions([`content.${contentType}.updateAny` as Permission]) ||
          (ownsItem && hasOwnPermission)
        const canDelete =
          hasPermissions([`content.${contentType}.deleteAny` as Permission]) ||
          (ownsItem && hasOwnPermission)
        const canDuplicate = hasOwnPermission && (ownsItem || canReadAny)
        const hasActions = isTrash ? canUpdate || canDelete : canUpdate || canDelete || canDuplicate

        return (
          <>
            <DropdownMenu>
              {hasActions && <RowActionsTrigger />}
              <DropdownMenuContent align="end">
                {isTrash && canUpdate && (
                  <DropdownMenuItem onClick={() => setRestoreItem(item)}>
                    <RotateCcw />
                    {t('common.restore')}
                  </DropdownMenuItem>
                )}
                {isTrash && canDelete && (
                  <DropdownMenuItem
                    onClick={() => setPermanentDeleteItem({ _id: id })}
                    className="text-destructive"
                  >
                    <Trash className="text-destructive" />
                    {t('contentList.deletePermanently')}
                  </DropdownMenuItem>
                )}
                {!isTrash && canDelete && (
                  <DropdownMenuItem
                    onClick={() => setDeleteItem({ _id: id })}
                    className="text-destructive"
                  >
                    <Trash className="text-destructive" />
                    {t('contentList.moveToTrash')}
                  </DropdownMenuItem>
                )}
                {!isTrash && canDuplicate && (
                  <DropdownMenuItem disabled={isDuplicating} onClick={() => onDuplicateItem(item)}>
                    <Copy />
                    {isDuplicating ? t('contentList.duplicating') : t('common.duplicate')}
                  </DropdownMenuItem>
                )}
                {!isTrash && canUpdate && (
                  <DropdownMenuItem asChild>
                    <ManagerLink
                      href={`/${contentType}/${id}`}
                      className="flex w-full items-center gap-2"
                    >
                      <Edit />
                      {t('common.edit')}
                    </ManagerLink>
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )
      },
    },
  ]
}
