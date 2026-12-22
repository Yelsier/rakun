import { useEffect, type ComponentType } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { PageInfoProvider } from '@rakun-kit/react'
import { registerRakunPreviewModule } from '@rakun-kit/react/preview'

import { RakunPathnameProvider } from '../browser'
import { registerRakunClientRoot } from './events'

type PagePayload = {
  info?: Record<string, unknown>
  literals?: Record<string, string>
  modules: Record<string, unknown>[]
}

const pagePayloads = new WeakMap<HTMLScriptElement, PagePayload>()

const getPagePayload = (): PagePayload | undefined => {
  const script = document.querySelector<HTMLScriptElement>('#rakun-root script[data-rakun-page]')
  if (!script?.textContent) return undefined
  let payload = pagePayloads.get(script)
  if (!payload) {
    payload = JSON.parse(script.textContent) as PagePayload
    pagePayloads.set(script, payload)
  }
  return payload
}

export const hydrateRakunModule = (
  name: string,
  Component: ComponentType<Record<string, unknown>>
): void => {
  const page = getPagePayload()
  if (!page) return
  const { info, literals } = page
  for (const element of document.querySelectorAll<HTMLElement>('[data-rakun-client]')) {
    if (
      element.dataset.rakunClient !== name ||
      element.dataset.rakunHydrated === 'true' ||
      element.dataset.rakunClientIndex === undefined
    ) {
      continue
    }

    const props = page.modules[Number(element.dataset.rakunClientIndex)]
    if (!props) continue
    element.dataset.rakunHydrated = 'true'
    function HydratedModule({ value }: { value: Record<string, unknown> }) {
      useEffect(() => {
        const entryType = element.dataset.rakunEntryType
        const moduleIndex = Number(element.dataset.rakunModuleIndex)
        const index = Number(element.dataset.rakunIndex)
        if (
          (entryType !== 'content' && entryType !== 'template') ||
          !Number.isSafeInteger(moduleIndex) ||
          !Number.isSafeInteger(index)
        )
          return
        return registerRakunPreviewModule(
          { entryType, moduleIndex, moduleType: name, index },
          props,
          (next) => root.render(<HydratedModule value={next} />)
        )
      }, [])
      return (
        <RakunPathnameProvider pathname={window.location.pathname}>
          <PageInfoProvider value={info} literals={literals} serialize={false}>
            <Component {...value} />
          </PageInfoProvider>
        </RakunPathnameProvider>
      )
    }
    const root = hydrateRoot(element, <HydratedModule value={props} />, {
      identifierPrefix: element.dataset.rakunIdentifierPrefix,
    })
    registerRakunClientRoot(root)
  }
}
