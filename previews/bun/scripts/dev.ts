import { watch } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const rootDir = resolve(import.meta.dir, '..')
const repoRoot = resolve(rootDir, '../..')
const managerDir = resolve(repoRoot, 'manager-react')
const managerDist = resolve(managerDir, 'dist')
// Matches the Bun adapter's internal manager build marker.
const managerBuildPending = resolve(managerDist, '.rakun-build-pending')
const children = new Set<ReturnType<typeof Bun.spawn>>()
let stopping = false

const spawn = (cmd: string[], cwd: string) => {
  const child = Bun.spawn(cmd, { cwd, stdin: 'inherit', stdout: 'inherit', stderr: 'inherit' })
  children.add(child)
  void child.exited.then(() => children.delete(child))
  return child
}

const buildManager = async () => {
  console.log('[preview-bun] Building manager JavaScript and CSS')
  await mkdir(managerDist, { recursive: true })
  await writeFile(managerBuildPending, '')
  const codes = await Promise.all([
    spawn([process.execPath, 'run', 'build:esm'], managerDir).exited,
    spawn([process.execPath, 'run', 'build:css'], managerDir).exited,
  ])
  if (codes.some((code) => code !== 0)) throw new Error('Manager build failed')
  // Publish only after TypeScript, import rewriting and CSS have all completed.
  // On failure, keep the marker until a later successful build.
  await rm(managerBuildPending, { force: true })
}

let timer: ReturnType<typeof setTimeout> | undefined
let building: Promise<void> | undefined
let pending = false
const rebuild = () => {
  if (stopping) return
  if (building) {
    pending = true
    return
  }
  building = buildManager()
    .catch((error) => console.error('[preview-bun]', error))
    .finally(() => {
      building = undefined
      if (pending) {
        pending = false
        rebuild()
      }
    })
}

const watcher = watch(resolve(managerDir, 'src'), { recursive: true }, (_event, filename) => {
  if (filename && /(?:\.test\.tsx?$|\.map$)/.test(filename.toString())) return
  clearTimeout(timer)
  timer = setTimeout(rebuild, 150)
})

const stop = () => {
  stopping = true
  watcher.close()
  clearTimeout(timer)
  for (const child of children) child.kill()
}
process.once('SIGINT', stop)
process.once('SIGTERM', stop)

try {
  do {
    pending = false
    building = buildManager()
    await building
    building = undefined
  } while (pending && !stopping)
  if (!stopping) {
    const server = spawn(
      [process.execPath, resolve(repoRoot, 'adapters/bun/src/cli.ts'), 'dev'],
      rootDir
    )
    process.exitCode = await server.exited
  }
} finally {
  stop()
}
