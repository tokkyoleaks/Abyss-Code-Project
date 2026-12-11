import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import type {
  AgentEvent,
  ApprovalDecision,
  AttachmentMeta,
  Chat,
  ChatNotice,
  ContentBlock,
  Settings,
  SendInput,
  StoredMessage,
  TextBlock,
  ToolResultBlock,
  ToolRunMeta,
  ToolUseBlock,
  VerifierStep,
} from '../shared/types'
import { fitHistory, modelWindow } from './compact'
import * as chats from './chats'
import { ApiError, quickText, streamMessage, type MessageResult, type WireMessage } from './deepseek'
import { tr } from './i18n'
import { isLocal } from './local'
import { supportsVision } from './models'
import { activePlugins, pick, type Plugin } from './plugins'
import { subagentPrompt, systemPrompt, TITLE_SYSTEM } from './prompts'
import { askedToRepeat, cutLoop, looping } from './repeat'
import { getApiKey, getSettings, workspaceOf } from './settings'
import { bump, recordChat } from './store'
import { findTool, isInside, runTool, TOOLS, type Tool, type ToolKind } from './tools'

type Emit = (event: AgentEvent) => void

const MAX_STEPS = 80
const MAX_SUBAGENT_STEPS = 30
const MAX_FIX_ROUNDS = 2

interface Run {
  controller: AbortController
  approvals: Map<string, (decision: ApprovalDecision) => void>
}

const runs = new Map<string, Run>()
/** Tool kinds the user allowed for the rest of a chat ("Permitir siempre en este chat"). */
const chatAllow = new Map<string, Set<ToolKind>>()
const pendingApprovals = new Map<string, { chatId: string; resolve: (decision: ApprovalDecision) => void }>()

export function isBusy(chatId: string): boolean {
  return runs.has(chatId)
}

export function stop(chatId: string): void {
  const run = runs.get(chatId)
  if (!run) return
  run.controller.abort()
  for (const resolve of run.approvals.values()) resolve('deny')
}

export function stopAll(): void {
  for (const id of runs.keys()) stop(id)
}

export function approve(requestId: string, decision: ApprovalDecision): void {
  pendingApprovals.get(requestId)?.resolve(decision)
}

// ── helpers ─────────────────────────────────────────────────────────────────

function addNotice(chat: Chat, emit: Emit, notice: ChatNotice): void {
  chat.notices.push(notice)
  emit({ type: 'notice', chatId: chat.id, notice })
}

function pushMessage(chat: Chat, emit: Emit, message: StoredMessage): void {
  chat.messages.push(message)
  emit({ type: 'message', chatId: chat.id, index: chat.messages.length - 1, message })
  chats.save(chat)
}

/** Short human description of a tool call, for the verifier step list and briefs. */
export function describeTool(name: string, input: Record<string, unknown>): string {
  const s = (key: string) => (typeof input[key] === 'string' ? (input[key] as string) : '')
  switch (name) {
    case 'run_command': return s('command').split('\n')[0]!.slice(0, 160)
    case 'grep': return `"${s('pattern')}"${s('path') ? ` en ${s('path')}` : ''}`
    case 'glob': return s('pattern')
    case 'web_search':
    case 'find_ui':
    case 'find_web_refs': return s('query')
    case 'read_ui': return `${s('author')}/${s('slug')}`
    case 'read_skill': return s('name')
    case 'read_web_kit': return 'page'
    case 'build_page': return s('title') || s('output')
    case 'web_fetch':
    case 'open_in_browser': return s('url')
    case 'command_output':
    case 'stop_command': return s('id')
    default: return s('path') || '.'
  }
}

/**
 * Stored messages → request messages: interface metadata is dropped,
 * consecutive messages of the same role are merged, tool results go first in
 * their user turn, and reasoning from a different model is not replayed.
 */
function toWire(messages: StoredMessage[], model: string): WireMessage[] {
  const out: WireMessage[] = []
  for (const message of messages) {
    let content = message.content.filter(block => {
      if (block.type === 'text') return block.text.trim().length > 0
      if (block.type === 'thinking') return message.meta?.model === model && block.thinking.length > 0
      return true
    })
    if (message.role === 'assistant' && content.every(b => b.type === 'thinking')) content = []
    if (content.length === 0) continue
    const last = out.at(-1)
    if (last && last.role === message.role) last.content.push(...content)
    else out.push({ role: message.role, content: [...content] })
  }
  for (const message of out) {
    if (message.role !== 'user') continue
    const results = message.content.filter(b => b.type === 'tool_result')
    if (results.length > 0) message.content = [...results, ...message.content.filter(b => b.type !== 'tool_result')]
  }
  // The conversation must not start with the assistant.
  while (out[0]?.role === 'assistant') out.shift()
  return out
}

function lastText(message: StoredMessage | undefined): string {
  return (message?.content ?? []).filter((b): b is TextBlock => b.type === 'text').map(b => b.text).join('\n').trim()
}

function buildUserMessage(input: SendInput): StoredMessage {
  const content: ContentBlock[] = []
  const attachments: AttachmentMeta[] = []
  const text = input.text.trim()
  content.push({ type: 'text', text: text || tr('(Mira los archivos adjuntos.)', '(See the attached files.)') })
  for (const file of input.attachments) {
    attachments.push({ name: file.name, kind: file.kind, size: file.size })
    if (file.kind === 'image') {
      content.push({ type: 'image', source: { type: 'base64', media_type: file.mediaType ?? 'image/png', data: file.data } })
    } else {
      content.push({ type: 'text', text: `<archivo nombre="${file.name.replace(/"/g, "'")}">\n${file.data}\n</archivo>` })
    }
  }
  return {
    role: 'user',
    content,
    meta: { kind: input.kind ?? 'normal', ...input.label ? { label: input.label } : {}, ...attachments.length ? { attachments } : {} },
  }
}

/** Close any tool call left without a result (crash or stop mid-step) so the history stays valid. */
function repairHistory(chat: Chat): void {
  const last = chat.messages.at(-1)
  if (last?.role !== 'assistant') return
  const uses = last.content.filter((b): b is ToolUseBlock => b.type === 'tool_use')
  if (uses.length === 0) return
  chat.messages.push({
    role: 'user',
    content: uses.map(use => ({ type: 'tool_result', tool_use_id: use.id, content: [{ type: 'text', text: tr('Cancelado.', 'Cancelled.') }], is_error: true })),
  })
}

// ── permissions ─────────────────────────────────────────────────────────────

/** Why a call needs the user's approval (a code the interface translates), or null when it may run. */
function approvalReason(tool: Tool, input: Record<string, unknown>, settings: Settings, workspace: string, allowed: Set<ToolKind>): string | null {
  if (tool.kind === 'control' || settings.access === 'full' || allowed.has(tool.kind)) return null
  let outside = false
  try {
    outside = tool.paths(input, workspace).some(p => !isInside(p, workspace))
  } catch {
    outside = false
  }
  if (tool.kind === 'read') return outside ? 'read-outside' : null
  if (tool.kind === 'write') {
    if (settings.access === 'auto-edit' && !outside) return null
    return outside ? 'write-outside' : 'write'
  }
  return input.visible === true ? 'exec-window' : 'exec'
}

async function requestApproval(chat: Chat, run: Run, emit: Emit, use: ToolUseBlock, reason: string): Promise<ApprovalDecision> {
  if (run.controller.signal.aborted) return 'deny'
  const requestId = randomUUID()
  const decision = await new Promise<ApprovalDecision>(resolve => {
    run.approvals.set(requestId, resolve)
    pendingApprovals.set(requestId, { chatId: chat.id, resolve })
    emit({ type: 'approval', chatId: chat.id, requestId, toolUseId: use.id, name: use.name, input: use.input, reason })
  })
  run.approvals.delete(requestId)
  pendingApprovals.delete(requestId)
  emit({ type: 'approval-done', chatId: chat.id, requestId })
  return decision
}

/** Execute one tool call with permission checks; returns its result block. */
async function executeTool(
  chat: Chat,
  run: Run,
  emit: Emit,
  use: ToolUseBlock,
  allowedKinds: (kind: ToolKind) => boolean,
): Promise<{ block: ToolResultBlock; meta: ToolRunMeta; kind?: ToolKind }> {
  const result = (text: string, meta: ToolRunMeta, kind?: ToolKind) => ({
    block: { type: 'tool_result' as const, tool_use_id: use.id, content: [{ type: 'text' as const, text }], ...meta.status === 'ok' ? {} : { is_error: true } },
    meta,
    kind,
  })
  const tool = findTool(use.name)
  const cancelledText = tr('Cancelado por el usuario.', 'Cancelled by the user.')
  if (!tool || !allowedKinds(tool.kind)) {
    return result(tr(`La herramienta "${use.name}" no está disponible aquí.`, `The "${use.name}" tool is not available here.`), { status: 'error', durationMs: 0 })
  }
  if (run.controller.signal.aborted) return result(cancelledText, { status: 'cancelled', durationMs: 0 }, tool.kind)

  const settings = getSettings()
  const allowed = chatAllow.get(chat.id) ?? new Set<ToolKind>()
  const reason = approvalReason(tool, use.input, settings, chat.workspace, allowed)
  if (reason) {
    const decision = await requestApproval(chat, run, emit, use, reason)
    if (decision === 'deny') {
      const cancelled = run.controller.signal.aborted
      return result(
        cancelled
          ? cancelledText
          : tr(
            'El usuario rechazó esta acción. No la repitas igual; pregunta qué prefiere o busca otra forma.',
            'The user denied this action. Do not repeat it as is; ask what they prefer or find another way.',
          ),
        { status: cancelled ? 'cancelled' : 'denied', durationMs: 0 },
        tool.kind,
      )
    }
    if (decision === 'allow-chat') {
      allowed.add(tool.kind)
      chatAllow.set(chat.id, allowed)
    }
  }

  emit({ type: 'tool-start', chatId: chat.id, toolUseId: use.id })
  const started = Date.now()
  let buffered = ''
  let flushTimer: NodeJS.Timeout | null = null
  const flush = () => {
    flushTimer = null
    if (!buffered) return
    emit({ type: 'tool-output', chatId: chat.id, toolUseId: use.id, chunk: buffered })
    buffered = ''
  }
  const res = await runTool(tool, use.input, {
    workspace: chat.workspace,
    signal: run.controller.signal,
    onOutput(chunk) {
      buffered += chunk
      flushTimer ??= setTimeout(flush, 80)
    },
  })
  if (flushTimer) clearTimeout(flushTimer)
  flush()
  const status: ToolRunMeta['status'] = run.controller.signal.aborted ? 'cancelled' : res.isError ? 'error' : 'ok'
  if (status === 'ok') bump('tool_calls')
  const meta = { status, durationMs: Date.now() - started }
  emit({ type: 'tool-end', chatId: chat.id, toolUseId: use.id, meta })
  return result(res.text, meta, tool.kind)
}

// ── model calls ─────────────────────────────────────────────────────────────

async function callModel(chat: Chat, run: Run, emit: Emit, apiKey: string, system: string, tools: Tool[], tight = false): Promise<MessageResult> {
  const settings = getSettings()
  const window = modelWindow(settings.model)
  const partial: ContentBlock[] = []
  emit({ type: 'stream-start', chatId: chat.id })
  try {
    return await streamMessage(apiKey, {
      model: settings.model,
      system,
      messages: toWire(fitHistory(chat.messages, window.budgetChars, tight), settings.model),
      tools: tools.map(t => t.schema),
      effort: settings.effort,
      maxTokens: window.maxTokens,
    }, run.controller.signal, {
      onBlockStart(index, block) {
        partial[index] = structuredClone(block)
        emit({ type: 'stream-block', chatId: chat.id, index, block })
      },
      onDelta(index, text) {
        const block = partial[index]
        if (block?.type === 'text') block.text += text
        else if (block?.type === 'thinking') block.thinking += text
        emit({ type: 'stream-delta', chatId: chat.id, index, text })
      },
    })
  } catch (error) {
    // Keep whatever text arrived before a stop or a dropped connection.
    const kept = partial.filter((b): b is TextBlock => b?.type === 'text' && b.text.trim().length > 0)
    if (kept.length > 0) {
      emit({ type: 'stream-end', chatId: chat.id })
      pushMessage(chat, emit, { role: 'assistant', content: kept, meta: { model: settings.model, stopped: true } })
    }
    throw error
  } finally {
    emit({ type: 'stream-end', chatId: chat.id })
  }
}

interface SubagentOutcome {
  verdict: 'ok' | 'fix' | 'error'
  report: string
  steps: VerifierStep[]
}

/** Run a subagent plugin (e.g. the Verificador) over what the main agent did since `turnStart`. */
async function runSubagent(plugin: Plugin, chat: Chat, run: Run, emit: Emit, apiKey: string, turnStart: number): Promise<SubagentOutcome> {
  const spec = plugin.subagent!
  const settings = getSettings()
  const name = pick(spec.name)
  const canRun = spec.tools === 'all'
  const tools = TOOLS.filter(t => t.kind === 'read' || (canRun && t.kind === 'exec'))
  const allowedKinds = (kind: ToolKind) => kind === 'read' || (canRun && kind === 'exec')
  const steps: VerifierStep[] = []
  const status = () => emit({ type: 'verifier', chatId: chat.id, status: 'running', name, steps: [...steps] })
  status()

  // The subagent works on a separate scratch conversation; only its report reaches the chat.
  const scratch: Chat = { ...chat, messages: [{ role: 'user', content: [{ type: 'text', text: brief(chat, turnStart) }] }] }
  const system = subagentPrompt({ name, instructions: pick(spec.instructions), workspace: chat.workspace, access: settings.access, canRun, language: settings.language })
  const silent: Emit = event => {
    // Approvals still reach the interface; streaming of the scratch conversation does not.
    if (event.type === 'approval' || event.type === 'approval-done') emit(event)
  }

  for (let step = 0; step < MAX_SUBAGENT_STEPS; step++) {
    const window = modelWindow(settings.model)
    const result = await streamMessage(apiKey, {
      model: settings.model,
      system,
      messages: toWire(fitHistory(scratch.messages, window.budgetChars, false), settings.model),
      tools: tools.map(t => t.schema),
      effort: settings.effort === 'max' ? 'max' : 'high',
      maxTokens: Math.min(window.maxTokens, 8_000),
    }, run.controller.signal)
    scratch.messages.push({ role: 'assistant', content: result.content, meta: { model: settings.model } })
    const uses = result.content.filter((b): b is ToolUseBlock => b.type === 'tool_use')
    if (uses.length === 0 || result.stopReason !== 'tool_use') {
      return parseVerdict(lastText(scratch.messages.at(-1)), steps)
    }
    const results: ToolResultBlock[] = []
    for (const use of uses) {
      steps.push({ tool: use.name, summary: describeTool(use.name, use.input) })
      status()
      const { block } = await executeTool(scratch, run, silent, use, allowedKinds)
      results.push(block)
    }
    scratch.messages.push({ role: 'user', content: results })
  }
  return {
    verdict: 'error',
    report: tr('El subagente no terminó la revisión en el número de pasos permitido.', 'The subagent did not finish the review within the allowed number of steps.'),
    steps,
  }
}

function parseVerdict(text: string, steps: VerifierStep[]): SubagentOutcome {
  const match = /VEREDICTO:\s*(APROBADO|CORREGIR)/i.exec(text)
  const report = text.replace(/^.*VEREDICTO:.*$/im, '').trim()
  if (!match) return { verdict: 'error', report: report || tr('El subagente no dio un veredicto.', 'The subagent gave no verdict.'), steps }
  return { verdict: match[1]!.toUpperCase() === 'APROBADO' ? 'ok' : 'fix', report, steps }
}

/** What the subagent needs to know: the request and everything the agent did for it. */
function brief(chat: Chat, turnStart: number): string {
  const request = chat.messages[turnStart]
  const lines: string[] = ['# Petición del usuario', lastText(request) || '(sin texto)']
  const files = request?.meta?.attachments?.map(a => a.name) ?? []
  if (files.length) lines.push(`Archivos adjuntos: ${files.join(', ')}`)
  lines.push('', '# Lo que hizo el agente principal')
  for (const message of chat.messages.slice(turnStart + 1)) {
    for (const block of message.content) {
      if (block.type === 'text' && message.role === 'assistant' && block.text.trim()) {
        lines.push(`Agente: ${block.text.trim().slice(0, 4_000)}`)
      } else if (block.type === 'tool_use') {
        const input = JSON.stringify(block.input)
        lines.push(`→ ${block.name}: ${input.length > 1_500 ? `${input.slice(0, 1_500)}…` : input}`)
      } else if (block.type === 'tool_result') {
        const out = block.content.map(c => (c.type === 'text' ? c.text : '[imagen]')).join('\n')
        lines.push(`  ${block.is_error ? 'ERROR' : 'resultado'}: ${out.length > 2_000 ? `${out.slice(0, 2_000)}…` : out}`)
      } else if (block.type === 'text' && message.meta?.kind === 'verifier') {
        lines.push(`(Revisión anterior) ${block.text.slice(0, 2_000)}`)
      }
    }
  }
  lines.push('', `Carpeta de trabajo: ${chat.workspace}`, 'Revisa este trabajo ahora.')
  return lines.join('\n')
}

async function makeTitle(chat: Chat, emit: Emit, apiKey: string): Promise<void> {
  const first = lastText(chat.messages.find(m => m.role === 'user'))
  const fallback = first.replace(/\s+/g, ' ').slice(0, 48) || tr('Nuevo chat', 'New chat')
  let title = fallback
  try {
    const generated = await quickText(apiKey, getSettings().model, TITLE_SYSTEM, first.slice(0, 1_500), AbortSignal.timeout(20_000))
    const clean = generated.replace(/^["'«]|["'».]$/g, '').split('\n')[0]!.trim()
    if (clean && clean.length <= 80) title = clean
  } catch {
    // keep the fallback title
  }
  chat.title = title
  chats.save(chat)
  emit({ type: 'title', chatId: chat.id, title })
}

// ── entry point ─────────────────────────────────────────────────────────────

export async function send(chatId: string, input: SendInput, emit: Emit): Promise<void> {
  if (runs.has(chatId)) throw new Error(tr('Este chat ya está trabajando.', 'This chat is already working.'))
  const chat = chats.load(chatId)
  if (!chat) throw new Error(tr('No se encontró el chat.', 'Chat not found.'))
  const settings = getSettings()
  const apiKey = getApiKey() ?? ''

  if (!chats.isSaved(chat.id)) chat.workspace = workspaceOf(settings)
  fs.mkdirSync(chat.workspace, { recursive: true })

  repairHistory(chat)
  const turnStart = chat.messages.length
  pushMessage(chat, emit, buildUserMessage(input))

  if (!apiKey && !isLocal(settings.model)) {
    addNotice(chat, emit, {
      type: 'error',
      afterIndex: turnStart,
      message: tr('Conecta AbyssCode en Ajustes → Conexión para empezar a usarlo.', 'Connect AbyssCode in Settings → Connection to start using it.'),
    })
    chats.save(chat)
    return
  }
  if (input.attachments.some(a => a.kind === 'image') && !supportsVision(settings.model)) {
    addNotice(chat, emit, {
      type: 'error',
      afterIndex: turnStart,
      message: tr(
        'Este modelo no puede ver imágenes. Cambia a AbyssCode V4.1 Flash en el selector de modelo.',
        'This model cannot see images. Switch to AbyssCode V4.1 Flash in the model picker.',
      ),
    })
    chats.save(chat)
    return
  }

  const run: Run = { controller: new AbortController(), approvals: new Map() }
  runs.set(chat.id, run)
  emit({ type: 'busy', chatId: chat.id, busy: true })
  const needsTitle = !chat.title

  try {
    const plugins = activePlugins()
    const subagents = plugins.filter(p => p.type === 'subagent' && p.subagent)
    const web = /p[aá]gina|sitio|landing|portfolio|portafolio|website|\bweb\b|html|interfaz/i.test(input.text)
    let fixRounds = 0
    let changed = false
    let tight = false
    for (let step = 0; ; step++) {
      if (step >= MAX_STEPS) {
        addNotice(chat, emit, {
          type: 'error',
          afterIndex: chat.messages.length - 1,
          message: tr(
            `AbyssCode se detuvo tras ${MAX_STEPS} pasos seguidos. Escribe "continúa" si quieres que siga.`,
            `AbyssCode stopped after ${MAX_STEPS} steps in a row. Type "continue" if you want it to keep going.`,
          ),
        })
        break
      }
      const system = systemPrompt({ workspace: chat.workspace, access: getSettings().access, language: getSettings().language, mode: chat.mode, plugins, web })
      let result: MessageResult
      const startedAt = Date.now()
      try {
        result = await callModel(chat, run, emit, apiKey, system, TOOLS, tight)
        tight = false
      } catch (error) {
        // The history still did not fit. Compact harder and retry this step, without telling the user to start over.
        if (error instanceof ApiError && error.code === 'CONTEXT' && !tight) {
          tight = true
          step--
          continue
        }
        throw error
      }
      recordChat(Date.now() - startedAt, result.usage.input, result.usage.output)
      // El modelo local a veces se queda repitiendo el mismo bloque. Se corta,
      // salvo que el usuario haya pedido repetir algo a propósito.
      if (!askedToRepeat(input.text)) {
        for (const block of result.content) {
          if (block.type !== 'text') continue
          const repeated = looping(block.text)
          if (!repeated) continue
          block.text = cutLoop(block.text, repeated).trimEnd()
        }
      }
      pushMessage(chat, emit, { role: 'assistant', content: result.content, meta: { model: getSettings().model } })

      const uses = result.content.filter((b): b is ToolUseBlock => b.type === 'tool_use')
      if (uses.length > 0 && result.stopReason === 'tool_use') {
        const results: ToolResultBlock[] = []
        for (const use of uses) {
          const { block, meta, kind } = await executeTool(chat, run, emit, use, () => true)
          chat.toolMeta[use.id] = meta
          if (meta.status === 'ok' && (kind === 'write' || kind === 'exec')) changed = true
          results.push(block)
        }
        pushMessage(chat, emit, { role: 'user', content: results })
        if (run.controller.signal.aborted) break
        continue
      }

      if (result.stopReason === 'max_tokens') {
        addNotice(chat, emit, {
          type: 'error',
          afterIndex: chat.messages.length - 1,
          message: tr('La respuesta se cortó por longitud. Escribe "continúa" para seguir.', 'The answer was cut off for length. Type "continue" to keep going.'),
        })
      }

      // The turn is finished: let subagents review it before handing it over.
      let needsFix = false
      for (const plugin of subagents) {
        if (plugin.subagent!.trigger !== 'always' && !changed) continue
        const outcome = await runSubagent(plugin, chat, run, emit, apiKey, turnStart)
        addNotice(chat, emit, {
          type: 'verifier',
          afterIndex: chat.messages.length - 1,
          name: pick(plugin.subagent!.name),
          verdict: outcome.verdict,
          report: outcome.report,
          steps: outcome.steps,
        })
        if (outcome.verdict === 'fix' && fixRounds < MAX_FIX_ROUNDS) {
          needsFix = true
          pushMessage(chat, emit, {
            role: 'user',
            content: [{
              type: 'text',
              text: tr(
                `<revision subagente="${pick(plugin.subagent!.name)}">\nEl subagente ${pick(plugin.subagent!.name)} revisó tu trabajo y encontró problemas. Corrígelos, vuelve a comprobarlo y después resume al usuario qué arreglaste.\n\n${outcome.report}\n</revision>`,
                `<review subagent="${pick(plugin.subagent!.name)}">\nThe ${pick(plugin.subagent!.name)} subagent reviewed your work and found problems. Fix them, check again, and then tell the user what you fixed.\n\n${outcome.report}\n</review>`,
              ),
            }],
            meta: { kind: 'verifier' },
          })
          break
        }
      }
      if (!needsFix) break
      fixRounds++
      changed = false
    }
  } catch (error) {
    const aborted = run.controller.signal.aborted || (error instanceof ApiError && error.code === 'ABORTED')
    if (!aborted) {
      const message = error instanceof Error ? error.message : String(error)
      addNotice(chat, emit, { type: 'error', afterIndex: chat.messages.length - 1, message })
    }
  } finally {
    repairHistory(chat)
    runs.delete(chat.id)
    chats.save(chat)
    emit({ type: 'busy', chatId: chat.id, busy: false })
  }

  if (needsTitle && chat.messages.some(m => m.role === 'assistant')) {
    void makeTitle(chat, emit, apiKey)
  }
}
