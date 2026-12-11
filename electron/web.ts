import type { Tool } from './tools'
import { tr } from './i18n'

const UA = 'AbyssCode'
const SEARCH_URL = 'https://r.jina.ai/http://lite.duckduckgo.com/lite/?q='

function decodeTarget(url: string): string {
  const wrapped = /[?&]uddg=([^&]+)/.exec(url)
  const target = wrapped?.[1] ? decodeURIComponent(wrapped[1]) : url
  return target.replace(/&amp;/g, '&')
}

function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<\/(p|div|h[1-6]|li|tr|section|article)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
}

function httpUrl(raw: string): URL {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new Error(tr(`La dirección no es válida: ${raw}`, `The address is not valid: ${raw}`))
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(tr('Solo se pueden abrir direcciones http y https.', 'Only http and https addresses can be opened.'))
  }
  return url
}

async function readText(url: string, signal: AbortSignal): Promise<{ ok: boolean; status: number; text: string }> {
  const res = await fetch(url, {
    headers: { 'user-agent': UA, accept: 'text/plain,text/html;q=0.9,*/*;q=0.8' },
    redirect: 'follow',
    signal,
  })
  return { ok: res.ok, status: res.status, text: await res.text() }
}

/** DuckDuckGo through a reader that returns the results as text. Direct search pages block this app. */
async function searchWeb(query: string, signal: AbortSignal): Promise<{ title: string; url: string; snippet: string }[]> {
  const { ok, text } = await readText(SEARCH_URL + encodeURIComponent(query), signal)
  if (!ok) throw new Error(text.slice(0, 200))
  const body = text.split('Markdown Content:')[1] ?? text
  const marks: { index: number; end: number; title: string; url: string }[] = []
  const re = /^\d+\.\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)\s*$/gm
  let match: RegExpExecArray | null
  while ((match = re.exec(body))) {
    const title = match[1]
    const href = match[3]
    if (!title || !href) continue
    marks.push({ index: match.index, end: match.index + match[0].length, title, url: decodeTarget(href) })
  }
  return marks.slice(0, 6).map((mark, i) => ({
    title: mark.title,
    url: mark.url,
    snippet: body.slice(mark.end, marks[i + 1]?.index ?? body.length)
      .replace(/\*\*/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 280),
  })).filter(item => item.url.startsWith('http'))
}

async function fetchPage(target: URL, signal: AbortSignal): Promise<string> {
  const direct = await readText(target.href, signal).catch(() => null)
  const directText = direct?.ok ? htmlToText(direct.text) : ''
  const blocked = /just a moment|security verification|captcha|access denied/i.test(directText.slice(0, 500))
  if (directText.length >= 400 && !blocked) return directText
  const via = await readText(`https://r.jina.ai/${target.href}`, signal)
  if (!via.ok) throw new Error(via.text.slice(0, 200) || `HTTP ${via.status}`)
  const markdown = (via.text.split('Markdown Content:')[1] ?? via.text).trim()
  if (/captcha|security verification/i.test(markdown.slice(0, 400)) && directText) return directText
  return markdown || directText
}

export const webSearch: Tool = {
  kind: 'read',
  schema: {
    name: 'web_search',
    description: 'Search the web. Returns titles, addresses and a short snippet. Use it for documentation, error messages, and how to compile or install something.',
    input_schema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'What to search for.' } },
      required: ['query'],
    },
  },
  paths: () => [],
  async run(input, ctx) {
    const query = String(input.query ?? '').trim()
    if (!query) throw new Error(tr('Falta el parámetro "query".', 'Missing the "query" parameter.'))
    const results = await searchWeb(query, AbortSignal.any([ctx.signal, AbortSignal.timeout(25_000)]))
    if (results.length === 0) return { text: tr(`Sin resultados para "${query}".`, `No results for "${query}".`) }
    const text = results.map((item, i) => `${i + 1}. ${item.title}\n${item.url}\n${item.snippet}`).join('\n\n')
    ctx.onOutput(text)
    return { text }
  },
}

export const webFetch: Tool = {
  kind: 'read',
  schema: {
    name: 'web_fetch',
    description: 'Read a web page and return its text. Use it after web_search, on a documentation page or any http(s) address.',
    input_schema: {
      type: 'object',
      properties: { url: { type: 'string', description: 'http or https address.' } },
      required: ['url'],
    },
  },
  paths: () => [],
  async run(input, ctx) {
    const target = httpUrl(String(input.url ?? '').trim())
    const text = await fetchPage(target, AbortSignal.any([ctx.signal, AbortSignal.timeout(25_000)]))
    const limit = 14_000
    const body = text.length > limit ? `${text.slice(0, limit)}\n\n… [${text.length - limit} ${tr('caracteres omitidos', 'characters omitted')}]` : text
    ctx.onOutput(body.slice(0, 4_000))
    return { text: body || tr('La página no tiene texto.', 'The page has no text.') }
  },
}
