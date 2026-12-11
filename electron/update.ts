import { app } from 'electron'
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { APP_ROOT, RESOURCES } from './paths'

const REPO = 'tokkyoleaks/Abyss-Code-Project'

export interface UpdateStatus {
  behind: boolean
  local: string
  remote: string
  message: string
}

/**
 * Commit the installer was built from. Installed copies have no .git, so the
 * publish script leaves this file next to the resources and it is what
 * "Check Update" compares against.
 */
function builtSha(): string {
  try {
    // PowerShell writes build.json as UTF-8 with a BOM; strip it or JSON.parse throws
    // and Check Update would always report "up to date" on an installed copy.
    const raw = fs.readFileSync(path.join(RESOURCES, 'build.json'), 'utf8').replace(/^\uFEFF/, '')
    const data = JSON.parse(raw) as { commit?: string }
    return (data.commit ?? '').trim()
  } catch {
    return ''
  }
}

function localSha(): string {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: APP_ROOT, encoding: 'utf8', windowsHide: true }).trim()
  } catch {
    return builtSha()
  }
}

export async function checkForUpdate(): Promise<UpdateStatus> {
  const res = await fetch(`https://api.github.com/repos/${REPO}/commits/main`, {
    headers: { 'User-Agent': 'AbyssCode', Accept: 'application/vnd.github+json' },
  })
  if (!res.ok) throw new Error(`GitHub respondió ${res.status}`)
  const data = await res.json() as { sha?: string; commit?: { message?: string } }
  const remote = data.sha ?? ''
  const local = localSha()
  return {
    behind: remote.length > 0 && local.length > 0 && remote !== local,
    local: local.slice(0, 7),
    remote: remote.slice(0, 7),
    message: (data.commit?.message ?? '').split('\n')[0] ?? '',
  }
}

async function downloadInstaller(): Promise<string> {
  const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
    headers: { 'User-Agent': 'AbyssCode', Accept: 'application/vnd.github+json' },
  })
  if (!res.ok) throw new Error(`GitHub respondió ${res.status}`)
  const data = await res.json() as { assets?: { name: string; browser_download_url: string }[] }
  const asset = data.assets?.find(item => item.name.endsWith('.exe'))
  if (!asset) throw new Error('La release no tiene instalador.')
  const file = await fetch(asset.browser_download_url, { headers: { 'User-Agent': 'AbyssCode' } })
  if (!file.ok) throw new Error(`No se pudo bajar el instalador (${file.status}).`)
  const dest = path.join(os.tmpdir(), asset.name)
  fs.writeFileSync(dest, Buffer.from(await file.arrayBuffer()))
  return dest
}

/** Pull the latest push, or download the installer, then close so the new copy can open. */
export async function installUpdate(): Promise<void> {
  if (fs.existsSync(path.join(APP_ROOT, '.git'))) {
    execFileSync('git', ['pull', '--ff-only', 'origin', 'main'], { cwd: APP_ROOT, windowsHide: true })
    app.relaunch()
    app.exit(0)
    return
  }
  const installer = await downloadInstaller()
  spawn(installer, [], { detached: true, stdio: 'ignore' }).unref()
  app.exit(0)
}
