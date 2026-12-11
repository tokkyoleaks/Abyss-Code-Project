import { app, session } from 'electron'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { LocalTune } from '../shared/types'
import { stopLocal } from './local'
import { getSettings, updateSettings } from './settings'

export interface PcInfo {
  ramGb: number
  cpu: string
  vramGb: number | null
  gpu: string | null
}

function gpu(): { name: string; vramGb: number } | null {
  const probe = spawnSync('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'], { encoding: 'utf8', windowsHide: true, timeout: 8_000 })
  if (probe.status !== 0 || !probe.stdout.trim()) return null
  const [name, mem] = probe.stdout.trim().split('\n')[0]!.split(',').map(part => part.trim())
  const mb = Number(mem)
  if (!name || !Number.isFinite(mb)) return null
  return { name, vramGb: Math.round(mb / 1024) }
}

export function detectPc(): PcInfo {
  const card = gpu()
  const cpu = os.cpus()[0]?.model?.trim() || 'CPU'
  return { ramGb: Math.round(os.totalmem() / 1024 ** 3), cpu, vramGb: card?.vramGb ?? null, gpu: card?.name ?? null }
}

/** Flags llama-server can actually keep in this machine's memory. */
export function tuneFor(info: PcInfo): LocalTune {
  const tight = (info.vramGb !== null && info.vramGb <= 8) || info.ramGb <= 18
  const roomy = (info.vramGb ?? 0) >= 16 && info.ramGb >= 32
  const where = [info.gpu ? `${info.gpu} ${info.vramGb} GB` : 'sin GPU NVIDIA', `${info.ramGb} GB RAM`].join(', ')
  if (tight) return { ctx: 16_384, batch: 1024, cacheType: 'q4_0', summary: where }
  if (roomy) return { ctx: 65_536, batch: 4096, cacheType: 'q8_0', summary: where }
  return { ctx: 32_768, batch: 2048, cacheType: 'q8_0', summary: where }
}

export function optimizeForThisPc(): LocalTune {
  const tune = tuneFor(detectPc())
  updateSettings({ localTune: tune })
  // The running server still has the old flags; the next message starts a new one.
  stopLocal()
  return tune
}

function cacheDirs(): string[] {
  const root = app.getPath('userData')
  return ['Cache', 'Code Cache', 'GPUCache', 'DawnGraphiteCache', 'DawnWebGPUCache'].map(name => path.join(root, name))
}

function dirSize(dir: string): number {
  let total = 0
  const stack = [dir]
  while (stack.length) {
    const current = stack.pop()!
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(current, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) stack.push(full)
      else {
        try { total += fs.statSync(full).size } catch { /* a file can vanish mid-walk */ }
      }
    }
  }
  return total
}

export function cacheInfo(): { path: string; bytes: number; tune: LocalTune | null } {
  const bytes = cacheDirs().reduce((sum, dir) => sum + dirSize(dir), 0)
  return { path: app.getPath('userData'), bytes, tune: getSettings().localTune }
}

export async function clearCache(): Promise<{ bytes: number }> {
  const before = cacheDirs().reduce((sum, dir) => sum + dirSize(dir), 0)
  await session.defaultSession.clearCache()
  for (const dir of cacheDirs()) fs.rmSync(dir, { recursive: true, force: true })
  return { bytes: before }
}
