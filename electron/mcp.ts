import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import fs from 'node:fs'
import { tr } from './i18n'
import { userPath, writeFileAtomic } from './paths'
import type { Tool } from './tools'

/**
 * Conectores MCP (Model Context Protocol), como los de demon-gpt: un servidor
 * local por comando o uno remoto por URL. La app habla JSON-RPC con ellos y
 * expone sus herramientas al modelo con mcp_tools y mcp_call.
 */

export interface McpServerConfig {
  url?: string
  command?: string
  args?: string[]
  headers?: Record<string, string>
  enabled?: boolean
}

interface McpConfig {
  servers: Record<string, McpServerConfig>
}

interface McpToolInfo {
  name: string
  description?: string
  inputSchema?: Record<string, unknown>
}

const PROTOCOL = '2024-11-05'
const INIT_TIMEOUT = 25_000
const CALL_TIMEOUT = 120_000
const NAME_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/

function configFile(): string {
  return userPath('mcp.json')
}

function readConfig(): McpConfig {
  try {
    const parsed = JSON.parse(fs.readFileSync(configFile(), 'utf8')) as McpConfig
    return { servers: parsed?.servers && typeof parsed.servers === 'object' ? parsed.servers : {} }
  } catch {
    return { servers: {} }
  }
}

function writeConfig(config: McpConfig): void {
  writeFileAtomic(configFile(), JSON.stringify(config, null, 2))
}

/** Un servidor conectado: proceso local o URL remota, con su id de sesión. */
class Client {
  private child: ChildProcessWithoutNullStreams | null = null
  private buffer = ''
  private nextId = 1
  private pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }>()
  private sessionId = ''
  private ready: Promise<void> | null = null
  tools: McpToolInfo[] = []
  name = ''

  constructor(readonly server: string, readonly config: McpServerConfig) {}

  private debug(line: string): void {
    try {
      fs.appendFileSync(userPath('mcp.log'), `${new Date().toISOString()} [${this.server}] ${line}\n`)
    } catch {
      // el registro nunca debe romper una llamada
    }
  }

  private start(): void {
    if (this.child || !this.config.command) return
    const child = spawn(this.config.command, this.config.args ?? [], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      env: process.env,
    })
    this.child = child
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => this.onData(chunk))
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => this.debug(chunk.trim().slice(0, 500)))
    child.on('exit', code => {
      this.debug(`salio con ${code ?? '?'}`)
      this.child = null
      this.ready = null
      for (const [, item] of this.pending) {
        clearTimeout(item.timer)
        item.reject(new Error(tr('El servidor MCP se cerró.', 'The MCP server exited.')))
      }
      this.pending.clear()
    })
  }

  private onData(chunk: string): void {
    this.buffer += chunk
    let newline = this.buffer.indexOf('\n')
    while (newline >= 0) {
      const line = this.buffer.slice(0, newline).trim()
      this.buffer = this.buffer.slice(newline + 1)
      if (line) this.onLine(line)
      newline = this.buffer.indexOf('\n')
    }
  }

  private onLine(line: string): void {
    let message: { id?: number; result?: unknown; error?: { message?: string }; method?: string }
    try {
      message = JSON.parse(line)
    } catch {
      return
    }
    if (message.method) {
      // Notificaciones del servidor: no hay nada que responder.
      if (typeof message.id === 'number' && message.method === 'ping') this.write({ jsonrpc: '2.0', id: message.id, result: {} })
      return
    }
    if (typeof message.id !== 'number') return
    const item = this.pending.get(message.id)
    if (!item) return
    this.pending.delete(message.id)
    clearTimeout(item.timer)
    if (message.error) item.reject(new Error(message.error.message ?? tr('Error del servidor MCP.', 'MCP server error.')))
    else item.resolve(message.result)
  }

  private write(payload: Record<string, unknown>): void {
    this.start()
    if (!this.child) throw new Error(tr('El servidor MCP no tiene comando.', 'The MCP server has no command.'))
    this.child.stdin.write(`${JSON.stringify(payload)}\n`)
  }

  private async http(payload: Record<string, unknown>): Promise<unknown> {
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...this.config.headers,
      ...this.sessionId ? { 'mcp-session-id': this.sessionId } : {},
    }
    const res = await fetch(this.config.url!, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(CALL_TIMEOUT),
      redirect: 'error',
    })
    const session = res.headers.get('mcp-session-id')
    if (session) this.sessionId = session
    const text = await res.text()
    if (!res.ok) throw new Error(tr(`El servidor MCP respondió ${res.status}.`, `The MCP server answered ${res.status}.`))
    if ((res.headers.get('content-type') ?? '').includes('text/event-stream')) {
      for (const line of text.split(/\r?\n/)) {
        const data = line.startsWith('data:') ? line.slice(5).trim() : ''
        if (!data || data === '[DONE]') continue
        try {
          const parsed = JSON.parse(data) as { result?: unknown; error?: { message?: string } }
          if (parsed.error) throw new Error(parsed.error.message ?? 'error')
          return parsed.result
        } catch {
          continue
        }
      }
      throw new Error(tr('El servidor MCP no devolvió resultado.', 'The MCP server returned no result.'))
    }
    const parsed = JSON.parse(text) as { result?: unknown; error?: { message?: string } }
    if (parsed.error) throw new Error(parsed.error.message ?? tr('Error del servidor MCP.', 'MCP server error.'))
    return parsed.result
  }

  private request(method: string, params: Record<string, unknown>, timeout: number): Promise<unknown> {
    const id = this.nextId++
    const payload = { jsonrpc: '2.0', id, method, params }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(tr('El servidor MCP no contestó a tiempo.', 'The MCP server did not answer in time.')))
      }, timeout)
      this.pending.set(id, { resolve, reject, timer })
      try {
        this.write(payload)
      } catch (error) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
  }

  private async httpRequest(method: string, params: Record<string, unknown>): Promise<unknown> {
    const result = await this.http({ jsonrpc: '2.0', id: this.nextId++, method, params })
    return result
  }

  private call(method: string, params: Record<string, unknown>, timeout = CALL_TIMEOUT): Promise<unknown> {
    return this.config.url ? this.httpRequest(method, params) : this.request(method, params, timeout)
  }

  async connect(): Promise<void> {
    if (this.ready) return this.ready
    this.ready = (async () => {
      const started = Date.now()
      this.name = this.server
      const result = await this.call('initialize', {
        protocolVersion: PROTOCOL,
        capabilities: { tools: {} },
        clientInfo: { name: 'AbyssCode', version: '1.0.0' },
      }, INIT_TIMEOUT) as { serverInfo?: { name?: string } } | undefined
      if (result?.serverInfo?.name) this.name = `${this.server} (${result.serverInfo.name})`
      // Handshake finished.
      if (!this.config.url) this.write({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} })
      else await this.http({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} }).catch(() => undefined)
      const list = await this.call('tools/list', {}, INIT_TIMEOUT) as { tools?: McpToolInfo[] }
      this.tools = Array.isArray(list?.tools) ? list!.tools! : []
      this.debug(`conectado en ${Date.now() - started} ms, ${this.tools.length} herramientas`)
    })()
    try {
      await this.ready
    } catch (error) {
      this.ready = null
      throw error
    }
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<string> {
    await this.connect()
    const result = await this.call('tools/call', { name, arguments: args }) as {
      content?: Array<{ type?: string; text?: string }>
      isError?: boolean
    }
    const text = (result?.content ?? [])
      .map(part => (part.type === 'text' ? part.text ?? '' : `[${part.type ?? 'contenido'}]`))
      .join('\n')
      .trim()
    const out = text || tr('(sin salida)', '(no output)')
    return result?.isError ? `${tr('El servidor MCP marcó un error:', 'The MCP server reported an error:')}\n${out}` : out
  }

  close(): void {
    this.child?.kill()
    this.child = null
    this.ready = null
  }
}

const clients = new Map<string, Client>()

function clientFor(name: string): Client {
  const config = readConfig().servers[name]
  if (!config) throw new Error(tr(`No hay un servidor MCP llamado "${name}".`, `There is no MCP server named "${name}".`))
  if (config.enabled === false) throw new Error(tr(`El servidor MCP "${name}" está desactivado.`, `The MCP server "${name}" is disabled.`))
  let client = clients.get(name)
  if (!client) {
    client = new Client(name, config)
    clients.set(name, client)
  }
  return client
}

export function closeMcp(): void {
  for (const [, client] of clients) client.close()
  clients.clear()
}

/** Nombres y descripciones de los servidores configurados, sin conectar. */
export function mcpSummary(): string {
  const servers = readConfig().servers
  const names = Object.keys(servers)
  if (names.length === 0) return tr('No hay conectores MCP configurados.', 'No MCP connectors configured.')
  return names.map(name => {
    const server = servers[name]!
    const where = server.url ? server.url : `${server.command ?? ''} ${(server.args ?? []).join(' ')}`.trim()
    return `- ${name}: ${where}${server.enabled === false ? tr(' (desactivado)', ' (disabled)') : ''}`
  }).join('\n')
}

export const mcpAdd: Tool = {
  kind: 'write',
  schema: {
    name: 'mcp_add',
    description:
      'Add an MCP connector: a local server by command (for example npx with a package) or a remote one by https URL. ' +
      'After adding, use mcp_test and mcp_tools to see what it offers.',
    input_schema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Short lowercase name: letters, digits, - and _.' },
        command: { type: 'string', description: 'Executable for a local server, e.g. "npx" or "uvx".' },
        args: { type: 'array', items: { type: 'string' }, description: 'Arguments for the command. Optional.' },
        url: { type: 'string', description: 'https URL of a remote server. Use instead of command.' },
        authorization: { type: 'string', description: 'Bearer token for a remote server. Optional.' },
      },
      required: ['name'],
    },
  },
  paths: () => [],
  async run(input) {
    const name = String(input.name ?? '').trim().toLowerCase()
    const command = String(input.command ?? '').trim()
    const url = String(input.url ?? '').trim()
    const args = Array.isArray(input.args) ? input.args.map(item => String(item)) : []
    if (!NAME_RE.test(name)) {
      return { text: tr('Nombre no válido: minúsculas, números, - y _ (máximo 40).', 'Invalid name: lowercase, digits, - and _ (up to 40).'), isError: true }
    }
    if (Boolean(url) === Boolean(command)) {
      return { text: tr('Pon un comando (servidor local) o una URL (remoto), no los dos.', 'Give a command (local server) or a URL (remote), not both.'), isError: true }
    }
    if (url && !/^https?:\/\//i.test(url)) {
      return { text: tr('La URL debe empezar por http:// o https://.', 'The URL must start with http:// or https://.'), isError: true }
    }
    const config = readConfig()
    if (config.servers[name]) return { text: tr(`Ya existe un conector llamado ${name}.`, `A connector named ${name} already exists.`), isError: true }
    const token = String(input.authorization ?? '').trim()
    config.servers[name] = url
      ? { url, ...token ? { headers: { Authorization: token.startsWith('Bearer ') ? token : `Bearer ${token}` } } : {} }
      : { command, args }
    writeConfig(config)
    return { text: tr(`Conector ${name} guardado. Compruébalo con mcp_test.`, `Connector ${name} saved. Check it with mcp_test.`) }
  },
}

export const mcpList: Tool = {
  kind: 'read',
  schema: {
    name: 'mcp_list',
    description: 'List the configured MCP connectors and where they point.',
    input_schema: { type: 'object', properties: {} },
  },
  paths: () => [],
  async run() {
    return { text: mcpSummary() }
  },
}

export const mcpRemove: Tool = {
  kind: 'write',
  schema: {
    name: 'mcp_remove',
    description: 'Remove an MCP connector by name.',
    input_schema: {
      type: 'object',
      properties: { name: { type: 'string', description: 'Connector name.' } },
      required: ['name'],
    },
  },
  paths: () => [],
  async run(input) {
    const name = String(input.name ?? '').trim().toLowerCase()
    const config = readConfig()
    if (!config.servers[name]) return { text: tr(`No existe el conector ${name}.`, `Connector ${name} does not exist.`), isError: true }
    delete config.servers[name]
    writeConfig(config)
    clients.get(name)?.close()
    clients.delete(name)
    return { text: tr(`Conector ${name} borrado.`, `Connector ${name} removed.`) }
  },
}

export const mcpTest: Tool = {
  kind: 'read',
  schema: {
    name: 'mcp_test',
    description: 'Connect to an MCP connector and report whether it answers and how many tools it exposes.',
    input_schema: {
      type: 'object',
      properties: { name: { type: 'string', description: 'Connector name.' } },
      required: ['name'],
    },
  },
  paths: () => [],
  async run(input) {
    const name = String(input.name ?? '').trim().toLowerCase()
    const started = Date.now()
    try {
      const client = clientFor(name)
      await client.connect()
      const ms = Date.now() - started
      return {
        text: tr(
          `Conectado (${ms} ms). ${client.tools.length} herramientas.`,
          `Connected (${ms} ms). ${client.tools.length} tools.`,
        ),
      }
    } catch (error) {
      return {
        text: tr(
          `No conecta: ${error instanceof Error ? error.message : String(error)}`,
          `Cannot connect: ${error instanceof Error ? error.message : String(error)}`,
        ),
        isError: true,
      }
    }
  },
}

export const mcpTools: Tool = {
  kind: 'read',
  schema: {
    name: 'mcp_tools',
    description: 'List the tools an MCP connector exposes, with the arguments each one takes.',
    input_schema: {
      type: 'object',
      properties: {
        server: { type: 'string', description: 'Connector name.' },
        filter: { type: 'string', description: 'Only tools whose name or description contains this text. Optional.' },
      },
      required: ['server'],
    },
  },
  paths: () => [],
  async run(input) {
    const server = String(input.server ?? '').trim().toLowerCase()
    const filter = String(input.filter ?? '').trim().toLowerCase()
    try {
      const client = clientFor(server)
      await client.connect()
      const tools = client.tools.filter(tool => !filter || `${tool.name} ${tool.description ?? ''}`.toLowerCase().includes(filter))
      if (tools.length === 0) return { text: tr('Ese conector no expone herramientas con ese filtro.', 'That connector exposes no tools matching that filter.') }
      return {
        text: tools.map(tool => {
          const schema = tool.inputSchema as { properties?: Record<string, unknown>; required?: string[] } | undefined
          const args = Object.keys(schema?.properties ?? {})
          return `- ${tool.name}(${args.join(', ')}): ${(tool.description ?? '').slice(0, 200)}`
        }).join('\n'),
      }
    } catch (error) {
      return { text: error instanceof Error ? error.message : String(error), isError: true }
    }
  },
}

export const mcpCall: Tool = {
  kind: 'exec',
  schema: {
    name: 'mcp_call',
    description: 'Call one tool of an MCP connector. Check mcp_tools first for the exact name and arguments.',
    input_schema: {
      type: 'object',
      properties: {
        server: { type: 'string', description: 'Connector name.' },
        tool: { type: 'string', description: 'Tool name inside that connector.' },
        args: { type: 'object', description: 'Arguments object for the tool.' },
      },
      required: ['server', 'tool'],
    },
  },
  paths: () => [],
  async run(input) {
    const server = String(input.server ?? '').trim().toLowerCase()
    const tool = String(input.tool ?? '').trim()
    const args = input.args && typeof input.args === 'object' && !Array.isArray(input.args) ? input.args as Record<string, unknown> : {}
    if (!tool) return { text: tr('Falta el nombre de la herramienta.', 'The tool name is missing.'), isError: true }
    try {
      const client = clientFor(server)
      return { text: await client.callTool(tool, args) }
    } catch (error) {
      return { text: error instanceof Error ? error.message : String(error), isError: true }
    }
  },
}
