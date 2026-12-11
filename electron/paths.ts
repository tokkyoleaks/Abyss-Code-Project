import { app } from 'electron'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const isDev = !app.isPackaged

/** dist-electron/ at runtime. */
export const MAIN_DIR = path.dirname(fileURLToPath(import.meta.url))
export const APP_ROOT = path.join(MAIN_DIR, '..')

/**
 * Bundled files that stay editable after install (button prompt, built-in
 * plugins, window icons): `resources/` in the project while developing,
 * `<install dir>/resources/` once packaged (electron-builder extraResources).
 */
export const RESOURCES = isDev ? path.join(APP_ROOT, 'resources') : process.resourcesPath

export function userPath(...parts: string[]): string {
  return path.join(app.getPath('userData'), ...parts)
}

export function defaultWorkspace(): string {
  return path.join(app.getPath('documents'), 'AbyssCode')
}

export function ensureDir(dir: string): string {
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

/** Write through a temporary file so a crash never leaves half a JSON file behind. */
export function writeFileAtomic(file: string, data: string | Buffer): void {
  ensureDir(path.dirname(file))
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, data)
  fs.renameSync(tmp, file)
}

/** Diagnostics in <userData>/abyss.log, kept under 1 MB. Never log keys or chat content. */
export function logLine(message: string): void {
  try {
    const file = userPath('abyss.log')
    const size = fs.existsSync(file) ? fs.statSync(file).size : 0
    if (size > 1024 * 1024) fs.writeFileSync(file, '')
    fs.appendFileSync(file, `${new Date().toISOString()}  ${message}\n`)
  } catch {
    // diagnostics must never break the app
  }
}

export function expandHome(p: string): string {
  if (p === '~') return os.homedir()
  if (p.startsWith('~/') || p.startsWith('~\\')) return path.join(os.homedir(), p.slice(2))
  return p
}
