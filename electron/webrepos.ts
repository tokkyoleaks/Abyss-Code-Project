import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { tr } from './i18n'
import type { Tool } from './tools'

/**
 * Open component libraries kept on disk (HyperUI, Magic UI, shadcn, Flowbite,
 * Float UI, daisyUI, Tremor, and the rest under web-repos). The model searches
 * them and copies real sections instead of inventing a blank page.
 */
const SKIP = new Set(['node_modules', '.git', 'dist', '.next', 'coverage', 'playwright-report'])
const EXT = /\.(html|tsx|jsx|vue)$/i

const WORDS: Record<string, string[]> = {
  fondo: ['background', 'hero', 'gradient'],
  animado: ['animation', 'motion', 'marquee'],
  animacion: ['animation', 'motion'],
  precios: ['pricing', 'price'],
  tienda: ['shop', 'product', 'commerce'],
  formulario: ['form', 'login', 'signup', 'contact'],
  menu: ['nav', 'navbar', 'header'],
  testimonio: ['testimonial', 'review'],
  pie: ['footer'],
  caracteristicas: ['feature', 'features'],
  galeria: ['gallery', 'grid'],
}

interface Entry {
  repo: string
  file: string
  hay: string
}

let index: Entry[] | null = null

export function webReposRoot(): string {
  if (process.env.ABYSS_WEB_REPOS) return process.env.ABYSS_WEB_REPOS
  const base = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
  return path.join(base, 'AbyssCode', 'web-repos')
}

function walk(dir: string, repo: string, out: Entry[]): void {
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (SKIP.has(entry.name)) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, repo, out)
    else if (EXT.test(entry.name) && out.length < 20_000) {
      out.push({ repo, file: full, hay: `${repo} ${full.slice(dir.length)}`.toLowerCase() })
    }
  }
}

function load(): Entry[] {
  if (index) return index
  const root = webReposRoot()
  const found: Entry[] = []
  let repos: string[] = []
  try {
    repos = fs.readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name)
  } catch {
    repos = []
  }
  for (const repo of repos) walk(path.join(root, repo), repo, found)
  index = found
  return found
}

function terms(query: string): string[][] {
  return query.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter(w => w.length > 2)
    .map(word => [word, ...(WORDS[word] ?? [])])
}

function excerpt(file: string): string {
  try {
    const text = fs.readFileSync(file, 'utf8')
    return text.length > 4500 ? `${text.slice(0, 4500)}\n…` : text
  } catch {
    return ''
  }
}

export const findWebRefs: Tool = {
  kind: 'control',
  schema: {
    name: 'find_web_refs',
    description:
      'Search the local web libraries (HyperUI, Magic UI, shadcn, Flowbite, Float UI, daisyUI, Tremor, background snippets and more) ' +
      'for real page sections. Call this when building a website, landing, portfolio or interface. ' +
      'Use pieces from several different repos in the same page. Do not invent a layout from scratch.',
    input_schema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'What the section is, e.g. "pricing dark", "hero animated", "navbar", "footer".' } },
      required: ['query'],
    },
  },
  paths: () => [],
  async run(input) {
    const query = String(input.query ?? '').trim()
    const all = load()
    if (all.length === 0) {
      return {
        text: tr(
          `No hay librerías web en ${webReposRoot()}.`,
          `No web libraries at ${webReposRoot()}.`,
        ),
        isError: true,
      }
    }
    const groups = terms(query)
    const ranked = all.map(entry => {
      let score = 0
      for (const group of groups) {
        if (group.some(term => entry.hay.includes(term))) score += 1
      }
      return { entry, score }
    }).filter(row => row.score > 0).sort((a, b) => b.score - a.score)

    const picked: Entry[] = []
    const seen = new Set<string>()
    for (const row of ranked) {
      if (seen.has(row.entry.repo)) continue
      seen.add(row.entry.repo)
      picked.push(row.entry)
      if (picked.length >= 6) break
    }
    if (picked.length < 4) {
      for (const row of ranked) {
        if (picked.includes(row.entry)) continue
        picked.push(row.entry)
        if (picked.length >= 6) break
      }
    }
    if (picked.length === 0) {
      return { text: tr(`Nada en las librerías web para "${query}".`, `Nothing in the web libraries for "${query}".`) }
    }
    const body = picked.map(entry => {
      const rel = path.relative(webReposRoot(), entry.file)
      return `\n===== ${rel} =====\n${excerpt(entry.file)}`
    }).join('\n')
    return {
      text: tr(
        `Piezas de librerías distintas. Combina varias en la misma página. Adapta los textos. No entregues una página de un solo bloque.\n${body}`,
        `Pieces from different libraries. Combine several in the same page. Adapt the words. Do not ship a one-block page.\n${body}`,
      ),
    }
  },
}
