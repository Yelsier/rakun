const token = process.env.RAKUN_TASK_TOKEN?.trim()
if (!token) throw new Error('RAKUN_TASK_TOKEN is required')

const health = process.argv.includes('--health')
const response = await fetch(process.env.RAKUN_TASK_URL ?? 'http://127.0.0.1:3000/api/tasks', {
  method: health ? 'GET' : 'POST',
  headers: { Authorization: `Bearer ${token}` },
  signal: AbortSignal.timeout(25_000),
})
console.log(await response.text())
if (!response.ok) process.exitCode = 1

export {}
