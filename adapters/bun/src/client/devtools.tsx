import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { RakunDevToolbar } from '@rakun-kit/react/devtools'

import type { RakunBunDevtoolsPayload } from '../types'
import { instrumentRakunBunModuleRoots } from './module-instrumentation'

const UPDATE_EVENT = 'rakun:devtools:update'
const ROOT_ID = 'rakun-devtools-root'

let root: Root | undefined

const getContainer = (): HTMLElement => {
  const existing = document.querySelector<HTMLElement>(`#${ROOT_ID}`)
  if (existing) return existing

  const container = document.createElement('div')
  container.id = ROOT_ID
  document.body.append(container)
  return container
}

const updateDevtools = (payload?: RakunBunDevtoolsPayload): void => {
  if (!payload) {
    root?.unmount()
    root = undefined
    document.querySelector(`#${ROOT_ID}`)?.remove()
    return
  }

  instrumentRakunBunModuleRoots(payload.modules, document.querySelector('#rakun-root') ?? document)
  root ??= createRoot(getContainer())
  root.render(
    createElement(RakunDevToolbar, {
      key: payload.path,
      modules: payload.modules,
      renderMode: payload.renderMode,
      language: payload.language,
      documentType: payload.documentType,
      documentId: payload.documentId,
      editHref: payload.editHref,
      onRefresh: () =>
        new Promise<void>((resolve, reject) => {
          dispatchEvent(new CustomEvent('rakun:devtools:refresh', { detail: { resolve, reject } }))
        }),
    })
  )
}

addEventListener(UPDATE_EVENT, (event) => {
  updateDevtools((event as CustomEvent<RakunBunDevtoolsPayload | undefined>).detail)
})

const initial = document.querySelector<HTMLScriptElement>('script[data-rakun-devtools]')
if (initial?.textContent) {
  updateDevtools(JSON.parse(initial.textContent) as RakunBunDevtoolsPayload)
}
