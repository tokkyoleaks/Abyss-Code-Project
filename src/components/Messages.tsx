import { memo, useMemo, useState } from 'react'
import type { Chat, ChatNotice, ContentBlock, ImageBlock, StoredMessage, ToolResultBlock, ToolUseBlock } from '@shared/types'
import { useT } from '../i18n'
import { useLogo } from '../logos'
import type { Live } from '../store'
import { Markdown } from './Markdown'
import { ToolCard } from './ToolCard'
import { Brain, CheckFilled, ChevronRight, CodeFile, ShieldCheck, ShieldWarning, Stars, Warning, WidgetAdd } from './icons'
import { Badge, Spinner, cx } from './ui'

type Part =
  | { kind: 'block'; key: string; block: ContentBlock; live?: boolean }
  | { kind: 'notice'; key: string; notice: ChatNotice }

type Item =
  | { kind: 'user'; key: string; message: StoredMessage }
  | { kind: 'assistant'; key: string; parts: Part[] }
  | { kind: 'notice'; key: string; notice: ChatNotice }

function isToolResults(message: StoredMessage): boolean {
  return message.role === 'user' && message.content.length > 0 && message.content.every(b => b.type === 'tool_result')
}

/** Group the stored messages into what the user sees: their bubbles and AbyssCode's turns. */
function buildItems(chat: Chat, draft: ContentBlock[] | null): Item[] {
  const items: Item[] = []
  let group: Extract<Item, { kind: 'assistant' }> | null = null
  const notices = (index: number) => chat.notices.filter(n => n.afterIndex === index)
  const pushNotice = (notice: ChatNotice, key: string) => {
    if (group) group.parts.push({ kind: 'notice', key, notice })
    else items.push({ kind: 'notice', key, notice })
  }

  chat.messages.forEach((message, i) => {
    if (message.role === 'user' && !isToolResults(message) && message.meta?.kind !== 'verifier') {
      group = null
      items.push({ kind: 'user', key: `u${i}`, message })
    } else if (message.role === 'assistant') {
      if (!group) {
        group = { kind: 'assistant', key: `a${i}`, parts: [] }
        items.push(group)
      }
      message.content.forEach((block, j) => group!.parts.push({ kind: 'block', key: `${i}.${j}`, block }))
    }
    notices(i).forEach((n, j) => pushNotice(n, `n${i}.${j}`))
  })
  chat.notices.filter(n => n.afterIndex >= chat.messages.length).forEach((n, j) => pushNotice(n, `nx${j}`))

  if (draft && draft.length > 0) {
    if (!group) {
      group = { kind: 'assistant', key: 'draft', parts: [] }
      items.push(group)
    }
    draft.forEach((block, j) => block && group!.parts.push({ kind: 'block', key: `d${j}`, block, live: true }))
  }
  return items
}

// ── user ────────────────────────────────────────────────────────────────────

function UserBubble({ message }: { message: StoredMessage }) {
  const t = useT()
  const [expanded, setExpanded] = useState(false)
  const kind = message.meta?.kind ?? 'normal'
  const first = message.content.find(b => b.type === 'text')
  const text = first?.type === 'text' ? first.text : ''
  const images = message.content.filter((b): b is ImageBlock => b.type === 'image')
  const files = (message.meta?.attachments ?? []).filter(a => a.kind === 'text')

  if (kind === 'quick' || kind === 'autoprompt') {
    const Icon = kind === 'quick' ? Stars : WidgetAdd
    return (
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          className="abyss-border group max-w-[78%] cursor-pointer rounded-2xl rounded-br-md border-0 bg-[linear-gradient(135deg,rgba(123,63,242,0.22),rgba(123,63,242,0.06))] px-4 py-2.5 text-left"
        >
          <span className="flex items-center gap-2 text-[12.5px] font-medium text-accent-light">
            <Icon size={15} />
            {kind === 'autoprompt'
              ? `${t('chat.autoprompt')} · ${message.meta?.label ?? ''}`
              : message.meta?.label && message.meta.label !== 'Abyss' ? message.meta.label : t('chat.quick')}
            <ChevronRight size={13} className={cx('text-fg-4 transition-transform', expanded && 'rotate-90')} />
          </span>
          {expanded && <p className="selectable m-0 mt-2 whitespace-pre-wrap text-[13.5px] leading-relaxed text-fg-2">{text}</p>}
        </button>
      </div>
    )
  }

  return (
    <div className="flex flex-col items-end gap-1.5">
      {(images.length > 0 || files.length > 0) && (
        <div className="flex max-w-[78%] flex-wrap justify-end gap-1.5">
          {images.map((img, i) => (
            <img key={i} src={`data:${img.source.media_type};base64,${img.source.data}`} alt="" className="h-24 max-w-[200px] rounded-xl border border-line-2 object-cover" />
          ))}
          {files.map(file => (
            <span key={file.name} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line-2 bg-elevated px-2.5 text-[12px] text-fg-2">
              <CodeFile size={14} className="text-accent-light" />
              {file.name}
            </span>
          ))}
        </div>
      )}
      <div className="selectable max-w-[78%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md border border-line-2 bg-elevated px-4 py-2.5 text-[14.5px] leading-relaxed text-fg">
        {text}
      </div>
    </div>
  )
}

// ── assistant ───────────────────────────────────────────────────────────────

/** A short numbered list the model writes before acting, shown like ChatGPT's plan. */
function planSteps(text: string): string[] | null {
  const lines = text.split('\n').map(line => line.trim()).filter(Boolean)
  if (lines.length < 2 || lines.length > 10) return null
  const item = /^(?:\d+[.)]\s+|[-*]\s+)\S/
  if (!lines.every(line => item.test(line))) return null
  return lines.map(line => line.replace(/^\d+[.)]\s+/, '').replace(/^[-*]\s+/, ''))
}

function PlanCard({ steps, live }: { steps: string[]; live: boolean }) {
  const t = useT()
  return (
    <div className="my-2 overflow-hidden rounded-2xl border border-line-2 bg-[rgba(255,255,255,0.02)]">
      <div className="flex items-center gap-2 px-3.5 pb-1 pt-3">
        <Stars size={15} className={live ? 'text-accent-light' : 'text-fg-3'} />
        <span className={cx('text-[12.5px] font-medium', live ? 'shimmer-text' : 'text-fg-2')}>{live ? t('plan.live') : t('plan.title')}</span>
      </div>
      <ol className="m-0 list-none px-2 pb-2 pt-1">
        {steps.map((step, i) => {
          const current = live && i === steps.length - 1
          const done = !live || i < steps.length - 1
          return (
            <li key={i} className="flex items-start gap-2.5 rounded-lg px-1.5 py-1.5">
              <span className={cx(
                'mt-[1px] flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full text-[10.5px] font-semibold',
                current ? 'bg-accent text-white' : done ? 'bg-[rgba(52,211,153,0.14)] text-ok' : 'bg-[rgba(255,255,255,0.06)] text-fg-3',
              )}>
                {done && !current ? <CheckFilled size={12} /> : i + 1}
              </span>
              <span className={cx('min-w-0 flex-1 text-[13.5px] leading-snug', current ? 'text-fg' : 'text-fg-2')}>{step}</span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

function Thinking({ text, live }: { text: string; live: boolean }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const preview = live && !open ? text.split('\n').filter(Boolean).slice(-2).join(' ').slice(-220) : ''
  return (
    <div className="my-1.5">
      <button type="button" onClick={() => setOpen(!open)} className="inline-flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-[12.5px] text-fg-3 hover:text-fg-2">
        <Brain size={15} className={live ? 'text-accent-light' : ''} />
        <span className={live ? 'shimmer-text font-medium' : ''}>{live ? t('thinking.live') : t('thinking.done')}</span>
        <ChevronRight size={13} className={cx('transition-transform', open && 'rotate-90')} />
      </button>
      {preview && <p className="m-0 mt-1 line-clamp-2 border-l-2 border-line-2 pl-3 text-[12.5px] italic leading-relaxed text-fg-4">{preview}</p>}
      {open && (
        <div className="selectable mt-1.5 max-h-[360px] overflow-y-auto whitespace-pre-wrap border-l-2 border-[rgba(123,63,242,0.35)] pl-3 text-[13px] leading-relaxed text-fg-3">
          {text}
        </div>
      )}
    </div>
  )
}

function ErrorNotice({ message }: { message: string }) {
  return (
    <div className="my-2 flex items-start gap-2.5 rounded-xl border border-[rgba(255,92,108,0.3)] bg-[rgba(255,92,108,0.07)] px-3.5 py-2.5 text-[13px] leading-relaxed text-[#ffc2c8]">
      <Warning size={17} className="mt-[1px] shrink-0 text-danger" />
      <span className="selectable">{message}</span>
    </div>
  )
}

function VerifierNotice({ notice }: { notice: Extract<ChatNotice, { type: 'verifier' }> }) {
  const t = useT()
  const [open, setOpen] = useState(notice.verdict === 'fix')
  const tone = notice.verdict === 'ok' ? 'ok' : notice.verdict === 'fix' ? 'warn' : 'neutral'
  const Icon = notice.verdict === 'ok' ? ShieldCheck : ShieldWarning
  const title = t(notice.verdict === 'ok' ? 'verifier.ok' : notice.verdict === 'fix' ? 'verifier.fix' : 'verifier.error', { name: notice.name })
  return (
    <div className={cx(
      'my-2 overflow-hidden rounded-xl border',
      tone === 'ok' ? 'border-[rgba(52,211,153,0.25)] bg-[rgba(52,211,153,0.05)]' : tone === 'warn' ? 'border-[rgba(245,181,68,0.3)] bg-[rgba(245,181,68,0.05)]' : 'border-line-2 bg-[rgba(255,255,255,0.02)]',
    )}>
      <button type="button" onClick={() => setOpen(!open)} className="flex h-10 w-full cursor-pointer items-center gap-2.5 border-0 bg-transparent px-3 text-left">
        <Icon size={17} className={tone === 'ok' ? 'text-ok' : tone === 'warn' ? 'text-warn' : 'text-fg-3'} />
        <span className="flex-1 text-[13px] font-medium text-fg">{title}</span>
        {notice.steps.length > 0 && <Badge>{t('verifier.steps', { n: notice.steps.length })}</Badge>}
        <ChevronRight size={14} className={cx('text-fg-4 transition-transform', open && 'rotate-90')} />
      </button>
      {open && (
        <div className="border-t border-line px-4 py-3">
          {notice.steps.length > 0 && (
            <ul className="m-0 mb-3 list-none p-0">
              {notice.steps.map((step, i) => (
                <li key={i} className="flex items-center gap-2 py-0.5 font-mono text-[11.5px] text-fg-3">
                  <span className="text-accent-light">›</span>
                  <span className="text-fg-2">{step.tool}</span>
                  <span className="truncate">{step.summary}</span>
                </li>
              ))}
            </ul>
          )}
          {notice.report ? <Markdown text={notice.report} /> : null}
        </div>
      )}
    </div>
  )
}

function LiveVerifier({ name, steps }: { name: string; steps: { tool: string; summary: string }[] }) {
  const t = useT()
  return (
    <div className="abyss-border my-2 rounded-xl bg-[rgba(123,63,242,0.06)] px-3.5 py-3">
      <div className="flex items-center gap-2.5">
        <Spinner size={15} className="text-accent-light" />
        <span className="shimmer-text text-[13px] font-medium">{t('verifier.running', { name })}</span>
      </div>
      {steps.length > 0 && (
        <ul className="m-0 mt-2 list-none p-0 pl-[26px]">
          {steps.slice(-4).map((step, i) => (
            <li key={i} className="flex items-center gap-2 py-0.5 font-mono text-[11.5px] text-fg-3">
              <span className="text-accent-light">›</span>
              <span className="text-fg-2">{step.tool}</span>
              <span className="truncate">{step.summary}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function NoticeView({ notice }: { notice: ChatNotice }) {
  return notice.type === 'error' ? <ErrorNotice message={notice.message} /> : <VerifierNotice notice={notice} />
}

const AssistantTurn = memo(function AssistantTurn({
  parts,
  chat,
  live,
  toolResults,
  showWorking,
}: {
  parts: Part[]
  chat: Chat
  live: Live
  toolResults: Map<string, ToolResultBlock>
  showWorking: boolean
}) {
  const { mark } = useLogo()
  const waiting = new Set(live.approvals.map(a => a.toolUseId))
  return (
    <div className="flex gap-3.5">
      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line-2 bg-elevated">
        <img src={mark} alt="" className="h-[18px] w-[18px] object-contain" draggable={false} />
      </div>
      <div className="min-w-0 flex-1 pt-[3px]">
        {parts.map(part => {
          if (part.kind === 'notice') return <NoticeView key={part.key} notice={part.notice} />
          const block = part.block
          if (block.type === 'text') {
            if (!block.text.trim()) return null
            const steps = planSteps(block.text)
            const followedByTool = parts.slice(parts.indexOf(part) + 1).some(next => next.kind === 'block' && next.block.type === 'tool_use')
            if (steps && followedByTool) return <PlanCard key={part.key} steps={steps} live={Boolean(part.live) || showWorking} />
            return <Markdown key={part.key} text={block.text} streaming={Boolean(part.live)} />
          }
          if (block.type === 'thinking') return block.thinking.trim() ? <Thinking key={part.key} text={block.thinking} live={Boolean(part.live)} /> : null
          if (block.type === 'tool_use') {
            const use = block as ToolUseBlock
            return (
              <ToolCard
                key={part.key}
                use={use}
                result={toolResults.get(use.id)}
                meta={chat.toolMeta[use.id]}
                running={Boolean(live.running[use.id])}
                output={live.output[use.id]}
                waiting={waiting.has(use.id)}
                workspace={chat.workspace}
                streaming={Boolean(part.live)}
              />
            )
          }
          return null
        })}
        {live.verifier && showWorking && <LiveVerifier name={live.verifier.name} steps={live.verifier.steps} />}
        {showWorking && !live.verifier && !live.draft?.length && !Object.values(live.running).some(Boolean) && live.approvals.length === 0 && (
          <div className="flex h-7 items-center gap-1.5 pl-0.5">
            <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-accent-light" />
            <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-accent-light [animation-delay:0.2s]" />
            <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-accent-light [animation-delay:0.4s]" />
          </div>
        )}
      </div>
    </div>
  )
})

export function Messages({ chat, live }: { chat: Chat; live: Live }) {
  const items = useMemo(() => buildItems(chat, live.draft), [chat, live.draft])
  const toolResults = useMemo(() => {
    const map = new Map<string, ToolResultBlock>()
    for (const message of chat.messages) {
      for (const block of message.content) if (block.type === 'tool_result') map.set(block.tool_use_id, block)
    }
    return map
  }, [chat.messages])

  const last = items.at(-1)
  const workingWithoutGroup = live.busy && last?.kind !== 'assistant'

  return (
    <div className="flex flex-col gap-6">
      {items.map((item, i) => {
        if (item.kind === 'user') return <UserBubble key={item.key} message={item.message} />
        if (item.kind === 'notice') return <NoticeView key={item.key} notice={item.notice} />
        return (
          <AssistantTurn
            key={item.key}
            parts={item.parts}
            chat={chat}
            live={live}
            toolResults={toolResults}
            showWorking={live.busy && i === items.length - 1}
          />
        )
      })}
      {workingWithoutGroup && <AssistantTurn parts={[]} chat={chat} live={live} toolResults={toolResults} showWorking />}
    </div>
  )
}
