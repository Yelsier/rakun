'use client'

import { ManagerPage, FormActions } from '@/components/manager-page'

import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'

import type { ManagerRoleRecord } from './columns'
import { PermissionsEditor } from './permissions-editor'

import Loading from '@/components/loading'
import { PageState } from '@/components/page-state'

import { useManagerMutation, useManagerQuery } from '@/client/react'
import { useManagerNavigation } from '@/state/navigation'
import { Button } from '@/components/ui/button'
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { useTranslations } from '@/i18n'

const formSchema = z.object({
  name: z.string().min(2, {
    message: 'Name must be at least 2 characters.',
  }),
  permissions: z.array(z.string()).optional(),
  _type: z.literal('ManagerRole'),
})

export const EditRole = ({ defaultValues }: { defaultValues?: ManagerRoleRecord }) => {
  const t = useTranslations()
  const permissionsQuery = useManagerQuery({
    name: 'manager.permissions',
    input: undefined,
  })
  const createMutation = useManagerMutation('manager.create')
  const updateMutation = useManagerMutation('manager.update')
  const navigation = useManagerNavigation()
  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: defaultValues?.name || '',
      permissions: defaultValues?.permissions || [],
      _type: 'ManagerRole',
    },
  })

  const onSubmit = async (values: z.infer<typeof formSchema>) => {
    try {
      if (defaultValues?._id) {
        await updateMutation.mutateAsync({
          contentType: 'ManagerRole',
          id: defaultValues._id,
          data: values,
        })
        toast.success(t('settings.roles.updated'))
      } else {
        const result = await createMutation.mutateAsync({
          contentType: 'ManagerRole',
          data: values,
        })
        const id =
          typeof result === 'object' && result && '_id' in result ? String(result._id) : undefined
        toast.success(t('settings.roles.created'))
        if (id) {
          navigation.pushPath?.(`/settings/user-roles/${id}`)
        }
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('settings.roles.saveError'))
    }
  }

  return (
    <ManagerPage variant="form">
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-6">
          <FormActions
            title={t('settings.userRoles')}
            actions={
              <Button type="submit" loading={createMutation.isPending || updateMutation.isPending}>
                {t('common.save')}
              </Button>
            }
          />
          <div className="space-y-8">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('fields.name')}</FormLabel>
                  <FormControl>
                    <Input
                      autoComplete="off"
                      placeholder={t('settings.roles.namePlaceholder')}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="permissions"
              render={({ field }) => (
                <FormItem className="space-y-4">
                  <h2 className="manager-section-title">{t('settings.roles.permissions')}</h2>
                  {permissionsQuery.isPending ? (
                    <Loading compact />
                  ) : permissionsQuery.isError ? (
                    <PageState
                      variant="error"
                      actions={
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => void permissionsQuery.refetch()}
                        >
                          {t('common.retry')}
                        </Button>
                      }
                    >
                      {t('settings.roles.loadError')}
                    </PageState>
                  ) : (
                    <PermissionsEditor
                      permissions={permissionsQuery.data ?? []}
                      value={field.value ?? []}
                      onChange={field.onChange}
                    />
                  )}
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
        </form>
      </Form>
    </ManagerPage>
  )
}
