import { watch } from 'node:fs'
import { resolve } from 'node:path'

const rootDir = resolve(import.meta.dir, '..')
const repoRoot = resolve(rootDir, '../..')
const managerDir = resolve(repoRoot, 'manager-react')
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
  const codes = await Promise.all([
    spawn([process.execPath, 'run', 'build:esm'], managerDir).exited,
    spawn([process.execPath, 'run', 'build:css'], managerDir).exited,
  ])
  if (codes.some((code) => code !== 0)) throw new Error('Manager build failed')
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
  building = buildManager()
  await building
  building = undefined
  if (pending) {
    pending = false
    rebuild()
  }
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
