import type { EventSourceMessage } from 'eventsource-parser'
import { EventSourceParserStream } from 'eventsource-parser/stream'
import type { ContentBlock, Effort, TextBlock } from '../shared/types'
import { tr } from './i18n'
import { isLocal, localEndpoint } from './local'

/** `ABYSS_API_BASE` points development builds at a local mock server. */
const API_ROOT = (process.env.ABYSS_API_BASE || 'https://api.deepseek.com').replace(/\/+$/u, '')
const MESSAGES_URL = `${API_ROOT}/anthropic/v1/messages`
const MODELS_URL = `${API_ROOT}/models`
const IDLE_TIMEOUT_MS = 300_000
/** llama-server sends nothing while it reads a long prompt, which can take minutes on CPU-offloaded models. */
const LOCAL_IDLE_TIMEOUT_MS = 900_000
const RETRY_DELAYS_MS = [1_000, 3_000, 8_000]

export class ApiError extends Error {
  constructor(message: string, readonly code: string, readonly status?: number) {
    super(message)
  }

  get retryable(): boolean {
    return this.code === 'RATE_LIMIT' || this.code === 'SERVER' || this.code === 'NETWORK'
  }
}

export interface WireMessage {
  role: 'user' | 'assistant'
  content: ContentBlock[]
}

export interface ToolSchema {
  name: string
  description: string
  input_schema: Record<string, unknown>
}

export interface MessageRequest {
  model: string
  system: string
  messages: WireMessage[]
  tools?: ToolSchema[]
  effort: Effort
  maxTokens: number
}

export interface StreamHandlers {
  onBlockStart?(index: number, block: ContentBlock): void
  onDelta?(index: number, text: string): void
}

export interface MessageResult {
  content: ContentBlock[]
  stopReason: 'end_turn' | 'tool_use' | 'max_tokens' | 'stop_sequence' | string
  usage: { input: number; output: number }
}

function friendly(status: number, raw: string): ApiError {
  let detail = ''
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string } }
    detail = parsed.error?.message ?? ''
  } catch {
    detail = raw.slice(0, 200)
  }
  if (status === 401 || status === 403) {
    return new ApiError(tr('La clave de AbyssCode API no es válida. Revísala en Ajustes → Conexión.', 'The AbyssCode API key is not valid. Check it in Settings → Connection.'), 'AUTH', status)
  }
  if (status === 402) return new ApiError(tr('Tu cuenta de AbyssCode API no tiene saldo suficiente.', 'Your AbyssCode API account does not have enough balance.'), 'QUOTA', status)
  if (status === 429) {
    return new ApiError(tr('Demasiadas peticiones seguidas. Espera un momento y vuelve a intentarlo.', 'Too many requests in a row. Wait a moment and try again.'), 'RATE_LIMIT', status)
  }
  if (status >= 500) {
    return new ApiError(tr('El servidor del modelo está saturado o caído. Vuelve a intentarlo en un rato.', 'The model server is overloaded or down. Try again in a while.'), 'SERVER', status)
  }
  if (/context|too long|maximum.*tokens/i.test(detail)) {
    return new ApiError(tr('La conversación es demasiado larga para el modelo. Empieza un chat nuevo.', 'The conversation is too long for the model. Start a new chat.'), 'CONTEXT', status)
  }
  const suffix = detail ? `: ${detail}` : ''
  return new ApiError(tr(`El modelo rechazó la petición (${status})${suffix}`, `The model rejected the request (${status})${suffix}`), 'INVALID_REQUEST', status)
}

function aborted(): ApiError {
  return new ApiError(tr('Cancelado', 'Cancelled'), 'ABORTED')
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => {
      clearTimeout(timer)
      reject(aborted())
    }, { once: true })
  })
}

/** Where a request goes: DeepSeek, or llama-server's Anthropic-compatible endpoint for local models. */
interface Target {
  url: string
  headers: Record<string, string>
  local: boolean
}

async function targetFor(apiKey: string, model: string, signal: AbortSignal): Promise<Target> {
  if (!isLocal(model)) return { url: MESSAGES_URL, headers: { 'x-api-key': apiKey }, local: false }
  try {
    const { base, key } = await localEndpoint(model, signal)
    return { url: `${base}/v1/messages`, headers: { 'x-api-key': key, 'authorization': `Bearer ${key}` }, local: true }
  } catch (error) {
    if (signal.aborted) throw aborted()
    throw new ApiError(error instanceof Error ? error.message : String(error), 'LOCAL')
  }
}

function body(req: MessageRequest, target: Target): string {
  // Local models get no thinking options: llama-server follows the model's own chat template.
  const thinking = target.local ? {} : {
    thinking: { type: req.effort === 'off' ? 'disabled' : 'enabled' },
    ...req.effort === 'off' ? {} : { output_config: { effort: req.effort } },
  }
  return JSON.stringify({
    model: req.model,
    stream: true,
    max_tokens: req.maxTokens,
    system: req.system,
    messages: req.messages,
    ...thinking,
    ...req.tools && req.tools.length > 0 ? { tools: req.tools } : {},
  })
}

/** Stream one model reply. Retries rate limits, server errors and network failures before the first byte. */
export async function streamMessage(
  apiKey: string,
  req: MessageRequest,
  signal: AbortSignal,
  handlers: StreamHandlers = {},
): Promise<MessageResult> {
  const target = await targetFor(apiKey, req.model, signal)
  for (let attempt = 0; ; attempt++) {
    try {
      return await streamOnce(target, req, signal, handlers)
    } catch (error) {
      const err = error instanceof ApiError ? error : toApiError(error, signal, target.local)
      if (!err.retryable || attempt >= RETRY_DELAYS_MS.length || (err as ApiError & { started?: boolean }).started) throw err
      await wait(RETRY_DELAYS_MS[attempt]!, signal)
    }
  }
}

function toApiError(error: unknown, signal: AbortSignal, local = false): ApiError {
  if (signal.aborted) return aborted()
  const message = error instanceof Error ? error.message : String(error)
  if (local) {
    return new ApiError(tr(
      `El modelo local no responde (${message}). Vuelve a enviar el mensaje para reiniciarlo.`,
      `The local model is not responding (${message}). Send the message again to restart it.`,
    ), 'NETWORK')
  }
  return new ApiError(tr(
    `No se pudo conectar con el servidor del modelo (${message}). Revisa tu conexión a internet.`,
    `Could not reach the model server (${message}). Check your internet connection.`,
  ), 'NETWORK')
}

async function streamOnce(target: Target, req: MessageRequest, signal: AbortSignal, handlers: StreamHandlers): Promise<MessageResult> {
  const idle = new AbortController()
  const combined = AbortSignal.any([signal, idle.signal])
  let idleTimer: NodeJS.Timeout | undefined
  const touch = () => {
    clearTimeout(idleTimer)
    idleTimer = setTimeout(() => idle.abort(), target.local ? LOCAL_IDLE_TIMEOUT_MS : IDLE_TIMEOUT_MS)
  }

  let res: Response
  try {
    touch()
    res = await fetch(target.url, {
      method: 'POST',
      redirect: 'error',
      signal: combined,
      headers: {
        'content-type': 'application/json',
        'accept': 'text/event-stream',
        ...target.headers,
        'anthropic-version': '2023-06-01',
      },
      body: body(req, target),
    })
  } catch (error) {
    clearTimeout(idleTimer)
    if (idle.signal.aborted && !signal.aborted) throw new ApiError(tr('El modelo tardó demasiado en responder.', 'The model took too long to respond.'), 'NETWORK')
    throw toApiError(error, signal, target.local)
  }

  if (!res.ok || !res.body) {
    clearTimeout(idleTimer)
    throw friendly(res.status, await res.text().catch(() => ''))
  }

  const blocks: ContentBlock[] = []
  const toolJson = new Map<number, string>()
  const wireIndex = new Map<number, number>()
  let stopReason = ''
  let finished = false
  const usage = { input: 0, output: 0 }

  try {
    // Node's web streams are async-iterable; the DOM typings just do not say so.
    const events = res.body
      .pipeThrough(new TextDecoderStream())
      .pipeThrough(new EventSourceParserStream({ onComment: touch })) as unknown as AsyncIterable<EventSourceMessage>
    for await (const frame of events) {
      touch()
      let event: Record<string, any>
      try {
        event = JSON.parse(frame.data)
      } catch {
        continue
      }
      switch (event.type) {
        case 'message_start':
          usage.input = event.message?.usage?.input_tokens ?? 0
          break
        case 'content_block_start': {
          const raw = event.content_block ?? {}
          let block: ContentBlock
          if (raw.type === 'text') block = { type: 'text', text: raw.text ?? '' }
          else if (raw.type === 'thinking') block = { type: 'thinking', thinking: raw.thinking ?? '', ...raw.signature ? { signature: raw.signature } : {} }
          else if (raw.type === 'tool_use') block = { type: 'tool_use', id: raw.id, name: raw.name, input: {} }
          else break
          wireIndex.set(event.index, blocks.length)
          blocks.push(block)
          handlers.onBlockStart?.(blocks.length - 1, structuredClone(block))
          break
        }
        case 'content_block_delta': {
          const index = wireIndex.get(event.index)
          if (index === undefined) break
          const block = blocks[index]!
          const delta = event.delta ?? {}
          if (delta.type === 'text_delta' && block.type === 'text') {
            block.text += delta.text
            handlers.onDelta?.(index, delta.text)
          } else if (delta.type === 'thinking_delta' && block.type === 'thinking') {
            block.thinking += delta.thinking
            handlers.onDelta?.(index, delta.thinking)
          } else if (delta.type === 'signature_delta' && block.type === 'thinking') {
            block.signature = (block.signature ?? '') + delta.signature
          } else if (delta.type === 'input_json_delta' && block.type === 'tool_use') {
            toolJson.set(index, (toolJson.get(index) ?? '') + delta.partial_json)
            handlers.onDelta?.(index, delta.partial_json)
          }
          break
        }
        case 'content_block_stop': {
          const index = wireIndex.get(event.index)
          if (index === undefined) break
          const block = blocks[index]!
          if (block.type === 'tool_use') {
            const json = toolJson.get(index) ?? ''
            try {
              const parsed = json.trim() ? JSON.parse(json) : {}
              block.input = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
            } catch {
              block.input = { __invalid_json: json }
            }
          }
          break
        }
        case 'message_delta':
          if (event.delta?.stop_reason) stopReason = event.delta.stop_reason
          if (event.usage?.output_tokens) usage.output = event.usage.output_tokens
          break
        case 'message_stop':
          finished = true
          break
        case 'error': {
          const message = event.error?.message || tr('El modelo devolvió un error.', 'The model returned an error.')
          const err = new ApiError(message, event.error?.type === 'overloaded_error' ? 'SERVER' : 'STREAM') as ApiError & { started?: boolean }
          err.started = blocks.length > 0
          throw err
        }
        default:
          break
      }
    }
  } catch (error) {
    if (error instanceof ApiError) throw error
    const err = toApiError(error, signal, target.local) as ApiError & { started?: boolean }
    if (idle.signal.aborted && !signal.aborted) {
      throw Object.assign(
        new ApiError(tr('El modelo dejó de responder a mitad de la respuesta.', 'The model stopped responding halfway through the answer.'), 'NETWORK'),
        { started: blocks.length > 0 },
      )
    }
    err.started = blocks.length > 0
    throw err
  } finally {
    clearTimeout(idleTimer)
  }

  if (!finished && !signal.aborted) {
    throw Object.assign(
      new ApiError(tr('La respuesta del modelo se cortó antes de terminar.', 'The model answer was cut off before it finished.'), 'NETWORK'),
      { started: blocks.length > 0 },
    )
  }
  if (signal.aborted) throw aborted()
  return { content: blocks, stopReason, usage }
}

/** Model ids available to this key (OpenAI-style listing endpoint). */
export async function listModels(apiKey: string): Promise<string[]> {
  let res: Response
  try {
    res = await fetch(MODELS_URL, {
      redirect: 'error',
      headers: { authorization: `Bearer ${apiKey}`, accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    })
  } catch (error) {
    throw toApiError(error, new AbortController().signal)
  }
  if (!res.ok) throw friendly(res.status, await res.text().catch(() => ''))
  const json = (await res.json()) as { data?: { id?: unknown }[] }
  return (json.data ?? []).map(m => m.id).filter((id): id is string => typeof id === 'string')
}

/** Single short request without tools or reasoning, used for chat titles. */
export async function quickText(apiKey: string, model: string, system: string, prompt: string, signal: AbortSignal): Promise<string> {
  const result = await streamMessage(apiKey, {
    model,
    system,
    messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
    effort: 'off',
    maxTokens: 60,
  }, signal)
  return result.content.filter((b): b is TextBlock => b.type === 'text').map(b => b.text).join('').trim()
}
