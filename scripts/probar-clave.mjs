// Prueba tu clave real de DeepSeek con el mismo formato que usa AbyssCode.
// La clave se escribe oculta y nunca se muestra ni se guarda.
//
//   node scripts/probar-clave.mjs

import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'
import { fileURLToPath } from 'node:url'
import { EventSourceParserStream } from 'eventsource-parser/stream'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const API = 'https://api.deepseek.com'

function askHidden(question) {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true })
    rl._writeToOutput = text => {
      // Only the question is printed; what you type stays hidden.
      if (text.includes(question)) rl.output.write(question)
    }
    rl.question(question, answer => {
      rl.close()
      process.stdout.write('\n')
      resolve(answer.trim())
    })
  })
}

const results = []
function report(name, ok, detail = '') {
  results.push(ok)
  console.log(`${ok ? 'OK   ' : 'FALLA'}  ${name}${detail ? `  →  ${detail}` : ''}`)
}

async function stream(key, body) {
  const res = await fetch(`${API}/anthropic/v1/messages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ stream: true, max_tokens: 4000, ...body }),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`)
  const blocks = []
  const json = new Map()
  let stop = ''
  const events = res.body.pipeThrough(new TextDecoderStream()).pipeThrough(new EventSourceParserStream())
  for await (const frame of events) {
    const e = JSON.parse(frame.data)
    if (e.type === 'content_block_start') {
      const b = e.content_block
      blocks[e.index] = b.type === 'tool_use' ? { ...b, input: {} } : b.type === 'thinking' ? { type: 'thinking', thinking: '' } : { type: 'text', text: '' }
    } else if (e.type === 'content_block_delta') {
      const b = blocks[e.index]
      const d = e.delta
      if (d.type === 'text_delta') b.text += d.text
      else if (d.type === 'thinking_delta') b.thinking += d.thinking
      else if (d.type === 'signature_delta') b.signature = (b.signature ?? '') + d.signature
      else if (d.type === 'input_json_delta') json.set(e.index, (json.get(e.index) ?? '') + d.partial_json)
    } else if (e.type === 'content_block_stop' && blocks[e.index]?.type === 'tool_use') {
      blocks[e.index].input = JSON.parse(json.get(e.index) || '{}')
    } else if (e.type === 'message_delta' && e.delta?.stop_reason) {
      stop = e.delta.stop_reason
    } else if (e.type === 'error') {
      throw new Error(e.error?.message ?? 'error en el stream')
    }
  }
  return { blocks: blocks.filter(Boolean), stop }
}

const text = r => r.blocks.filter(b => b.type === 'text').map(b => b.text).join('').trim()
const thought = r => r.blocks.some(b => b.type === 'thinking' && b.thinking)

const key = process.env.DEEPSEEK_API_KEY || await askHidden('Pega tu clave de DeepSeek (no se verá): ')
if (!key) {
  console.log('No escribiste ninguna clave.')
  process.exit(1)
}

// 1. Modelos de la cuenta
let models = []
try {
  const res = await fetch(`${API}/models`, { headers: { authorization: `Bearer ${key}` } })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  models = (await res.json()).data.map(m => m.id)
  report('La clave funciona y lista modelos', true, models.join(', '))
} catch (error) {
  report('La clave funciona y lista modelos', false, error.message)
  process.exit(1)
}

const flash = models.includes('deepseek-flash') ? 'deepseek-flash' : models[0]
const pro = models.includes('deepseek-v4-pro') ? 'deepseek-v4-pro' : models[0]

// 2. Texto con razonamiento
try {
  const r = await stream(key, { model: flash, thinking: { type: 'enabled' }, output_config: { effort: 'high' }, messages: [{ role: 'user', content: [{ type: 'text', text: 'Responde solo con la palabra: listo' }] }] })
  report(`Texto con razonamiento (${flash}, esfuerzo alto)`, text(r).length > 0, `razonó: ${thought(r) ? 'sí' : 'no'} · respuesta: ${text(r).slice(0, 60)}`)
} catch (error) {
  report(`Texto con razonamiento (${flash})`, false, error.message)
}

// 3. Herramientas: pedir un archivo, devolver el resultado y obtener la respuesta final
try {
  const tools = [{ name: 'read_file', description: 'Read a text file.', input_schema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] } }]
  const messages = [{ role: 'user', content: [{ type: 'text', text: 'Usa la herramienta read_file con path "nota.txt" y dime qué dice.' }] }]
  const first = await stream(key, { model: flash, thinking: { type: 'enabled' }, output_config: { effort: 'low' }, tools, messages })
  const use = first.blocks.find(b => b.type === 'tool_use')
  report('Llama a una herramienta', Boolean(use) && first.stop === 'tool_use', use ? `${use.name}(${JSON.stringify(use.input)})` : `stop: ${first.stop}`)
  if (use) {
    messages.push({ role: 'assistant', content: first.blocks })
    messages.push({ role: 'user', content: [{ type: 'tool_result', tool_use_id: use.id, content: [{ type: 'text', text: 'La nota dice: AbyssCode funciona.' }] }] })
    const second = await stream(key, { model: flash, thinking: { type: 'enabled' }, output_config: { effort: 'low' }, tools, messages })
    report('Usa el resultado de la herramienta', /funciona/i.test(text(second)), text(second).slice(0, 80))
  }
} catch (error) {
  report('Herramientas', false, error.message)
}

// 4. Modelo Pro sin razonamiento
try {
  const r = await stream(key, { model: pro, thinking: { type: 'disabled' }, messages: [{ role: 'user', content: [{ type: 'text', text: 'Responde solo con la palabra: listo' }] }] })
  report(`Modo rápido (${pro}, sin razonamiento)`, text(r).length > 0, text(r).slice(0, 60))
} catch (error) {
  report(`Modo rápido (${pro})`, false, error.message)
}

// 5. Imagen
try {
  const data = fs.readFileSync(path.join(ROOT, 'resources', 'icons', 'icon1.png')).toString('base64')
  const r = await stream(key, {
    model: flash,
    thinking: { type: 'disabled' },
    messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data } }, { type: 'text', text: '¿De qué colores es este logo? Responde en una frase.' }] }],
  })
  report(`Ve imágenes (${flash})`, text(r).length > 0, text(r).slice(0, 90))
} catch (error) {
  report(`Ve imágenes (${flash})`, false, error.message)
}

const failed = results.filter(ok => !ok).length
console.log(failed ? `\n${failed} prueba(s) fallaron.` : '\nTodo correcto: AbyssCode puede usar esta clave.')
