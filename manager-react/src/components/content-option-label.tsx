import { Image } from '@rakun-kit/react'
import { ImageOff } from 'lucide-react'
import { useState } from 'react'

import type { ContentOption } from '@/hooks/use-content-options'

export const ContentOptionLabel = ({
  option,
  label,
  hasThumbnail = option?.image !== undefined,
  compact = false,
}: {
  option?: ContentOption
  label?: string
  hasThumbnail?: boolean
  compact?: boolean
}) => {
  const image = option?.image
  const [failedUrl, setFailedUrl] = useState<string>()
  return (
    <span className="flex min-w-0 items-center gap-2">
      {hasThumbnail && (
        <span
          aria-hidden="true"
          className={`flex shrink-0 items-center justify-center overflow-hidden rounded bg-muted text-muted-foreground ${compact ? 'size-5' : 'size-8'}`}
        >
          {image?.url && image.url !== failedUrl ? (
            <Image
              image={image}
              alt=""
              sizes={compact ? '20px' : '32px'}
              className="size-full object-cover"
              onError={() => setFailedUrl(image.url)}
            />
          ) : (
            <ImageOff className="size-4" />
          )}
        </span>
      )}
      <span className="truncate">{option?.label ?? label}</span>
    </span>
  )
}
