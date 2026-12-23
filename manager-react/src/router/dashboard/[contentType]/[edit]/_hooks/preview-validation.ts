import { instanceofAppErrorShape } from '@rakun-kit/core/client'

/** Incomplete working content is expected during automatic preview updates. */
export const shouldDeferPreviewError = (error: unknown, automatic: boolean): boolean => {
  if (!automatic) return false
  const shape = instanceofAppErrorShape(error)
    ? error
    : error &&
        typeof error === 'object' &&
        'appError' in error &&
        instanceofAppErrorShape(error.appError)
      ? error.appError
      : null
  return shape?.key === 'VALIDATION'
}
