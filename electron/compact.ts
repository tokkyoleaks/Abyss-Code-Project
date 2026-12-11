import type { ContentBlock, StoredMessage, TextBlock, ToolResultBlock } from '../shared/types'
import { isLocal, contextLimit } from './local'

/** How much of the context the next request may use, and how long the answer may be. */
export function modelWindow(model: string): { maxTokens: number; budgetChars: number } {
  if (!isLocal(model)) return { maxTokens: 64_000, budgetChars: 280_000 }
  const ctx = contextLimit()
  const maxTokens = Math.max(1024, Math.min(8192, Math.floor(ctx * 0.2)))
  const promptTokens = Math.max(2048, ctx - maxTokens - 768)
  return { maxTokens, budgetChars: promptTokens * 3 }
}

function piece(block: ContentBlock): string {
  if (block.type === 'text') return block.text
  if (block.type === 'tool_use') return `${block.name} ${JSON.stringify(block.input)}`
  if (block.type === 'tool_result') {
    return (block as ToolResultBlock).content.filter((part): part is TextBlock => part.type === 'text').map(part => part.text).join('\n')
  }
  if (block.type === 'image') return '[imagen]'
  return ''
}

function weight(messages: StoredMessage[]): number {
  let chars = 0
  for (const message of messages) {
    for (const block of message.content) chars += piece(block).length
  }
  return chars
}

function clip(text: string, max: number): string {
  if (text.length <= max) return text
  return `${text.slice(0, max)}\n…`
}

/** Shorten one message without touching the copy saved in the chat. */
function clipped(message: StoredMessage, max: number): StoredMessage {
  return {
    ...message,
    content: message.content.map(block => {
      if (block.type === 'text') return { ...block, text: clip(block.text, max) }
      if (block.type === 'tool_use') {
        const input: Record<string, unknown> = {}
        for (const [key, value] of Object.entries(block.input)) input[key] = typeof value === 'string' ? clip(value, max) : value
        return { ...block, input }
      }
      if (block.type === 'tool_result') {
        return {
          ...block,
          content: block.content.map(part => part.type === 'text' ? { ...part, text: clip(part.text, max) } : part),
        }
      }
      return block
    }),
  }
}

function summaryOf(messages: StoredMessage[]): string {
  const lines: string[] = []
  for (const message of messages) {
    const text = message.content.map(piece).join(' ').replace(/\s+/g, ' ').trim()
    if (!text) continue
    lines.push(`${message.role}: ${text.slice(0, 420)}`)
  }
  return lines.join('\n').slice(0, 5000)
}

/**
 * What the model actually receives. The chat on screen stays complete.
 * Older turns become one short note once they no longer fit.
 */
export function fitHistory(messages: StoredMessage[], budgetChars: number, tight: boolean): StoredMessage[] {
  const budget = tight ? Math.min(budgetChars, 14_000) : budgetChars
  const each = tight ? 1_500 : 8_000
  let head = 0
  while (head < messages.length - 2 && weight(messages.slice(head)) > budget) head++
  while (head > 0 && messages[head]?.content.some(block => block.type === 'tool_result')) head--
  const tail = messages.slice(head).map(message => clipped(message, each))
  if (head <= 0) return tail
  const note: StoredMessage = {
    role: 'user',
    content: [{
      type: 'text',
      text: `<contexto_compactado>\nResumen de lo anterior de esta conversación, para seguir sin perder el hilo. No lo menciones.\n${summaryOf(messages.slice(0, head))}\n</contexto_compactado>`,
    }],
  }
  return [note, ...tail]
}
