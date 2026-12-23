export type RakunPreviewValue =
  | string
  | number
  | boolean
  | null
  | RakunPreviewValue[]
  | { [key: string]: RakunPreviewValue }

export type RakunPreviewModuleTarget = {
  entryType: 'content' | 'template'
  moduleIndex: number
  moduleType: string
}

export type RakunPreviewPatch = RakunPreviewModuleTarget & {
  field: string
} & (
    | { kind: 'text' | 'title'; previous: string; value: string }
    | { kind: 'value'; previous: RakunPreviewValue; value: RakunPreviewValue }
  )

export type RakunPreviewTextPatch = Extract<RakunPreviewPatch, { kind: 'text' | 'title' }>

export type RakunPreviewPatchMessage = {
  type: 'rakun:preview:patch'
  requestId: number
  href: string
  patches: RakunPreviewPatch[]
}

export type RakunPreviewModuleRenderer = {
  index: number
  prepare(patches: RakunPreviewPatch[]): (() => void) | null
}

declare global {
  interface Window {
    __RAKUN_PREVIEW_RENDERERS__?: Map<string, Set<RakunPreviewModuleRenderer>>
  }
}
