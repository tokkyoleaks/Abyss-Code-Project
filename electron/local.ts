import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { tr } from './i18n'
import { logLine, userPath } from './paths'

/**
 * Local models: GGUF files run by llama.cpp's llama-server on this PC.
 * Layout under %LOCALAPPDATA%\AbyssCode\local (or ABYSS_LOCAL_DIR):
 *   llama\llama-server.exe   llama.cpp build (CUDA)
 *   models\<name>.gguf        each file shows up as model id `local/<name>`
 */
export const LOCAL_PREFIX = 'local/'
const START_TIMEOUT_MS = 300_000

/** Flags saved by "Optimize for your PC", or the ones that fit an 8 GB GPU. */
function launchTune(): { ctx: number; batch: number; cache: string } {
  const fallback = { ctx: 32_768, batch: 2048, cache: 'q8_0' }
  try {
    const raw = JSON.parse(fs.readFileSync(userPath('settings.json'), 'utf8')) as { localTune?: { ctx?: number; batch?: number; cacheType?: string } }
    const tune = raw.localTune
    if (!tune) return fallback
    const ctx = Number(tune.ctx)
    const batch = Number(tune.batch)
    const cache = tune.cacheType === 'q4_0' || tune.cacheType === 'q8_0' ? tune.cacheType : fallback.cache
    if (!Number.isInteger(ctx) || ctx < 4096 || !Number.isInteger(batch) || batch < 256) return fallback
    return { ctx, batch, cache }
  } catch {
    return fallback
  }
}

export function localRoot(): string {
  if (process.env.ABYSS_LOCAL_DIR) return process.env.ABYSS_LOCAL_DIR
  return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'AbyssCode', 'local')
}

const serverExe = () => path.join(localRoot(), 'llama', 'llama-server.exe')
const modelsDir = () => path.join(localRoot(), 'models')

/** Context length the running local server was started with. */
export function contextLimit(): number {
  return launchTune().ctx
}

export function isLocal(model: string): boolean {
  return model.startsWith(LOCAL_PREFIX)
}

/** Model ids of the GGUF files in the models folder; empty when llama-server is missing. */
export function localModels(): string[] {
  if (!fs.existsSync(serverExe())) return []
  try {
    return fs.readdirSync(modelsDir())
      .filter(f => f.toLowerCase().endsWith('.gguf') && !/mmproj|imatrix/i.test(f))
      .map(f => LOCAL_PREFIX + f.slice(0, -'.gguf'.length))
  } catch {
    return []
  }
}

interface Server {
  model: string
  base: string
  key: string
  proc: ChildProcess
  ready: Promise<void>
}

let server: Server | null = null

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as net.AddressInfo
      probe.close(() => resolve(port))
    })
  })
}

function waitReady(base: string, proc: ChildProcess, log: () => string): Promise<void> {
  const deadline = Date.now() + START_TIMEOUT_MS
  return new Promise((resolve, reject) => {
    let done = false
    const fail = (message: string) => {
      if (done) return
      done = true
      reject(new Error(message))
    }
    proc.once('exit', code => {
      const lastLines = log().trim().split('\n').slice(-6).join('\n')
      fail(tr(
        `El modelo local se cerró al cargar (código ${code}).\n${lastLines}`,
        `The local model closed while loading (code ${code}).\n${lastLines}`,
      ))
    })
    proc.once('error', error => fail(error.message))
    const poll = async () => {
      if (done) return
      if (Date.now() > deadline) {
        proc.kill()
        return fail(tr('El modelo local tardó demasiado en cargar.', 'The local model took too long to load.'))
      }
      try {
        const res = await fetch(`${base}/health`, { signal: AbortSignal.timeout(2_000) })
        if (res.ok) {
          done = true
          return resolve()
        }
      } catch {
        // still starting
      }
      setTimeout(poll, 500)
    }
    void poll()
  })
}

/** Start (or reuse) llama-server for `model` and return where to reach it. */
export async function localEndpoint(model: string, signal: AbortSignal): Promise<{ base: string; key: string }> {
  if (!server || server.model !== model || server.proc.exitCode !== null) {
    stopLocal()
    const file = path.join(modelsDir(), `${model.slice(LOCAL_PREFIX.length)}.gguf`)
    if (!fs.existsSync(serverExe()) || !fs.existsSync(file)) {
      throw new Error(tr(
        `No se encuentra el modelo local. Debe estar en ${file} junto a ${serverExe()}.`,
        `The local model was not found. It must be at ${file} next to ${serverExe()}.`,
      ))
    }
    const port = await freePort()
    const key = randomBytes(24).toString('hex')
    const tune = launchTune()
    const proc = spawn(serverExe(), [
      '-m', file,
      '--host', '127.0.0.1',
      '--port', String(port),
      '--api-key', key,
      '--alias', model,
      '-c', String(tune.ctx),
      '-np', '1',
      '-fa', 'on',
      '--cache-type-k', tune.cache,
      '--cache-type-v', tune.cache,
      // Big batches let the GPU process the prompt even for experts kept in RAM;
      // without mmap those experts stay resident instead of being re-read from disk.
      '-b', String(tune.batch),
      '-ub', String(tune.batch),
      '--load-mode', 'none',
    ], { cwd: path.dirname(serverExe()), windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
    let log = ''
    proc.stderr?.on('data', (chunk: Buffer) => { log = (log + chunk.toString()).slice(-8_000) })
    proc.once('exit', code => logLine(`llama-server ${path.basename(file)} terminó (código ${code})`))
    const base = `http://127.0.0.1:${port}`
    const ready = waitReady(base, proc, () => log)
    server = { model, base, key, proc, ready }
    ready.catch(() => { if (server?.proc === proc) server = null })
    logLine(`llama-server ${path.basename(file)} en el puerto ${port}`)
  }
  const current = server!
  // Cancelling stops waiting; the model keeps loading for the next message.
  await Promise.race([
    current.ready,
    new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })),
  ])
  return { base: current.base, key: current.key }
}

export function stopLocal(): void {
  if (server && server.proc.exitCode === null) server.proc.kill()
  server = null
}
