import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { tr } from './i18n'
import type { Tool } from './tools'

/**
 * Open component libraries kept on disk (HyperUI, Preline, Flowbite, Meraki UI,
 * TailBlocks, Uiverse, Magic UI, shadcn, Float UI, daisyUI, Tremor, and the rest
 * under web-repos). The model searches them and copies real sections instead of
 * inventing a blank page.
 *
 * The index now reads the CONTENT of each file, not just its name, so a pricing
 * table inside "section2.html" is found. Each piece is tagged (static vs React,
 * category, dark/light) so the model picks pieces that fit a self-contained page.
 */
const SKIP = new Set(['node_modules', '.git', 'dist', '.next', 'out', 'build', 'coverage', 'playwright-report', '.cache'])
const EXT = /\.(html|tsx|jsx|vue|astro|svelte)$/i
const FRAMEWORK_EXT = /\.(tsx|jsx|vue|astro|svelte)$/i
const MAX_FILES = 24_000
const MAX_INDEX_BYTES = 180 * 1024
/** How much of each file is kept lowercased in memory for keyword matching. */
const SNIPPET = 2200

/** Spanish/English query words mapped to the terms that appear in real markup. */
const WORDS: Record<string, string[]> = {
  fondo: ['background', 'hero', 'gradient', 'aurora', 'mesh'],
  animado: ['animation', 'motion', 'marquee', 'keyframes', 'transition'],
  animacion: ['animation', 'motion', 'keyframes'],
  precios: ['pricing', 'price', 'plan', 'tier', 'per month'],
  tienda: ['shop', 'product', 'commerce', 'cart', 'checkout'],
  producto: ['product', 'item', 'commerce'],
  formulario: ['form', 'login', 'signup', 'sign up', 'contact', 'input', 'newsletter'],
  contacto: ['contact', 'form', 'email'],
  registro: ['signup', 'sign up', 'register', 'login', 'sign in'],
  login: ['login', 'sign in', 'auth'],
  menu: ['nav', 'navbar', 'header', 'menu', 'topbar'],
  barra: ['navbar', 'nav', 'sidebar', 'header'],
  cabecera: ['header', 'navbar', 'hero'],
  testimonio: ['testimonial', 'review', 'quote', 'rating'],
  resenas: ['review', 'testimonial', 'rating'],
  pie: ['footer'],
  caracteristicas: ['feature', 'features', 'benefit'],
  funciones: ['feature', 'features'],
  galeria: ['gallery', 'grid', 'portfolio', 'masonry'],
  portfolio: ['portfolio', 'gallery', 'project'],
  equipo: ['team', 'member', 'staff'],
  faq: ['faq', 'accordion', 'frequently asked'],
  preguntas: ['faq', 'accordion', 'frequently asked'],
  estadisticas: ['stats', 'metric', 'counter', 'number'],
  tabla: ['table', 'grid'],
  tarjeta: ['card'],
  boton: ['button', 'btn', 'cta'],
  panel: ['dashboard', 'sidebar', 'admin', 'analytics'],
  dashboard: ['dashboard', 'sidebar', 'admin', 'analytics'],
  banner: ['banner', 'announcement', 'alert'],
  oscuro: ['dark'],
  claro: ['light'],
}

/** Category label -> markup hints that identify it. */
const CATEGORIES: Record<string, string[]> = {
  hero: ['hero', 'masthead', 'headline', 'jumbotron'],
  pricing: ['pricing', 'price', 'per month', '/mo', 'plan', 'tier'],
  navbar: ['navbar', 'topbar', ' nav ', 'navigation'],
  footer: ['footer'],
  testimonial: ['testimonial', 'review', 'rating'],
  feature: ['feature', 'benefit'],
  form: ['<form', 'login', 'signup', 'sign up', 'sign in', 'newsletter', 'subscribe', 'contact'],
  gallery: ['gallery', 'portfolio', 'masonry'],
  cta: ['call to action', 'get started', 'sign up today'],
  faq: ['faq', 'accordion', 'frequently asked'],
  stats: ['stats', 'metric', 'counter'],
  team: ['team', 'member', 'staff'],
  card: ['card'],
  table: ['<table', 'data-table'],
  dashboard: ['dashboard', 'sidebar', 'analytics', 'admin'],
  banner: ['banner', 'announcement'],
}

interface Entry {
  repo: string
  file: string
  kind: 'static' | 'react'
  categories: string[]
  dark: boolean
  /** Lowercased path + content snippet, used for scoring. */
  hay: string
}

let index: Entry[] | null = null

export function webReposRoot(): string {
  if (process.env.ABYSS_WEB_REPOS) return process.env.ABYSS_WEB_REPOS
  const base = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
  return path.join(base, 'AbyssCode', 'web-repos')
}

function classify(text: string): { categories: string[]; dark: boolean } {
  const categories: string[] = []
  for (const [name, hints] of Object.entries(CATEGORIES)) {
    if (hints.some(hint => text.includes(hint))) categories.push(name)
  }
  const dark = /bg-(?:gray|zinc|slate|neutral|stone|black)-(?:8|9)00|bg-black|dark:bg-|background:\s*#0|--bg:#0|class="dark"/.test(text)
  return { categories, dark }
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
    if (out.length >= MAX_FILES) return
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      walk(full, repo, out)
      continue
    }
    if (!EXT.test(entry.name)) continue
    let content = ''
    try {
      const stat = fs.statSync(full)
      if (stat.size <= MAX_INDEX_BYTES) content = fs.readFileSync(full, 'utf8')
    } catch {
      /* unreadable file: index by name only */
    }
    const low = `${full} ${content}`.toLowerCase()
    const { categories, dark } = classify(low)
    out.push({
      repo,
      file: full,
      kind: FRAMEWORK_EXT.test(entry.name) ? 'react' : 'static',
      categories,
      dark,
      hay: low.slice(0, SNIPPET + full.length),
    })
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

/** Drop the cached index (call after downloading new libraries). */
export function resetWebRefs(): void {
  index = null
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
      'Search the local web libraries (HyperUI, Preline, Flowbite, Meraki UI, TailBlocks, Uiverse, Magic UI, shadcn, Float UI, daisyUI, Tremor, icon sets and more) ' +
      'for real page sections by their CONTENT, not just the file name. Call this when building a website, landing, portfolio, dashboard or interface. ' +
      'Each result is tagged [static] (plain HTML/Tailwind, drops straight into a self-contained page) or [react] (needs a framework). ' +
      'Prefer [static] pieces for a single .html page. Add words like "dark", "pricing", "hero", "navbar" to the query. ' +
      'Use pieces from several different repos in the same page. Do not invent a layout from scratch.',
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'What the section is, e.g. "pricing dark", "hero animated", "navbar", "testimonials", "contact form".' },
        react: { type: 'boolean', description: 'Set true only if you are building a React/Vue app and want framework components. Default false (static HTML).' },
      },
      required: ['query'],
    },
  },
  paths: () => [],
  async run(input) {
    const query = String(input.query ?? '').trim()
    const wantReact = input.react === true
    const all = load()
    if (all.length === 0) {
      return {
        text: tr(
          `No hay librerías web en ${webReposRoot()}. Ejecuta scripts/bajar-webs.ps1 para descargarlas.`,
          `No web libraries at ${webReposRoot()}. Run scripts/bajar-webs.ps1 to download them.`,
        ),
        isError: true,
      }
    }
    const groups = terms(query)
    const wantDark = /\b(dark|oscuro|negro|night|noche)\b/i.test(query)
    const wantLight = /\b(light|claro|blanco|day|dia)\b/i.test(query)
    const ranked = all.map(entry => {
      let score = 0
      for (const group of groups) {
        if (group.some(term => entry.hay.includes(term))) score += 2
        if (group.some(term => entry.categories.includes(term))) score += 3
      }
      if (score === 0) return { entry, score }
      // A self-contained .html page wants plain HTML pieces; React files need a build step.
      score += entry.kind === 'static' ? (wantReact ? 0 : 3) : (wantReact ? 3 : -2)
      if (wantDark && entry.dark) score += 3
      if (wantLight && !entry.dark) score += 1
      return { entry, score }
    }).filter(row => row.score > 0).sort((a, b) => b.score - a.score)

    // Pick variety: one piece per repo first, then fill, keeping the best scores.
    const picked: Entry[] = []
    const seenRepo = new Set<string>()
    for (const row of ranked) {
      if (seenRepo.has(row.entry.repo)) continue
      seenRepo.add(row.entry.repo)
      picked.push(row.entry)
      if (picked.length >= 6) break
    }
    if (picked.length < 6) {
      for (const row of ranked) {
        if (picked.includes(row.entry)) continue
        picked.push(row.entry)
        if (picked.length >= 6) break
      }
    }
    if (picked.length === 0) {
      return { text: tr(`Nada en las librerías web para "${query}". Prueba con otra palabra (hero, pricing, navbar, footer).`, `Nothing in the web libraries for "${query}". Try another word (hero, pricing, navbar, footer).`) }
    }
    const body = picked.map(entry => {
      const rel = path.relative(webReposRoot(), entry.file)
      const tags = `[${entry.kind}]${entry.dark ? ' [dark]' : ''}${entry.categories.length ? ` [${entry.categories.slice(0, 3).join(', ')}]` : ''}`
      return `\n===== ${rel}  ${tags} =====\n${excerpt(entry.file)}`
    }).join('\n')
    return {
      text: tr(
        'Piezas reales de librerías distintas. Usa las [static] en una página de un solo archivo; las [react] solo si montas una app con framework. ' +
        'Combina varias en la misma página, adapta los textos y los colores al resto. No entregues una página de un solo bloque.\n' + body,
        'Real pieces from different libraries. Use the [static] ones in a single-file page; the [react] ones only if you build a framework app. ' +
        'Combine several in the same page, adapt the words and colors to the rest. Do not ship a one-block page.\n' + body,
      ),
    }
  },
}
