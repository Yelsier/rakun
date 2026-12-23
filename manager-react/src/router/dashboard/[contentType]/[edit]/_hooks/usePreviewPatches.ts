import { useCallback, useEffect, useRef } from 'react'
import type { RefObject } from 'react'
import type { RakunPreviewPatchMessage } from '@rakun-kit/react/preview'
import type { EncodedContentType } from '@rakun-kit/core/client'

import { buildPreviewPatches, type PreviewWorkingSnapshot } from './preview-patches'

export const usePreviewPatches = (
  frame: RefObject<HTMLIFrameElement | null>,
  schema?: EncodedContentType
) => {
  const baseline = useRef<PreviewWorkingSnapshot | null>(null)
  const pendingRender = useRef<{ token: string; snapshot: PreviewWorkingSnapshot } | null>(null)
  const href = useRef<string | null>(null)
  const supportsValues = useRef(false)
  const pendingPatch = useRef<{
    requestId: number
    snapshot: PreviewWorkingSnapshot
    finish: (applied: boolean) => void
  } | null>(null)

  const invalidate = useCallback(() => {
    pendingPatch.current?.finish(false)
    baseline.current = null
    pendingRender.current = null
    href.current = null
    supportsValues.current = false
  }, [])

  useEffect(() => invalidate, [invalidate])

  const expectRender = useCallback(
    (token: string, snapshot: PreviewWorkingSnapshot) => {
      invalidate()
      pendingRender.current = { token, snapshot }
    },
    [invalidate]
  )

  // The caller has already checked the frame's origin and source.
  const receive = useCallback(
    (message: Record<string, unknown>, tokenParam: string) => {
      if (message.type === 'rakun:preview:patch-result') {
        const pending = pendingPatch.current
        if (pending && message.requestId === pending.requestId) {
          if (message.applied === true) baseline.current = pending.snapshot
          pending.finish(message.applied === true)
        }
        return
      }
      if (message.type !== 'rakun:preview:ready') return
      const render = pendingRender.current
      if (!render) {
        invalidate()
        return
      }
      if (
        typeof message.href !== 'string' ||
        !Array.isArray(message.capabilities) ||
        !message.capabilities.includes('text-patches')
      )
        return
      try {
        if (new URL(message.href).searchParams.get(tokenParam) !== render.token) return
      } catch {
        return
      }
      baseline.current = render.snapshot
      pendingRender.current = null
      href.current = message.href
      supportsValues.current = message.capabilities.includes('value-patches')
    },
    [invalidate]
  )

  const tryPatch = useCallback(
    async (snapshot: PreviewWorkingSnapshot, requestId: number) => {
      // Superseded acknowledgements must never replace a newer baseline.
      if (pendingPatch.current) {
        baseline.current = null
        pendingPatch.current.finish(false)
      }
      const before = baseline.current
      const frameWindow = frame.current?.contentWindow
      if (!before || !href.current || !frameWindow) return false
      const patches = buildPreviewPatches(before, snapshot, schema)
      if (!patches) return false
      if (!supportsValues.current && patches.some((patch) => patch.kind === 'value')) return false
      if (!patches.length) {
        baseline.current = snapshot
        return true
      }

      return await new Promise<boolean>((resolve) => {
        const timeout = window.setTimeout(() => {
          // A missing acknowledgement leaves the frame's actual state unknown.
          baseline.current = null
          finish(false)
        }, 150)
        const finish = (applied: boolean) => {
          window.clearTimeout(timeout)
          pendingPatch.current = null
          resolve(applied)
        }
        pendingPatch.current = { requestId, snapshot, finish }
        frameWindow.postMessage(
          {
            type: 'rakun:preview:patch',
            requestId,
            href: href.current!,
            patches,
          } satisfies RakunPreviewPatchMessage,
          new URL(href.current!).origin
        )
      })
    },
    [frame, schema]
  )

  return { invalidate, expectRender, receive, tryPatch }
}
