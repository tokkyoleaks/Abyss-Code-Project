import fs from 'node:fs'
import path from 'node:path'
import { tr } from './i18n'
import { userPath } from './paths'
import type { Tool } from './tools'
import { getSettings } from './settings'

/**
 * The local UI catalog (backgrounds, sliders, heroes, …). The model searches it
 * and the chat shows the matches so the user picks one; the code stays on disk.
 */
const DEFAULT_LIBRARY = 'C:\\Users\\tokky\\Desktop\\cosas para abysss'
const MAX_READ = 24_000

interface Item {
  author: string
  slug: string
  name: string
  type: string
  description: string
  dependencies: string[]
  folder: string
  files: string[]
}

/** Spanish words the user is likely to type, and what they mean in the catalog. */
const SYNONYMS: Record<string, string[]> = {
  fondo: ['background', 'gradient', 'hero'],
  background: ['background', 'gradient'],
  negro: ['dark', 'black'],
  oscuro: ['dark', 'black'],
  animado: ['animated', 'animation', 'motion'],
  animacion: ['animated', 'animation', 'motion'],
  slider: ['slider', 'carousel'],
  carrusel: ['carousel', 'slider'],
  boton: ['button'],
  tarjeta: ['card'],
  menu: ['menu', 'nav', 'navbar'],
  grafica: ['chart', 'graph'],
  grafico: ['chart', 'graph'],
  texto: ['text', 'typewriter'],
  particulas: ['particle', 'particles'],
  login: ['login', 'auth', 'sign'],
  formulario: ['form', 'input'],
  tabla: ['table'],
  modal: ['modal', 'dialog'],
  navbar: ['navbar', 'nav'],
}

let cached: Item[] | null = null
let cachedRoot = ''

export function libraryRoot(): string {
  const fromSettings = getSettings().libraryPath?.trim()
  if (fromSettings) return fromSettings
  if (process.env.ABYSS_LIBRARY) return process.env.ABYSS_LIBRARY
  return DEFAULT_LIBRARY
}

function load(): Item[] {
  const root = libraryRoot()
  if (cached && cachedRoot === root) return cached
  const file = path.join(root, 'catalog.json')
  if (!fs.existsSync(file)) {
    cached = []
    cachedRoot = root
    return cached
  }
  const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<Item>[]
  cached = raw.map(item => ({
    author: String(item.author ?? ''),
    slug: String(item.slug ?? ''),
    name: String(item.name ?? ''),
    type: String(item.type ?? ''),
    description: String(item.description ?? ''),
    dependencies: Array.isArray(item.dependencies) ? item.dependencies.map(String) : [],
    folder: String(item.folder ?? ''),
    files: Array.isArray(item.files) ? item.files.map(String) : [],
  }))
  cachedRoot = root
  return cached
}

function termsOf(query: string): string[][] {
  const words = query.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter(w => w.length > 1)
  return words.map(word => [word, ...(SYNONYMS[word] ?? [])])
}

export interface LibraryMatch {
  author: string
  slug: string
  name: string
  description: string
  dependencies: string[]
  /** A CSS background painted from the component, used when 21st has no cover. */
  look: string
  /** Pregenerated cover from 21st.dev (cdn.21st.dev). */
  shot: string
}

/** The first balanced `kind-gradient(...)` call, skipping anything that loads a URL. */
function gradientAt(source: string, start: number): string | null {
  let depth = 0
  for (let i = start; i < source.length && i < start + 700; i++) {
    const ch = source[i]
    if (ch === '(') depth++
    else if (ch === ')') {
      depth--
      if (depth === 0) {
        const body = source.slice(start, i + 1).replace(/\s+/g, ' ')
        if (/url\s*\(|expression|javascript|\\|<|>/i.test(body)) return null
        return body
      }
    }
  }
  return null
}

/** Pull the painted background out of the component source. The library has no screenshots. */
function lookOf(item: Item): string {
  const files = item.files.filter(file => /\.(tsx|jsx|css)$/.test(file))
  const found: string[] = []
  for (const rel of files.slice(0, 4)) {
    let text = ''
    try {
      text = fs.readFileSync(path.join(libraryRoot(), item.folder, rel), 'utf8')
    } catch {
      continue
    }
    const re = /(?:linear|radial|conic)-gradient\s*\(/gi
    let match: RegExpExecArray | null
    while ((match = re.exec(text)) && found.length < 3) {
      const gradient = gradientAt(text, match.index)
      if (gradient && !found.includes(gradient)) found.push(gradient)
    }
    if (found.length > 0) break
  }
  if (found.length === 0) return ''
  // The longest gradient is usually the full-screen one; the rest sit on top.
  found.sort((a, b) => b.length - a.length)
  return found[0]!
}

export function searchLibrary(query: string, limit = 6): LibraryMatch[] {
  const groups = termsOf(query)
  if (groups.length === 0) return []
  const ranked: { item: Item; score: number }[] = []
  for (const item of load()) {
    const name = `${item.name} ${item.slug}`.toLowerCase()
    const hay = `${name} ${item.description} ${item.author} ${item.type}`.toLowerCase()
    let score = 0
    let missed = false
    for (const group of groups) {
      const inName = group.some(term => name.includes(term))
      const inHay = inName || group.some(term => hay.includes(term))
      if (!inHay) { missed = true; break }
      score += inName ? 5 : 1
    }
    if (!missed && score > 0) ranked.push({ item, score })
  }
  ranked.sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name))
  return ranked.slice(0, limit).map(({ item }) => ({
    author: item.author,
    slug: item.slug,
    name: item.name,
    description: item.description,
    dependencies: item.dependencies.slice(0, 6),
    look: lookOf(item),
    shot: '',
  }))
}

const previewCache = new Map<string, string>()

function loadPreviewCache(): void {
  if (previewCache.size > 0) return
  try {
    const saved = JSON.parse(fs.readFileSync(userPath('preview-index.json'), 'utf8')) as Record<string, string>
    for (const [key, url] of Object.entries(saved)) {
      if (typeof url === 'string') previewCache.set(key, url)
    }
  } catch {
    // first run has no cache
  }
}

function savePreviewCache(): void {
  const saved: Record<string, string> = {}
  for (const [key, url] of previewCache) saved[key] = url
  fs.writeFileSync(userPath('preview-index.json'), JSON.stringify(saved))
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * The cover 21st already generated for the public component page.
 * No API key: anyone who has the app can load the same image.
 */
async function shotOf(author: string, slug: string): Promise<string> {
  loadPreviewCache()
  const id = `${author}/${slug}`
  const cached = previewCache.get(id)
  if (cached !== undefined) return cached
  let url = ''
  try {
    const page = await fetch(`https://21st.dev/@${encodeURIComponent(author)}/components/${encodeURIComponent(slug)}`, {
      headers: { Accept: 'text/html' },
      signal: AbortSignal.timeout(12_000),
    })
    if (page.ok) {
      const html = await page.text()
      const pattern = new RegExp(`https://cdn\\.21st\\.dev/${escapeRegExp(author)}/${escapeRegExp(slug)}/default/preview\\.[a-z0-9._-]+\\.png`, 'i')
      url = html.match(pattern)?.[0] ?? ''
    }
  } catch {
    return ''
  }
  previewCache.set(id, url)
  savePreviewCache()
  return url
}

export async function withShots(matches: LibraryMatch[]): Promise<LibraryMatch[]> {
  return Promise.all(matches.map(async match => ({ ...match, shot: await shotOf(match.author, match.slug) })))
}

function findItem(author: string, slug: string): Item | undefined {
  return load().find(item => item.author === author && item.slug === slug)
}

export const findUi: Tool = {
  kind: 'control',
  schema: {
    name: 'find_ui',
    description:
      'Search the local library of 11000 real UI components (animated backgrounds, sliders, heroes, cards, charts). ' +
      'Call this BEFORE writing interface code, when the user asks for an app, a page or a visual piece. ' +
      'The chat shows the matches and the user picks one. After calling it, stop and ask which one they want. Do not write the component yourself.',
    input_schema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'What the piece should be, e.g. "animated dark background" or "slider".' } },
      required: ['query'],
    },
  },
  paths: () => [],
  async run(input) {
    const query = String(input.query ?? '').trim()
    if (!fs.existsSync(path.join(libraryRoot(), 'catalog.json'))) {
      return { text: tr(`No encuentro la biblioteca de componentes en ${libraryRoot()}.`, `The component library was not found at ${libraryRoot()}.`), isError: true }
    }
    const matches = await withShots(searchLibrary(query))
    if (matches.length === 0) {
      return { text: tr(`Nada en la biblioteca para "${query}". Prueba con otras palabras.`, `Nothing in the library for "${query}". Try different words.`) }
    }
    const payload = { query, matches }
    return {
      text: tr(
        `El usuario ve estas ${matches.length} opciones en el chat y va a elegir una. No escribas código todavía; termina el turno preguntando cuál quiere.\n${JSON.stringify(payload)}`,
        `The user sees these ${matches.length} options in the chat and will pick one. Do not write code yet; end the turn by asking which one they want.\n${JSON.stringify(payload)}`,
      ),
    }
  },
}

export const readUi: Tool = {
  kind: 'control',
  schema: {
    name: 'read_ui',
    description:
      'Read the source of one component from the local library, after the user has chosen it. ' +
      'Use that code as the base: copy it into the project and change only what the user asked for.',
    input_schema: {
      type: 'object',
      properties: {
        author: { type: 'string', description: 'Author from the find_ui result.' },
        slug: { type: 'string', description: 'Slug from the find_ui result.' },
      },
      required: ['author', 'slug'],
    },
  },
  paths: () => [],
  async run(input) {
    const author = String(input.author ?? '').trim()
    const slug = String(input.slug ?? '').trim()
    const item = findItem(author, slug)
    if (!item) return { text: tr(`No existe ${author}/${slug} en la biblioteca.`, `No ${author}/${slug} in the library.`), isError: true }
    const dir = path.join(libraryRoot(), item.folder)
    const parts: string[] = [`${item.name} por ${item.author}`, item.description, item.dependencies.length ? `Dependencias: ${item.dependencies.join(', ')}` : '']
    let used = parts.join('\n').length
    for (const rel of item.files) {
      if (used >= MAX_READ) break
      if (!/\.(tsx|ts|jsx|js|css)$/.test(rel)) continue
      const file = path.join(dir, rel)
      if (!file.startsWith(dir)) continue
      try {
        const body = fs.readFileSync(file, 'utf8').slice(0, MAX_READ - used)
        parts.push(`\n----- ${rel} -----\n${body}`)
        used += body.length
      } catch {
        // a listed file can be missing; the rest are still useful
      }
    }
    return { text: parts.filter(Boolean).join('\n') }
  },
}
