import { ensureRakunBootstrap, ensureRakunInitialized } from '@rakun-kit/core'
import type { RakunBootstrapOptions } from '@rakun-kit/core'
import { createExpressPlatform } from './platform'

export type RakunExpressBootstrap = RakunBootstrapOptions | (() => RakunBootstrapOptions)

/** Call before listening when workers must run without waiting for the first HTTP request. */
export const initializeRakunExpress = async (bootstrap?: RakunExpressBootstrap): Promise<void> => {
  if (bootstrap) {
    const options = typeof bootstrap === 'function' ? bootstrap() : bootstrap
    ensureRakunBootstrap({ ...options, platform: options.platform ?? createExpressPlatform() })
  }
  await ensureRakunInitialized()
}

export { shutdownRakun } from '@rakun-kit/core'
