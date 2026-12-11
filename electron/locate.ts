import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { tr } from './i18n'
import type { Tool } from './tools'

/**
 * Buscar un archivo sin saber dónde está, como el `locate` de demon-gpt:
 * por nombre, extensión, tamaño o fecha, empezando por las carpetas del usuario.
 */

const SKIP = new Set([
  'node_modules', '.git', 'AppData', 'Windows', 'Program Files', 'Program Files (x86)',
  '$Recycle.Bin', 'System Volume Information', 'dist', 'dist-electron', 'release',
  '.cache', '.npm', '.pnpm-store', '.venv', 'venv', '__pycache__', 'target',
])

const MAX_VISITED = 120_000
const MAX_DEPTH = 10

interface Options {
  needle: string
  ext: string
  minSize: number
  maxSize: number
  after: number
  before: number
  limit: number
  roots: string[]
}

export function defaultRoots(workspace: string): string[] {
  const home = os.homedir()
  const candidates = [
    workspace,
    path.join(home, 'Desktop'),
    path.join(home, 'Documents'),
    path.join(home, 'Downloads'),
    path.join(home, 'Pictures'),
    path.join(home, 'Videos'),
    path.join(home, 'Music'),
  ]
  return [...new Set(candidates)].filter(dir => {
    try {
      return fs.statSync(dir).isDirectory()
    } catch {
      return false
    }
  })
}

export function findFiles(options: Options): Array<{ file: string; size: number; modified: string }> {
  const found: Array<{ file: string; size: number; modified: string }> = []
  let visited = 0
  const needle = options.needle.toLowerCase()
  const ext = options.ext.toLowerCase().replace(/^\./, '')

  const stack: Array<{ dir: string; depth: number }> = options.roots.map(dir => ({ dir, depth: 0 }))
  while (stack.length > 0 && found.length < options.limit && visited < MAX_VISITED) {
    const { dir, depth } = stack.pop()!
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') && entry.name !== '.env') continue
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (depth < MAX_DEPTH && !SKIP.has(entry.name)) stack.push({ dir: full, depth: depth + 1 })
        continue
      }
      visited += 1
      if (needle && !entry.name.toLowerCase().includes(needle)) continue
      if (ext) {
        const parts = entry.name.toLowerCase().split('.')
        if (parts.length < 2 || parts[parts.length - 1] !== ext) continue
      }
      let stat: fs.Stats
      try {
        stat = fs.statSync(full)
      } catch {
        continue
      }
      if (options.minSize > 0 && stat.size < options.minSize) continue
      if (options.maxSize > 0 && stat.size > options.maxSize) continue
      if (options.after > 0 && stat.mtimeMs < options.after) continue
      if (options.before > 0 && stat.mtimeMs > options.before) continue
      found.push({ file: full, size: stat.size, modified: stat.mtime.toISOString().slice(0, 19).replace('T', ' ') })
      if (found.length >= options.limit) break
    }
  }
  return found.sort((a, b) => b.modified.localeCompare(a.modified))
}

function size(text: string): number {
  const match = /^(\d+(?:\.\d+)?)\s*(b|kb|mb|gb)?$/i.exec(text.trim())
  if (!match) return 0
  const value = Number(match[1])
  const unit = (match[2] ?? 'b').toLowerCase()
  return Math.round(value * (unit === 'gb' ? 1024 ** 3 : unit === 'mb' ? 1024 ** 2 : unit === 'kb' ? 1024 : 1))
}

export const findFile: Tool = {
  kind: 'read',
  schema: {
    name: 'find_file',
    description:
      'Find a file on this PC when you do not know its folder: by name fragment, extension, size or modified date. ' +
      'Searches the workspace, Desktop, Documents, Downloads, Pictures, Videos and Music. ' +
      'Use it before asking the user where something is.',
    input_schema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Fragment of the file name, e.g. "factura" or "setup". Optional.' },
        ext: { type: 'string', description: 'Extension without the dot, e.g. "pdf" or "exe". Optional.' },
        min_size: { type: 'string', description: 'Minimum size, e.g. "10mb". Optional.' },
        max_size: { type: 'string', description: 'Maximum size, e.g. "2gb". Optional.' },
        modified_after: { type: 'string', description: 'Only files modified after this date, YYYY-MM-DD. Optional.' },
        modified_before: { type: 'string', description: 'Only files modified before this date, YYYY-MM-DD. Optional.' },
        folder: { type: 'string', description: 'Search only inside this folder. Optional.' },
        limit: { type: 'number', description: 'How many results, up to 100. Defaults to 40.' },
      },
    },
  },
  paths: () => [],
  async run(input, ctx) {
    const needle = String(input.name ?? '').trim()
    const ext = String(input.ext ?? '').trim()
    const folder = String(input.folder ?? '').trim()
    const limit = Math.min(100, Math.max(1, Number(input.limit) || 40))
    if (!needle && !ext && !input.min_size && !input.max_size && !input.modified_after && !input.modified_before) {
      return { text: tr('Dime al menos el nombre, la extensión, el tamaño o una fecha.', 'Give at least a name, an extension, a size or a date.'), isError: true }
    }
    const roots = folder ? [path.resolve(ctx.workspace, folder)] : defaultRoots(ctx.workspace)
    const after = String(input.modified_after ?? '').trim()
    const before = String(input.modified_before ?? '').trim()
    const results = findFiles({
      needle,
      ext,
      minSize: size(String(input.min_size ?? '')),
      maxSize: size(String(input.max_size ?? '')),
      after: after ? Date.parse(after) : 0,
      before: before ? Date.parse(before) + 86_400_000 : 0,
      limit,
      roots,
    })
    if (results.length === 0) {
      return { text: tr(`Nada con esos filtros en ${roots.join(', ')}.`, `Nothing matching those filters in ${roots.join(', ')}.`) }
    }
    const lines = results.map(item => `${item.file}  (${(item.size / 1024).toFixed(0)} KB, ${item.modified})`)
    return { text: tr(`${results.length} archivo(s):\n`, `${results.length} file(s):\n`) + lines.join('\n') }
  },
}
