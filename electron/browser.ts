import { WebContentsView, session, shell, type BrowserWindow, type Rectangle } from 'electron'
import type { BrowserState } from '../shared/types'
import { tr } from './i18n'
import type { Tool } from './tools'

/**
 * The side panel browser. It starts empty: it is for previews of what the
 * agent runs (localhost apps, built pages) and for anything the user opens.
 * Text that is not an address is searched on DuckDuckGo.
 */
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

let host: BrowserWindow | null = null
let view: WebContentsView | null = null
/** The panel is open and has told us where the page goes. */
let placed = false
/** A page has been opened (the panel is not on its empty screen). */
let hasPage = false
let lastBounds: Rectangle | null = null
/** Lo que la página ha escrito en su consola, para browser_console. */
const consoleLines: string[] = []

function isHttp(url: string): boolean {
  try {
    const protocol = new URL(url).protocol
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

/** Turn whatever was typed into an address: a URL, a local port, or a DuckDuckGo search. */
export function browserTarget(input: string): string | null {
  const text = input.trim()
  if (!text) return null
  if (/^:\d{2,5}(\/.*)?$/.test(text)) return `http://localhost${text}`
  if (/^\d{2,5}$/.test(text)) return `http://localhost:${text}`
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(text)) return isHttp(text) ? text : null
  if (/^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|\d{1,3}(\.\d{1,3}){3})(:\d+)?([/?#].*)?$/i.test(text)) return `http://${text}`
  if (/^[\w-]+(\.[\w-]+)*\.[a-z]{2,}(:\d+)?([/?#].*)?$/i.test(text)) return `https://${text}`
  return `https://duckduckgo.com/?q=${encodeURIComponent(text)}&kae=d`
}

function state(): BrowserState {
  const wc = view?.webContents
  return {
    url: hasPage ? wc?.getURL() ?? '' : '',
    title: hasPage ? wc?.getTitle() ?? '' : '',
    loading: hasPage ? wc?.isLoading() ?? false : false,
    canGoBack: hasPage ? wc?.canGoBack() ?? false : false,
    canGoForward: hasPage ? wc?.canGoForward() ?? false : false,
  }
}

function publish(): void {
  if (host && !host.isDestroyed()) host.webContents.send('browser:state', state())
}

function refreshVisibility(): void {
  view?.setVisible(placed && hasPage && !!host && !host.isMinimized())
}

function ensure(): WebContentsView {
  if (view) return view
  const page = new WebContentsView({
    webPreferences: {
      session: session.fromPartition('persist:abyss-browser'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  view = page
  page.webContents.setUserAgent(UA)
  page.setBackgroundColor('#07070a')
  page.setBorderRadius(12)
  page.setVisible(false)
  host?.contentView.addChildView(page)

  const wc = page.webContents
  wc.on('did-start-loading', publish)
  wc.on('did-stop-loading', publish)
  wc.on('did-navigate', publish)
  wc.on('did-navigate-in-page', publish)
  wc.on('page-title-updated', publish)
  wc.on('did-fail-load', publish)
  // La consola de la página, para que el agente pueda leer errores de su propia web.
  const loose = wc as unknown as { on(event: string, listener: (...args: never[]) => void): void }
  loose.on('console-message', (...args: never[]) => {
    const first = args[0] as unknown as { message?: string; level?: string } | undefined
    const text = typeof first?.message === 'string' ? first.message : typeof args[2] === 'string' ? (args[2] as unknown as string) : ''
    if (!text) return
    consoleLines.push(text.slice(0, 500))
    if (consoleLines.length > 300) consoleLines.shift()
  })
  wc.setWindowOpenHandler(({ url }) => {
    if (isHttp(url)) void wc.loadURL(url)
    return { action: 'deny' }
  })
  wc.on('will-navigate', (event, url) => {
    if (!isHttp(url)) event.preventDefault()
  })
  return page
}

export function attachBrowser(win: BrowserWindow): void {
  host = win
  win.on('minimize', refreshVisibility)
  win.on('restore', refreshVisibility)
}

/** Place the page over the panel's content area. */
export function showBrowser(bounds: Rectangle): void {
  if (!host) return
  const width = Math.round(bounds.width)
  const height = Math.round(bounds.height)
  if (width < 20 || height < 20) return hideBrowser()
  placed = true
  if (view) view.setBounds({ x: Math.round(bounds.x), y: Math.round(bounds.y), width, height })
  else if (hasPage) ensure().setBounds({ x: Math.round(bounds.x), y: Math.round(bounds.y), width, height })
  lastBounds = { x: Math.round(bounds.x), y: Math.round(bounds.y), width, height }
  refreshVisibility()
  publish()
}

export function hideBrowser(): void {
  placed = false
  refreshVisibility()
}

export function browserNavigate(input: string): boolean {
  const target = browserTarget(input)
  if (!target) return false
  const page = ensure()
  if (lastBounds) page.setBounds(lastBounds)
  hasPage = true
  void page.webContents.loadURL(target).catch(() => publish())
  refreshVisibility()
  publish()
  return true
}

export function browserGo(direction: 'back' | 'forward' | 'reload' | 'blank'): void {
  if (direction === 'blank') {
    hasPage = false
    refreshVisibility()
    void view?.webContents.loadURL('about:blank')
    publish()
    return
  }
  const wc = view?.webContents
  if (!wc || !hasPage) return
  if (direction === 'back' && wc.canGoBack()) wc.goBack()
  else if (direction === 'forward' && wc.canGoForward()) wc.goForward()
  else if (direction === 'reload') wc.reload()
}

export function browserState(): BrowserState {
  return state()
}

/** Open the page that is showing in the user's normal browser. */
export function browserOpenExternal(): void {
  const url = hasPage ? view?.webContents.getURL() : ''
  if (url && isHttp(url)) void shell.openExternal(url)
}

export function destroyBrowser(): void {
  if (view && host && !host.isDestroyed()) host.contentView.removeChildView(view)
  view?.webContents.close()
  view = null
  placed = false
  hasPage = false
}

/** Tool for the agent: show a preview (a local server, a built page, docs) in the side panel. */
export const openInBrowser: Tool = {
  // 'control': no approval needed, and review subagents (read/exec only) never open the panel.
  kind: 'control',
  schema: {
    name: 'open_in_browser',
    description:
      'Open an address in the browser panel inside AbyssCode, on the right of the chat, so the user sees it. ' +
      'Use it to preview what you run: after starting a web server with run_command(background=true), open its address (for example http://localhost:5173). ' +
      'Also for a page or documentation the user should look at.',
    input_schema: {
      type: 'object',
      properties: { url: { type: 'string', description: 'Address, e.g. http://localhost:3000 or https://example.com.' } },
      required: ['url'],
    },
  },
  paths: () => [],
  async run(input) {
    const url = String(input.url ?? '').trim()
    const target = browserTarget(url)
    if (!target || target.includes('duckduckgo.com/?q=')) {
      return { text: tr(`No es una dirección válida: ${url}`, `Not a valid address: ${url}`), isError: true }
    }
    if (host && !host.isDestroyed()) host.webContents.send('browser:open')
    browserNavigate(target)
    return { text: tr(`Abierto en el navegador de AbyssCode: ${target}`, `Opened in the AbyssCode browser: ${target}`) }
  },
}

/** Corre JavaScript en la página del panel y devuelve el resultado. */
async function runInPage(code: string): Promise<string> {
  const wc = view?.webContents
  if (!wc || !hasPage) throw new Error(tr('No hay ninguna página abierta en el panel.', 'No page is open in the panel.'))
  const timeout = new Promise<string>((_, reject) => setTimeout(() => reject(new Error('timeout')), 20_000))
  const run = wc.executeJavaScript(code, true).then((value: unknown) => {
    if (value === undefined || value === null) return '(sin resultado)'
    if (typeof value === 'string') return value
    try {
      return JSON.stringify(value, null, 2)
    } catch {
      return String(value)
    }
  })
  try {
    return (await Promise.race([run, timeout])).slice(0, 12_000)
  } catch (error) {
    throw new Error(error instanceof Error && error.message === 'timeout'
      ? tr('La página no respondió a tiempo.', 'The page did not answer in time.')
      : error instanceof Error ? error.message : String(error))
  }
}

export const browserRead: Tool = {
  kind: 'read',
  schema: {
    name: 'browser_read',
    description:
      'Read the page open in the AbyssCode browser panel: its visible text, or the HTML of one element. ' +
      'Use it to check what the user is seeing before changing anything.',
    input_schema: {
      type: 'object',
      properties: {
        selector: { type: 'string', description: 'CSS selector to read. Optional; the whole page if left out.' },
        html: { type: 'boolean', description: 'Return innerHTML instead of visible text.' },
      },
    },
  },
  paths: () => [],
  async run(input) {
    const selector = String(input.selector ?? '').trim()
    const asHtml = input.html === true
    const code = selector
      ? `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return 'NO_MATCH' + ${JSON.stringify(selector)}; return el.${asHtml ? 'innerHTML' : 'innerText'} ?? '' })()`
      : `document.body.${asHtml ? 'innerHTML' : 'innerText'} ?? ''`
    try {
      const text = await runInPage(code)
      if (text.startsWith('NO_MATCH')) return { text: tr(`No hay ningún elemento que coincida con "${selector}".`, `No element matches "${selector}".`), isError: true }
      return { text: text.trim() || tr('(vacío)', '(empty)') }
    } catch (error) {
      return { text: error instanceof Error ? error.message : String(error), isError: true }
    }
  },
}

export const browserEval: Tool = {
  kind: 'exec',
  schema: {
    name: 'browser_eval',
    description:
      'Run JavaScript in the page of the browser panel and return the last expression. ' +
      'Use it to inspect the DOM, read data or fix a preview without touching files.',
    input_schema: {
      type: 'object',
      properties: { code: { type: 'string', description: 'JavaScript to evaluate in the page.' } },
      required: ['code'],
    },
  },
  paths: () => [],
  async run(input) {
    const code = String(input.code ?? input.script ?? '').trim()
    if (!code) return { text: tr('Falta el código.', 'The code is missing.'), isError: true }
    try {
      return { text: await runInPage(code) }
    } catch (error) {
      return { text: error instanceof Error ? error.message : String(error), isError: true }
    }
  },
}

export const browserClick: Tool = {
  kind: 'exec',
  schema: {
    name: 'browser_click',
    description: 'Click one element in the page of the browser panel, by CSS selector or by its visible text.',
    input_schema: {
      type: 'object',
      properties: {
        selector: { type: 'string', description: 'CSS selector of the element. Optional if text is given.' },
        text: { type: 'string', description: 'Visible text of the element to click. Optional.' },
      },
    },
  },
  paths: () => [],
  async run(input) {
    const selector = String(input.selector ?? '').trim()
    const label = String(input.text ?? '').trim()
    if (!selector && !label) return { text: tr('Dime el selector o el texto del elemento.', 'Give the selector or the text of the element.'), isError: true }
    const code = selector
      ? `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return 'NO_MATCH'; el.scrollIntoView({block:'center'}); el.click(); return 'ok ' + (el.tagName || '') })()`
      : `(() => { const t = ${JSON.stringify(label)}.toLowerCase(); const el = [...document.querySelectorAll('a,button,[role=button],input[type=submit]')].find(n => ((n.innerText || n.value || '') + '').toLowerCase().includes(t)); if (!el) return 'NO_MATCH'; el.scrollIntoView({block:'center'}); el.click(); return 'ok ' + (el.tagName || '') })()`
    try {
      const result = await runInPage(code)
      if (result === 'NO_MATCH') return { text: tr('No encontré ese elemento en la página.', 'I could not find that element on the page.'), isError: true }
      return { text: tr(`Pulsado (${result}).`, `Clicked (${result}).`) }
    } catch (error) {
      return { text: error instanceof Error ? error.message : String(error), isError: true }
    }
  },
}

export const browserConsole: Tool = {
  kind: 'read',
  schema: {
    name: 'browser_console',
    description: 'Read what the page in the browser panel has written to its JavaScript console (errors, warnings, logs).',
    input_schema: {
      type: 'object',
      properties: { clear: { type: 'boolean', description: 'Clear the buffer after reading it.' } },
    },
  },
  paths: () => [],
  async run(input) {
    const lines = consoleLines.join('\n').trim()
    if (input.clear === true) consoleLines.length = 0
    return { text: lines || tr('La consola está vacía.', 'The console is empty.') }
  },
}
