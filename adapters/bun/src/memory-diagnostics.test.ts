import { expect, spyOn, test } from 'bun:test'

import { createRakunBun } from './server'

test('reports named runtime and framework memory diagnostics', async () => {
  const application = createRakunBun({
    manager: false,
    web: {
      getPage: () => ({ layout: [], renderMode: 'dynamic' }),
      getStaticPaths: () => ({ items: [] }),
    },
  })

  const diagnostics = application.getMemoryDiagnostics()

  expect(diagnostics.process.rssBytes).toBeGreaterThan(0)
  expect(diagnostics.process.rssMinusJsHeapBytes).toBeGreaterThanOrEqual(0)
  expect(diagnostics.jsc.heapSizeBytes).toBeGreaterThan(0)
  expect(diagnostics.framework.routes.entries).toBe(0)
  expect(diagnostics.framework.compressedAssets.entries).toBe(0)
  expect(diagnostics.core.authRateLimit.buckets).toBeGreaterThanOrEqual(0)
  expect(Date.parse(diagnostics.timestamp)).not.toBeNaN()

  const log = spyOn(console, 'log').mockImplementation(() => undefined)
  const reporter = application as unknown as { reportMemoryDiagnostics: () => void }
  reporter.reportMemoryDiagnostics()
  const line = String(log.mock.calls[0]?.[0])
  log.mockRestore()

  expect(line).toStartWith('[rakun:memory] RSS ')
  expect(line).toContain(' | JS ')
  expect(line).toContain(' | collab ')
  expect(line).toContain(' | cache ')
  expect(line).toContain(' | live ')

  await application.stop()
})
