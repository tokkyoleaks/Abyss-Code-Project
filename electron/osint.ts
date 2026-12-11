import { createHash } from 'node:crypto'
import dns from 'node:dns/promises'
import { tr } from './i18n'
import type { Tool } from './tools'

/**
 * OSINT pasivo, como el de demon-gpt: mira lo que ya es público sobre un
 * objetivo y devuelve enlaces de consulta. No ataca nada, no prueba claves y
 * no salta logins.
 */

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const TIMEOUT = 8_000

type Kind = 'email' | 'domain' | 'ip' | 'username' | 'phone' | 'discord' | 'wallet' | 'unknown'

const PHONE_PREFIXES: Array<[string, string]> = [
  ['34', 'España'], ['52', 'México'], ['54', 'Argentina'], ['56', 'Chile'], ['57', 'Colombia'],
  ['51', 'Perú'], ['58', 'Venezuela'], ['55', 'Brasil'], ['593', 'Ecuador'], ['591', 'Bolivia'],
  ['598', 'Uruguay'], ['595', 'Paraguay'], ['1', 'EE. UU. / Canadá'], ['44', 'Reino Unido'],
  ['49', 'Alemania'], ['33', 'Francia'], ['39', 'Italia'], ['351', 'Portugal'], ['7', 'Rusia'],
  ['81', 'Japón'], ['86', 'China'], ['91', 'India'], ['90', 'Turquía'], ['20', 'Egipto'],
]

const USERNAME_SITES: Array<{ name: string; url: string }> = [
  { name: 'GitHub', url: 'https://github.com/{u}' },
  { name: 'GitLab', url: 'https://gitlab.com/{u}' },
  { name: 'Reddit', url: 'https://www.reddit.com/user/{u}/about.json' },
  { name: 'X', url: 'https://x.com/{u}' },
  { name: 'Instagram', url: 'https://www.instagram.com/{u}/' },
  { name: 'TikTok', url: 'https://www.tiktok.com/@{u}' },
  { name: 'Twitch', url: 'https://www.twitch.tv/{u}' },
  { name: 'Steam', url: 'https://steamcommunity.com/id/{u}' },
  { name: 'Telegram', url: 'https://t.me/{u}' },
  { name: 'Keybase', url: 'https://keybase.io/{u}' },
  { name: 'Pinterest', url: 'https://www.pinterest.com/{u}/' },
  { name: 'SoundCloud', url: 'https://soundcloud.com/{u}' },
  { name: 'Medium', url: 'https://medium.com/@{u}' },
  { name: 'Hacker News', url: 'https://news.ycombinator.com/user?id={u}' },
]

const CATALOG: Record<string, string[]> = {
  buscadores: [
    'https://www.google.com/search?q=%22{target}%22',
    'https://duckduckgo.com/?q=%22{target}%22',
    'https://www.bing.com/search?q=%22{target}%22',
    'https://search.marcia.cc/search?q={target}',
  ],
  dorks: [
    'https://www.google.com/search?q=site:pastebin.com+%22{target}%22',
    'https://www.google.com/search?q=site:github.com+%22{target}%22',
    'https://www.google.com/search?q=filetype:pdf+%22{target}%22',
    'https://www.google.com/search?q=intext:%22{target}%22+password',
    'https://www.google.com/search?q=%22{target}%22+-site:{target}',
  ],
  redes: [
    'https://www.google.com/search?q=site:reddit.com+%22{target}%22',
    'https://www.google.com/search?q=site:twitter.com+OR+site:x.com+%22{target}%22',
    'https://www.google.com/search?q=site:instagram.com+%22{target}%22',
    'https://www.google.com/search?q=site:tiktok.com+%22{target}%22',
  ],
  dominios: [
    'https://rdap.org/domain/{target}',
    'https://who.is/whois/{target}',
    'https://dns.google/query?name={target}&type=A',
    'https://crt.sh/?q=%25.{target}',
    'https://urlscan.io/domain/{target}',
    'https://www.virustotal.com/gui/domain/{target}',
  ],
  ip: [
    'https://ipinfo.io/{target}',
    'https://bgp.he.net/ip/{target}',
    'https://www.abuseipdb.com/check/{target}',
    'https://www.shodan.io/host/{target}',
    'https://viz.greynoise.io/ip/{target}',
  ],
  email: [
    'https://www.google.com/search?q=%22{target}%22',
    'https://haveibeenpwned.com/account/{target}',
    'https://www.gravatar.com/avatar/{md5}?d=404',
  ],
  filtraciones: [
    'https://haveibeenpwned.com/',
    'https://dehashed.com/search?query={target}',
    'https://intelx.io/?s={target}',
    'https://leakcheck.io/',
    'https://www.google.com/search?q=site:pastebin.com+%22{target}%22',
  ],
  cripto: [
    'https://etherscan.io/address/{target}',
    'https://blockchair.com/bitcoin/address/{target}',
    'https://www.blockchain.com/explorer/search?search={target}',
  ],
  amenazas: [
    'https://www.virustotal.com/gui/search/{target}',
    'https://otx.alienvault.com/browse/global/pulses?q={target}',
    'https://www.circl.lu/opendata/',
    'https://cve.mitre.org/cgi-bin/cvekey.cgi?keyword={target}',
  ],
  personas: [
    'https://www.google.com/search?q=%22{target}%22+linkedin',
    'https://www.truepeoplesearch.com/results?name={target}',
    'https://webminder.netlify.app/',
  ],
}

function clean(target: string): string {
  return target.trim().replace(/^@/, '')
}

export function detect(target: string): Kind {
  const text = clean(target)
  if (/^[\w.+-]+@[\w-]+\.[\w.-]+$/.test(text)) return 'email'
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(text)) return 'ip'
  if (/^(\d{17,20})$/.test(text)) return 'discord'
  if (/^(0x)?[0-9a-f]{40}$/i.test(text) || /^(bc1|[13])[a-z0-9]{25,62}$/i.test(text)) return 'wallet'
  if (/^\+?[\d\s().-]{7,20}$/.test(text)) return 'phone'
  if (/^([a-z0-9](-?[a-z0-9])*\.)+[a-z]{2,}$/i.test(text)) return 'domain'
  if (/^[\w.-]{2,32}$/.test(text)) return 'username'
  return 'unknown'
}

async function json(url: string): Promise<unknown> {
  const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT), redirect: 'follow' })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

async function status(url: string): Promise<number | string> {
  try {
    const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(TIMEOUT), redirect: 'follow' })
    return res.status
  } catch (error) {
    return error instanceof Error && error.name === 'TimeoutError' ? tr('sin respuesta', 'no response') : 'error'
  }
}

async function domainFacts(domain: string): Promise<string[]> {
  const lines: string[] = []
  const [a, aaaa, mx, ns, txt] = await Promise.all([
    dns.resolve4(domain).catch(() => []),
    dns.resolve6(domain).catch(() => []),
    dns.resolveMx(domain).catch(() => []),
    dns.resolveNs(domain).catch(() => []),
    dns.resolveTxt(domain).catch(() => []),
  ])
  if (a.length) lines.push(`A: ${a.join(', ')}`)
  if (aaaa.length) lines.push(`AAAA: ${aaaa.join(', ')}`)
  if (mx.length) lines.push(`MX: ${mx.map(record => `${record.exchange} (${record.priority})`).join(', ')}`)
  if (ns.length) lines.push(`NS: ${ns.join(', ')}`)
  const spf = txt.map(parts => parts.join('')).find(record => record.startsWith('v=spf1'))
  if (spf) lines.push(`SPF: ${spf}`)
  const dmarc = await dns.resolveTxt(`_dmarc.${domain}`).catch(() => [])
  const dmarcRecord = dmarc.map(parts => parts.join('')).find(record => record.includes('v=DMARC1'))
  if (dmarcRecord) lines.push(`DMARC: ${dmarcRecord}`)
  const www = await status(`https://${domain}`)
  lines.push(`HTTPS: ${www}`)
  try {
    const rdap = await json(`https://rdap.org/domain/${domain}`) as {
      events?: Array<{ eventAction?: string; eventDate?: string }>
      entities?: Array<{ vcardArray?: unknown[] }>
      status?: string[]
    }
    for (const event of rdap.events ?? []) {
      if (event.eventAction === 'registration' || event.eventAction === 'expiration') {
        lines.push(`${event.eventAction}: ${(event.eventDate ?? '').slice(0, 10)}`)
      }
    }
    if (rdap.status?.length) lines.push(`Estado: ${rdap.status.join(', ')}`)
  } catch {
    lines.push(tr('RDAP: sin datos', 'RDAP: no data'))
  }
  return lines
}

async function ipFacts(ip: string): Promise<string[]> {
  const lines: string[] = []
  try {
    const data = await json(`https://ipapi.co/${ip}/json/`) as Record<string, unknown>
    for (const [label, key] of [['País', 'country_name'], ['Ciudad', 'city'], ['Región', 'region'], ['ASN', 'org'], ['Zona', 'timezone'], ['Hostname', 'hostname']] as Array<[string, string]>) {
      if (data[key]) lines.push(`${label}: ${data[key]}`)
    }
  } catch {
    lines.push(tr('Geolocalización: sin datos', 'Geolocation: no data'))
  }
  try {
    const rdap = await json(`https://rdap.org/ip/${ip}`) as { name?: string; handle?: string; startAddress?: string; endAddress?: string }
    if (rdap.name || rdap.handle) lines.push(`Red: ${rdap.name ?? rdap.handle}`)
    if (rdap.startAddress) lines.push(`Rango: ${rdap.startAddress} - ${rdap.endAddress ?? '?'}`)
  } catch {
    lines.push(tr('RDAP: sin datos', 'RDAP: no data'))
  }
  return lines
}

async function emailFacts(email: string): Promise<string[]> {
  const lines: string[] = []
  const [local, domain] = email.split('@') as [string, string]
  const mx = await dns.resolveMx(domain).catch(() => [])
  if (mx.length) lines.push(`Proveedor: ${mx.map(record => record.exchange).join(', ')}`)
  const hash = createHash('md5').update(email.trim().toLowerCase()).digest('hex')
  const avatar = await status(`https://www.gravatar.com/avatar/${hash}?d=404`)
  lines.push(avatar === 200 ? tr('Gravatar: tiene cuenta', 'Gravatar: has an account') : tr('Gravatar: sin avatar público', 'Gravatar: no public avatar'))
  const exposed = await status(`https://api.xposedornot.com/v1/check-email/${encodeURIComponent(email)}`)
  if (typeof exposed === 'number') lines.push(exposed === 200 ? tr('Filtraciones: la API responde con datos', 'Breaches: the API returns data') : tr('Filtraciones: sin coincidencia pública', 'Breaches: no public match'))
  lines.push(`Correo local: ${local}`)
  return lines
}

async function usernameFacts(username: string): Promise<string[]> {
  const lines: string[] = []
  const queue = [...USERNAME_SITES]
  const workers = Array.from({ length: 6 }, async () => {
    for (;;) {
      const site = queue.shift()
      if (!site) return
      const url = site.url.replace('{u}', encodeURIComponent(username))
      const code = await status(url)
      const found = code === 200
      lines.push(`${found ? 'SÍ' : 'no'} ${site.name}: ${url} (${code})`)
    }
  })
  await Promise.all(workers)
  return lines.sort((a, b) => (a.startsWith('SÍ') === b.startsWith('SÍ') ? a.localeCompare(b) : a.startsWith('SÍ') ? -1 : 1))
}

function phoneFacts(raw: string): string[] {
  const digits = raw.replace(/[^\d]/g, '')
  const match = PHONE_PREFIXES.find(([prefix]) => digits.startsWith(prefix))
  const lines = [`Número normalizado: +${digits}`]
  if (match) lines.push(`País probable: ${match[1]}`)
  lines.push(`Longitud: ${digits.length} dígitos`)
  if (digits.length < 8 || digits.length > 15) lines.push(tr('Aviso: la longitud no cuadra con un teléfono real.', 'Warning: the length does not look like a real phone number.'))
  return lines
}

function discordFacts(id: string): string[] {
  const snowflake = BigInt(id)
  const created = new Date(Number(snowflake >> 22n) + 1420070400000)
  return [
    `Cuenta creada: ${created.toISOString().slice(0, 19).replace('T', ' ')} UTC`,
    `Servidor de origen (worker): ${(snowflake >> 22n) & 31n}`,
    `Enlace: https://discord.com/users/${id}`,
  ]
}

function walletFacts(address: string): string[] {
  const text = address.trim()
  if (/^(0x)?[0-9a-f]{40}$/i.test(text)) {
    const normalized = text.startsWith('0x') ? text : `0x${text}`
    return [`Red: Ethereum/EVM`, `Dirección: ${normalized}`, `Explorador: https://etherscan.io/address/${normalized}`]
  }
  return [`Red: Bitcoin`, `Dirección: ${text}`, `Explorador: https://blockchair.com/bitcoin/address/${text}`]
}

export function catalogFor(query: string, target: string): string {
  const word = query.toLowerCase().trim()
  const chosen = Object.entries(CATALOG).filter(([category]) => !word || category.includes(word) || word.includes(category))
  const groups = chosen.length > 0 ? chosen : Object.entries(CATALOG)
  return groups.map(([category, links]) => {
    const filled = links.map(link => '- ' + link.replace(/\{target\}/g, encodeURIComponent(target)).replace(/\{md5\}/g, createHash('md5').update(target.trim().toLowerCase()).digest('hex')))
    return `## ${category}\n${filled.join('\n')}`
  }).join('\n\n')
}

export const osintLookup: Tool = {
  kind: 'read',
  schema: {
    name: 'osint_lookup',
    description:
      'Passive OSINT on one public target: email, domain, IP, username, phone, Discord id or crypto address. ' +
      'Returns DNS, registration, geolocation, public profiles and links to check by hand. ' +
      'It does not attack, guess passwords or log in anywhere.',
    input_schema: {
      type: 'object',
      properties: { target: { type: 'string', description: 'The email, domain, IP, username, phone, Discord id or wallet address.' } },
      required: ['target'],
    },
  },
  paths: () => [],
  async run(input) {
    const target = clean(String(input.target ?? ''))
    if (!target) return { text: tr('Falta el objetivo.', 'The target is missing.'), isError: true }
    const kind = detect(target)
    let facts: string[] = []
    try {
      if (kind === 'domain') facts = await domainFacts(target)
      else if (kind === 'ip') facts = await ipFacts(target)
      else if (kind === 'email') facts = await emailFacts(target)
      else if (kind === 'username') facts = await usernameFacts(target)
      else if (kind === 'phone') facts = phoneFacts(target)
      else if (kind === 'discord') facts = discordFacts(target)
      else if (kind === 'wallet') facts = walletFacts(target)
    } catch (error) {
      facts = [tr(`La consulta falló: ${error instanceof Error ? error.message : String(error)}`, `The lookup failed: ${error instanceof Error ? error.message : String(error)}`)]
    }
    const header = `${tr('Objetivo', 'Target')}: ${target} (${kind})\n`
    const body = facts.length > 0 ? facts.join('\n') : tr('Sin datos públicos con ese formato.', 'No public data for that format.')
    return { text: header + body + '\n\n' + tr('Enlaces para mirar a mano:', 'Links to check by hand:') + '\n' + catalogFor('', target) }
  },
}

export const osintCatalog: Tool = {
  kind: 'read',
  schema: {
    name: 'osint_catalog',
    description: 'Public OSINT resources by category (search engines, dorks, domains, IP, email, leaks, crypto, threats, people), with the target filled in.',
    input_schema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: 'What to search for.' },
        category: { type: 'string', description: 'Optional category: buscadores, dorks, redes, dominios, ip, email, filtraciones, cripto, amenazas, personas.' },
      },
      required: ['target'],
    },
  },
  paths: () => [],
  async run(input) {
    const target = clean(String(input.target ?? ''))
    if (!target) return { text: tr('Falta el objetivo.', 'The target is missing.'), isError: true }
    return { text: catalogFor(String(input.category ?? ''), target) }
  },
}
