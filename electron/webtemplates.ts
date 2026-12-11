import fs from 'node:fs'
import path from 'node:path'
import { tr } from './i18n'
import type { Tool } from './tools'
import { webReposRoot } from './webrepos'

/**
 * Full static templates (StartBootstrap, TailAdmin and any other ready-to-serve
 * site under web-repos). For a weak local model the biggest quality jump is to
 * adapt a real, finished template instead of generating one from scratch:
 * list_templates shows the complete pages available, use_template copies one into
 * the workspace so the model only changes words, colors and images.
 */
const SKIP = new Set(['node_modules', '.git', '.github', 'coverage', '.cache'])
const MAX_DEPTH = 5
const MAX_COPY_FILES = 4_000

interface Template {
  repo: string
  /** Directory that holds the servable index.html. */
  dir: string
  /** index.html relative to web-repos root, used as the id. */
  id: string
  title: string
}

let cache: Template[] | null = null

function titleOf(indexFile: string): string {
  try {
    const head = fs.readFileSync(indexFile, 'utf8').slice(0, 4000)
    const match = head.match(/<title[^>]*>([^<]+)<\/title>/i)
    if (match && match[1]) return match[1].trim().replace(/\s+/g, ' ').slice(0, 80)
  } catch {
    /* ignore */
  }
  return ''
}

/** A real page has <html> and enough body to be worth adapting. */
function isFullPage(indexFile: string): boolean {
  try {
    const text = fs.readFileSync(indexFile, 'utf8')
    return /<html[\s>]/i.test(text) && /<body[\s>]/i.test(text) && text.length > 1200
  } catch {
    return false
  }
}

function walk(dir: string, repo: string, depth: number, out: Template[]): void {
  if (depth > MAX_DEPTH || out.length > 500) return
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  const indexHere = entries.find(e => e.isFile() && e.name.toLowerCase() === 'index.html')
  if (indexHere) {
    const indexFile = path.join(dir, indexHere.name)
    if (isFullPage(indexFile)) {
      out.push({ repo, dir, id: path.relative(webReposRoot(), indexFile), title: titleOf(indexFile) || repo })
      return // one template per directory; do not descend further here
    }
  }
  for (const entry of entries) {
    if (entry.isDirectory() && !SKIP.has(entry.name)) walk(path.join(dir, entry.name), repo, depth + 1, out)
  }
}

function load(): Template[] {
  if (cache) return cache
  const root = webReposRoot()
  const found: Template[] = []
  let repos: string[] = []
  try {
    repos = fs.readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name)
  } catch {
    repos = []
  }
  for (const repo of repos) walk(path.join(root, repo), repo, 0, found)
  // Full-site templates (folders named tpl-*) go first.
  found.sort((a, b) => Number(b.repo.startsWith('tpl-')) - Number(a.repo.startsWith('tpl-')) || a.repo.localeCompare(b.repo))
  cache = found
  return found
}

export function resetTemplates(): void {
  cache = null
}

function pick(templates: Template[], ask: string): Template | undefined {
  const q = ask.trim().toLowerCase()
  if (!q) return undefined
  const asNumber = Number(q)
  if (Number.isInteger(asNumber) && asNumber >= 1 && asNumber <= templates.length) return templates[asNumber - 1]
  return templates.find(t => t.id.toLowerCase() === q)
    ?? templates.find(t => t.repo.toLowerCase() === q)
    ?? templates.find(t => t.id.toLowerCase().includes(q) || t.repo.toLowerCase().includes(q) || t.title.toLowerCase().includes(q))
}

function copyDir(from: string, to: string, counter: { n: number }): void {
  if (counter.n > MAX_COPY_FILES) throw new Error('template too large')
  fs.mkdirSync(to, { recursive: true })
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue
    const src = path.join(from, entry.name)
    const dst = path.join(to, entry.name)
    if (entry.isDirectory()) {
      copyDir(src, dst, counter)
    } else if (entry.isFile()) {
      counter.n++
      if (counter.n > MAX_COPY_FILES) throw new Error('template too large')
      fs.copyFileSync(src, dst)
    }
  }
}

export const listTemplates: Tool = {
  kind: 'control',
  schema: {
    name: 'list_templates',
    description:
      'List the complete, ready-to-serve website templates on disk (full pages with header, sections and styles, not single components). ' +
      'Use this when the user wants a finished, professional-looking site fast: pick one with use_template and then just change the words, colors and images. ' +
      'Returns a numbered list with each template id and title.',
    input_schema: { type: 'object', properties: {} },
  },
  paths: () => [],
  async run() {
    const templates = load()
    if (templates.length === 0) {
      return {
        text: tr(
          `No hay plantillas completas en ${webReposRoot()}. Ejecuta scripts/bajar-webs.ps1 para descargarlas.`,
          `No full templates at ${webReposRoot()}. Run scripts/bajar-webs.ps1 to download them.`,
        ),
        isError: true,
      }
    }
    const lines = templates.map((t, i) => `${i + 1}. ${t.title}  —  id: ${t.id}`)
    return {
      text: tr(
        'Plantillas completas disponibles. Copia una con use_template (por número o id) y adapta textos, colores e imágenes. No la entregues con solo el nombre cambiado.\n\n' + lines.join('\n'),
        'Full templates available. Copy one with use_template (by number or id) and adapt words, colors and images. Do not ship it with only the name changed.\n\n' + lines.join('\n'),
      ),
    }
  },
}

export const useTemplate: Tool = {
  kind: 'write',
  schema: {
    name: 'use_template',
    description:
      'Copy a complete website template from disk into the workspace so you can adapt it. ' +
      'Give the template number or id from list_templates. This writes a real, finished site (HTML, CSS, JS, assets). ' +
      'After copying, serve it with a local server and open it, then change texts, colors and images with edit_file. Do not rewrite it from scratch.',
    input_schema: {
      type: 'object',
      properties: {
        template: { type: 'string', description: 'Template number (e.g. "2") or id from list_templates.' },
        output: { type: 'string', description: 'Destination folder inside the workspace. Defaults to the workspace root.' },
      },
      required: ['template'],
    },
  },
  paths: (input, ws) => [path.resolve(ws, String(input.output ?? '.'))],
  async run(input, ctx) {
    const templates = load()
    if (templates.length === 0) {
      return { text: tr(`No hay plantillas en ${webReposRoot()}.`, `No templates at ${webReposRoot()}.`), isError: true }
    }
    const chosen = pick(templates, String(input.template ?? ''))
    if (!chosen) {
      return {
        text: tr(
          `No encuentro la plantilla "${String(input.template ?? '')}". Llama a list_templates y usa el número o el id exacto.`,
          `Template "${String(input.template ?? '')}" not found. Call list_templates and use the number or exact id.`,
        ),
        isError: true,
      }
    }
    const outDir = path.resolve(ctx.workspace, String(input.output ?? '.').trim() || '.')
    try {
      copyDir(chosen.dir, outDir, { n: 0 })
    } catch (error) {
      return { text: tr(`No se pudo copiar la plantilla: ${(error as Error).message}`, `Could not copy the template: ${(error as Error).message}`), isError: true }
    }
    const indexOut = path.join(outDir, 'index.html')
    return {
      text: tr(
        `Plantilla "${chosen.title}" copiada en ${outDir}. Es un sitio completo y real. ` +
        `Sírvela con un servidor local (por ejemplo npx --yes http-server "${outDir}" -p 8080 -c-1) y ábrela con open_in_browser en http://localhost:8080. ` +
        `Luego cambia los textos, colores e imágenes con edit_file sobre ${indexOut} y sus archivos CSS. No la reescribas desde cero.`,
        `Template "${chosen.title}" copied to ${outDir}. It is a complete, real site. ` +
        `Serve it with a local server (e.g. npx --yes http-server "${outDir}" -p 8080 -c-1) and open it with open_in_browser at http://localhost:8080. ` +
        `Then change the words, colors and images with edit_file on ${indexOut} and its CSS files. Do not rewrite it from scratch.`,
      ),
    }
  },
}
