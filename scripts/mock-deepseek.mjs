// Local stand-in for the DeepSeek API, used to test AbyssCode without a real key.
// Speaks the same Messages wire format (SSE streaming, thinking, tool_use) and
// checks that every request AbyssCode sends is well formed.
//
//   node scripts/mock-deepseek.mjs [port]
//   ABYSS_API_BASE=http://127.0.0.1:8787 → point the app at it

import fs from 'node:fs'
import http from 'node:http'

const PORT = Number(process.argv[2] ?? 8787)
const VALID_KEY = /^sk-test-/
const LOG = process.env.MOCK_LOG

function log(entry) {
  if (LOG) fs.appendFileSync(LOG, `${JSON.stringify(entry)}\n`)
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

/** Problems with the request shape that the real API would reject. */
function validate(body) {
  const problems = []
  if (typeof body.model !== 'string') problems.push('model missing')
  if (body.stream !== true) problems.push('stream must be true')
  if (!Number.isInteger(body.max_tokens)) problems.push('max_tokens missing')
  if (!Array.isArray(body.messages) || body.messages.length === 0) problems.push('messages empty')
  if (body.thinking?.type === 'enabled' && !['low', 'high', 'max'].includes(body.output_config?.effort)) problems.push('effort missing')
  let pending = new Set()
  body.messages?.forEach((m, i) => {
    if (i === 0 && m.role !== 'user') problems.push('first message must be user')
    if (i > 0 && body.messages[i - 1].role === m.role) problems.push(`two ${m.role} messages in a row at ${i}`)
    for (const block of m.content ?? []) {
      if (block.type === 'text' && !block.text) problems.push(`empty text block at ${i}`)
      if ('meta' in m) problems.push('meta leaked into request')
    }
    if (m.role === 'assistant') pending = new Set(m.content.filter(b => b.type === 'tool_use').map(b => b.id))
    if (m.role === 'user') {
      const results = m.content.filter(b => b.type === 'tool_result')
      for (const r of results) if (!pending.delete(r.tool_use_id)) problems.push(`orphan tool_result ${r.tool_use_id}`)
      if (pending.size) problems.push('tool_use without result')
      pending = new Set()
    }
  })
  return problems
}

/** What the user typed in their last message (attached files excluded). */
function lastUserText(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    const typed = m.role === 'user' ? m.content.find(b => b.type === 'text' && !b.text.startsWith('<archivo')) : null
    if (typed) return typed.text
  }
  return ''
}

/** Tool calls made since the last plain user message. */
function toolsSinceUser(messages) {
  const names = []
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    if (m.role === 'user' && m.content.some(b => b.type === 'text')) break
    if (m.role === 'assistant') for (const b of m.content) if (b.type === 'tool_use') names.unshift(b.name)
  }
  return names
}

const PLUGIN = `\`\`\`lua
return {
  id = "comentarios-claros",
  name = { en = "Clear Comments", es = "Comentarios Claros" },
  version = "1.0.0",
  author = "tokkyo",
  description = {
    en = "Writes helpful code comments.",
    es = "Escribe comentarios útiles en el código.",
  },
  type = "behavior",
  instructions = [[
Cuando escribas código, añade comentarios breves que expliquen el porqué de las partes no obvias.
]],
  commands = {
    {
      name = { en = "comment", es = "comenta" },
      description = { en = "Comment the main file", es = "Comenta el archivo principal" },
      prompt = { en = "Add helpful comments to the project's main file.", es = "Añade comentarios útiles al archivo principal del proyecto." },
    },
  },
}
\`\`\``

/** Decide the reply: a list of blocks ({type:'thinking'|'text'|'tool_use'}). */
function plan(body) {
  const system = body.system ?? ''
  const messages = body.messages
  const user = lastUserText(messages)
  const done = toolsSinceUser(messages)
  const thinking = body.thinking?.type === 'enabled'

  if (system.includes('Generas títulos')) return [{ type: 'text', text: user.includes('hello') ? 'Script hola en Python' : 'Chat de prueba' }]

  if (system.includes('subagente de AbyssCode')) {
    if (!done.includes('read_file')) {
      return [
        { type: 'thinking', text: 'Debo leer el archivo creado y ejecutarlo.' },
        { type: 'tool_use', name: 'read_file', input: { path: 'hello.py' } },
      ]
    }
    return [{ type: 'text', text: 'Leí hello.py y la salida coincide con lo pedido.\n\nVEREDICTO: APROBADO' }]
  }

  if (system.includes('BUILD PLUGIN')) {
    if (/crear un plugin|create a plugin/i.test(user)) {
      return [{ type: 'text', text: '¡Vamos a crear tu plugin! Dime:\n\n1. ¿De qué trata el plugin y para qué lo quieres?\n2. ¿Qué debe hacer AbyssCode siempre cuando esté activo?' }]
    }
    return [{ type: 'text', text: `Aquí tienes tu plugin:\n\n${PLUGIN}\n\nPulsa **Instalar plugin** para activarlo.` }]
  }

  if (/lento/i.test(user)) {
    if (!done.includes('run_command')) {
      return [{ type: 'tool_use', name: 'run_command', input: { command: 'Start-Sleep -Seconds 30; Write-Output fin' } }]
    }
    return [{ type: 'text', text: 'Terminado.' }]
  }

  if (/hello\.py/i.test(user)) {
    if (!done.includes('write_file')) {
      return [
        ...(thinking ? [{ type: 'thinking', text: 'El usuario quiere un script en Python que imprima un saludo. Lo creo y luego lo ejecuto para comprobarlo.' }] : []),
        { type: 'text', text: 'Creo el script y lo ejecuto para comprobar que funciona.' },
        { type: 'tool_use', name: 'write_file', input: { path: 'hello.py', content: "print('hola desde AbyssCode')\n" } },
      ]
    }
    if (!done.includes('run_command')) {
      return [{ type: 'tool_use', name: 'run_command', input: { command: 'python hello.py' } }]
    }
    return [{ type: 'text', text: 'Listo. Creé `hello.py` y lo ejecuté:\n\n```python\nprint(\'hola desde AbyssCode\')\n```\n\nLa salida fue `hola desde AbyssCode`.' }]
  }

  return [
    ...(thinking ? [{ type: 'thinking', text: 'Respondo de forma breve y directa.' }] : []),
    { type: 'text', text: `Soy **AbyssCode**. Recibí: _${user.slice(0, 120)}_\n\n- Leo y escribo archivos\n- Ejecuto comandos\n\n\`\`\`js\nconsole.log('AbyssCode')\n\`\`\`` },
  ]
}

async function stream(res, blocks, model) {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
  const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
  send('message_start', { message: { id: `msg_${Date.now()}`, type: 'message', role: 'assistant', model, content: [], usage: { input_tokens: 120, output_tokens: 0 } } })
  let index = 0
  let toolUsed = false
  for (const block of blocks) {
    if (block.type === 'thinking') {
      send('content_block_start', { index, content_block: { type: 'thinking', thinking: '' } })
      for (const word of block.text.split(/(?<= )/)) {
        send('content_block_delta', { index, delta: { type: 'thinking_delta', thinking: word } })
        await sleep(12)
      }
      send('content_block_delta', { index, delta: { type: 'signature_delta', signature: 'sig-mock' } })
    } else if (block.type === 'text') {
      send('content_block_start', { index, content_block: { type: 'text', text: '' } })
      for (const piece of block.text.match(/.{1,6}/gs) ?? []) {
        send('content_block_delta', { index, delta: { type: 'text_delta', text: piece } })
        await sleep(8)
      }
    } else {
      toolUsed = true
      const id = `toolu_${Math.random().toString(36).slice(2, 10)}`
      send('content_block_start', { index, content_block: { type: 'tool_use', id, name: block.name, input: {} } })
      const json = JSON.stringify(block.input)
      for (const piece of json.match(/.{1,10}/gs) ?? []) send('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: piece } })
    }
    send('content_block_stop', { index })
    index++
  }
  send('message_delta', { delta: { stop_reason: toolUsed ? 'tool_use' : 'end_turn' }, usage: { output_tokens: 42 } })
  send('message_stop', {})
  res.end()
}

const server = http.createServer(async (req, res) => {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const raw = Buffer.concat(chunks).toString('utf8')

  if (req.method === 'GET' && req.url === '/models') {
    const key = (req.headers.authorization ?? '').replace(/^Bearer /, '')
    if (!VALID_KEY.test(key)) {
      res.writeHead(401, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ error: { message: 'Authentication Fails', type: 'authentication_error' } }))
    }
    res.writeHead(200, { 'content-type': 'application/json' })
    return res.end(JSON.stringify({ object: 'list', data: [{ id: 'deepseek-flash' }, { id: 'deepseek-v4-pro' }] }))
  }

  if (req.method === 'POST' && req.url === '/anthropic/v1/messages') {
    if (!VALID_KEY.test(String(req.headers['x-api-key'] ?? ''))) {
      res.writeHead(401, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ error: { message: 'Authentication Fails', type: 'authentication_error' } }))
    }
    let body
    try { body = JSON.parse(raw) } catch {
      res.writeHead(400)
      return res.end('bad json')
    }
    const problems = validate(body)
    const images = body.messages.flatMap(m => m.content).filter(b => b.type === 'image').length
    const files = body.messages.flatMap(m => m.content).filter(b => b.type === 'text' && b.text.startsWith('<archivo')).length
    log({ at: Date.now(), model: body.model, effort: body.output_config?.effort ?? 'off', system: body.system?.slice(0, 80), turns: body.messages.length, tools: body.tools?.length ?? 0, images, files, problems })
    if (problems.length) {
      res.writeHead(400, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ error: { type: 'invalid_request_error', message: problems.join('; ') } }))
    }
    return stream(res, plan(body), body.model)
  }

  res.writeHead(404)
  res.end()
})

server.listen(PORT, '127.0.0.1', () => console.log(`mock DeepSeek API on http://127.0.0.1:${PORT}`))
