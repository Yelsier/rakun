'use client'

import { ManagerPage, PageHeader } from '@/components/manager-page'

import { Save, Upload } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import Mfa from './mfa/Mfa'
import Sessions from './sessions/Sessions'

import { useManagerClient, useManagerMutation, useManagerQuery } from '@/client/react'
import Loading from '@/components/loading'
import { UserAvatar } from '@/components/user-avatar'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { UpdatePassword } from '@/components/update-password'
import { uploadMediaFile, type MediaRecord } from '@/media'
import { useTranslations } from '@/i18n'
import { useSession } from '@/state/session'

export function ManagerAccountScreen() {
  const t = useTranslations()
  const managerClient = useManagerClient()
  const { user, setUser } = useSession()
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [name, setName] = useState(user.name || '')
  const [username, setUsername] = useState(user.user)
  const [avatarFile, setAvatarFile] = useState<File | null>(null)
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null)
  const accountInfoQuery = useManagerQuery({
    name: 'manager.auth.accountInfo',
    input: undefined,
  })
  const updateAccountMutation = useManagerMutation('manager.auth.updateAccount')

  useEffect(() => {
    setName(user.name || '')
    setUsername(user.user)
  }, [user.name, user.user])

  useEffect(
    () => () => {
      if (avatarPreview) URL.revokeObjectURL(avatarPreview)
    },
    [avatarPreview]
  )

  const avatarMedia = {
    _id: user.avatarId,
    url: user.avatarUrl,
    previewUrl: user.avatarPreviewUrl,
  }
  const previewAvatar = avatarPreview ? { previewUrl: avatarPreview } : avatarMedia

  const handleAvatarFile = (file: File | undefined) => {
    if (!file) return

    if (!file.type.startsWith('image/')) {
      toast.error(t('account.profileImageMustBeImage'))
      return
    }

    setAvatarFile(file)
    setAvatarPreview((previous) => {
      if (previous) URL.revokeObjectURL(previous)
      return URL.createObjectURL(file)
    })
  }

  const saveProfile = async () => {
    try {
      let avatarId = avatarMedia._id

      if (avatarFile) {
        const result = await uploadMediaFile(
          {
            file: avatarFile,
            access: 'public',
            purpose: 'profileAvatar',
            name: `${username.trim() || user.user} avatar`,
            optimizeOptions: {
              format: 'webp',
              quality: 85,
              minBytesToOptimize: 1,
              generatePreview: true,
              previewMaxWidth: 128,
              generateSizes: false,
              responsiveSizes: [],
            },
          },
          managerClient
        )
        avatarId = (result.finalized.media as MediaRecord)._id
      }

      const updated = await updateAccountMutation.mutateAsync({
        name,
        user: username,
        avatarId,
      })

      setUser(updated)
      setAvatarFile(null)
      if (avatarPreview) {
        URL.revokeObjectURL(avatarPreview)
        setAvatarPreview(null)
      }
      toast.success(t('account.updated'))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('account.updateError'))
    }
  }

  if (!accountInfoQuery.data) {
    return <Loading variant="form" />
  }

  return (
    <ManagerPage variant="form">
      <PageHeader title={t('navUser.account')} />
      <Card className="w-full rounded-lg" data-tour="account-profile">
        <CardHeader className="sticky top-0 z-10 flex-row flex-wrap items-center justify-between gap-4 bg-card">
          <h2 className="manager-section-title">{t('account.profile')}</h2>
          <div className="manager-page-actions">
            <UpdatePassword />{' '}
            <Button loading={updateAccountMutation.isPending} onClick={() => void saveProfile()}>
              <Save />
              {t('common.save')}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-5 xl:flex-row xl:flex-wrap">
          <div className="flex items-center gap-4">
            <UserAvatar
              name={name || username}
              email={user.email}
              avatar={previewAvatar}
              className="size-16"
              fallbackClassName="text-xl"
            />
            <div className="flex flex-col   gap-2 ">
              <input
                id="account-avatar"
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(event) => handleAvatarFile(event.target.files?.[0])}
              />
              <Label htmlFor="account-avatar">{t('account.avatar')}</Label>
              <Button type="button" variant="outline" onClick={() => fileInputRef.current?.click()}>
                <Upload />
                {t('account.uploadImage')}
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="account-name">{t('fields.name')}</Label>
            <Input
              id="account-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="account-username">{t('common.username')}</Label>
            <Input
              id="account-username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
            />
          </div>
        </CardContent>
      </Card>
      <Mfa {...accountInfoQuery.data} />
      <Sessions
        current={accountInfoQuery.data.currentSession}
        sessions={accountInfoQuery.data.sessions}
      />
    </ManagerPage>
  )
}
