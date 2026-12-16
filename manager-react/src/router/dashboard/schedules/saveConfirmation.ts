import { instanceofAppErrorShape } from '@rakun-kit/core/client'
import { confirm } from '@/components/confirm'
import type { useTranslations } from '@/i18n'

/** Ask only after core detects a pending schedule, including one created concurrently. */
export async function withScheduleConfirmation<T>(
  save: (decision?: 'keep' | 'cancel') => Promise<T>,
  t: ReturnType<typeof useTranslations>
): Promise<{ saved: true; value: T } | { saved: false }> {
  try {
    return { saved: true, value: await save() }
  } catch (error) {
    const shape = instanceofAppErrorShape(error)
      ? error
      : error &&
          typeof error === 'object' &&
          'appError' in error &&
          instanceofAppErrorShape(error.appError)
        ? error.appError
        : null
    if (shape?.key !== 'CONFLICT' || shape.cause.key !== 'SCHEDULE_CONFIRMATION_REQUIRED')
      throw error
    const decision = await confirm({
      title: t('schedules.saveConfirmation'),
      description: t('schedules.saveConfirmationHint'),
      confirmLabel: t('schedules.keepAndSave'),
      cancelLabel: t('schedules.cancelAndSave'),
    })
    if (decision === 'dismissed') return { saved: false }
    return { saved: true, value: await save(decision === 'confirmed' ? 'keep' : 'cancel') }
  }
}
