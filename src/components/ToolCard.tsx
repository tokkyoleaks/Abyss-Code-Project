import hljs from 'highlight.js/lib/common'
import powershell from 'highlight.js/lib/languages/powershell'
import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ToolResultBlock, ToolRunMeta, ToolUseBlock } from '@shared/types'
import { useT, type TranslationKey } from '../i18n'
import { useApp } from '../store'
import { ChevronRight, CloseFilled, CheckFilled, FileCode, FilePen, FileText, Folder, Forbidden, Globe, LinkIcon, MagicWand, Programming, Search, Stars, Stop, TerminalFile } from './icons'
import { Spinner, cx } from './ui'

const ICONS: Record<string, typeof FileText> = {
  run_command: Programming,
  read_file: FileText,
  write_file: FilePen,
  edit_file: FilePen,
  list_dir: Folder,
  glob: Search,
  grep: Search,
  web_search: Globe,
  web_fetch: LinkIcon,
  open_in_browser: Globe,
  find_ui: Stars,
  read_ui: FileCode,
  read_skill: MagicWand,
  command_output: TerminalFile,
  stop_command: Stop,
}

function str(input: Record<string, unknown>, key: string): string {
  return typeof input[key] === 'string' ? (input[key] as string) : ''
}

/** Shorten a path to be relative to the chat's working folder when inside it. */
export function shortPath(p: string, workspace: string): string {
  if (!p) return '.'
  const norm = (s: string) => s.replace(/\\/g, '/').replace(/\/+$/, '')
  const a = norm(p)
  const w = norm(workspace)
  if (a.toLowerCase().startsWith(`${w.toLowerCase()}/`)) return a.slice(w.length + 1)
  return a
}

export function toolSubtitle(name: string, input: Record<string, unknown>, workspace: string): string {
  switch (name) {
    case 'run_command': return str(input, 'command').split('\n')[0] ?? ''
    case 'grep': return `${str(input, 'pattern')}${str(input, 'glob') ? `  ·  ${str(input, 'glob')}` : ''}`
    case 'glob': return str(input, 'pattern')
    case 'web_search':
    case 'find_ui': return str(input, 'query')
    case 'read_ui': return `${str(input, 'author')}/${str(input, 'slug')}`
    case 'read_skill': return str(input, 'name')
    case 'web_fetch':
    case 'open_in_browser': return str(input, 'url')
    case 'command_output':
    case 'stop_command': return str(input, 'id')
    default: return shortPath(str(input, 'path'), workspace)
  }
}

function resultText(result?: ToolResultBlock): string {
  return (result?.content ?? []).map(c => (c.type === 'text' ? c.text : '')).join('\n')
}

function duration(ms: number): string {
  if (ms < 1_000) return `${ms} ms`
  if (ms < 60_000) return `${(ms / 1_000).toFixed(1)} s`
  return `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1_000)} s`
}

function Diff({ oldText, newText }: { oldText: string; newText: string }) {
  const removed = oldText.split('\n')
  const added = newText.split('\n')
  return (
    <div className="selectable max-h-[340px] overflow-auto font-mono text-[12px] leading-[1.6]">
      {removed.map((line, i) => (
        <div key={`r${i}`} className="flex bg-[rgba(255,92,108,0.08)] text-[#ffb3bb]">
          <span className="w-6 shrink-0 select-none pl-2 text-[rgba(255,92,108,0.6)]">-</span>
          <span className="whitespace-pre pr-3">{line || ' '}</span>
        </div>
      ))}
      {added.map((line, i) => (
        <div key={`a${i}`} className="flex bg-[rgba(52,211,153,0.08)] text-[#a7f3d0]">
          <span className="w-6 shrink-0 select-none pl-2 text-[rgba(52,211,153,0.6)]">+</span>
          <span className="whitespace-pre pr-3">{line || ' '}</span>
        </div>
      ))}
    </div>
  )
}

hljs.registerLanguage('powershell', powershell)

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** Highlighted HTML for a file's content, picking the language from its extension. */
function highlight(code: string, path: string): string {
  const ext = /\.([a-z0-9+]+)$/i.exec(path)?.[1]?.toLowerCase() ?? ''
  const language = ext && hljs.getLanguage(ext) ? ext : null
  if (!language) return escapeHtml(code)
  try {
    return hljs.highlight(code, { language, ignoreIllegals: true }).value
  } catch {
    return escapeHtml(code)
  }
}

/** A file being written: highlighted, with line numbers; while streaming it follows the end and shows a caret. */
function CodeView({ code, path, streaming }: { code: string; path: string; streaming: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const html = useMemo(() => highlight(code, path), [code, path])
  const lines = Math.max(1, code.split('\n').length)

  useLayoutEffect(() => {
    if (streaming && stick.current && box.current) box.current.scrollTop = box.current.scrollHeight
  }, [html, streaming])

  return (
    <div
      ref={box}
      onScroll={e => {
        const el = e.currentTarget
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
      }}
      className="selectable flex max-h-[380px] overflow-auto bg-[#07070a] font-mono text-[12.3px] leading-[1.65]"
    >
      <div aria-hidden className="sticky left-0 shrink-0 select-none border-r border-line bg-[#07070a] py-2.5 pl-3 pr-2.5 text-right text-fg-4">
        {Array.from({ length: lines }, (_, i) => <div key={i}>{i + 1}</div>)}
      </div>
      <pre className="m-0 min-w-0 flex-1 py-2.5 pl-3.5 pr-4">
        <code className="hljs" dangerouslySetInnerHTML={{ __html: html }} />
        {streaming && <span className="code-caret" />}
      </pre>
    </div>
  )
}

/** A command the way ChatGPT shows one: a terminal window, with the prompt, the command and its output together. */
function TerminalPane({ command, output, live, onDesktop }: { command: string; output: string; live: boolean; onDesktop: boolean }) {
  const t = useT()
  const box = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  useLayoutEffect(() => {
    if (stick.current && box.current) box.current.scrollTop = box.current.scrollHeight
  }, [output, live])

  return (
    <div className="bg-[#07070a]">
      <div className="flex h-8 items-center gap-2 border-b border-white/[0.06] px-3">
        <span className="flex items-center gap-[5px]" aria-hidden>
          <span className="h-[9px] w-[9px] rounded-full bg-[#ff5f57]" />
          <span className="h-[9px] w-[9px] rounded-full bg-[#febc2e]" />
          <span className="h-[9px] w-[9px] rounded-full bg-[#28c840]" />
        </span>
        <span className="text-[11.5px] font-medium text-fg-3">{t('tool.terminal')}</span>
        {onDesktop && (
          <span className="ml-auto inline-flex items-center gap-1 rounded-md bg-[rgba(123,63,242,0.16)] px-1.5 py-[1px] text-[10.5px] font-medium text-accent-light">
            {t('tool.on_pc')}
          </span>
        )}
      </div>
      <div
        ref={box}
        onScroll={e => {
          const el = e.currentTarget
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
        }}
        className="selectable max-h-[320px] overflow-auto px-3.5 py-2.5 font-mono text-[12.3px] leading-[1.65]"
      >
        <div className="whitespace-pre-wrap break-words text-fg">
          <span className="select-none text-[#7ee787]">PS&gt; </span>{command || (live ? '' : '…')}
          {live && !output && <span className="code-caret" />}
        </div>
        {output.trim() && <pre className="m-0 mt-1.5 whitespace-pre-wrap break-words text-fg-2">{output}</pre>}
        {live && output.trim() && <span className="code-caret" />}
      </div>
    </div>
  )
}

interface UiMatch {
  author: string
  slug: string
  name: string
  description: string
  /** CSS background taken from the component. Only gradients are accepted. */
  look?: string
  shot?: string
}

function safeShot(url?: string): string | null {
  if (!url) return null
  try {
    const parsed = new URL(url)
    if (parsed.protocol === 'https:' && parsed.hostname === 'cdn.21st.dev') return url
  } catch {
    return null
  }
  return null
}

function safeLook(look?: string): string | null {
  if (!look || look.length > 900) return null
  if (/url\s*\(|expression|javascript|\\|<|>/i.test(look)) return null
  if (!/^(?:linear|radial|conic)-gradient\(/i.test(look)) return null
  return look
}

function uiMatches(text: string): UiMatch[] | null {
  const at = text.indexOf('{"query"')
  if (at < 0) return null
  try {
    const parsed = JSON.parse(text.slice(at)) as { matches?: UiMatch[] }
    return Array.isArray(parsed.matches) ? parsed.matches : null
  } catch {
    return null
  }
}

function UiPicker({ matches }: { matches: UiMatch[] }) {
  const t = useT()
  const send = useApp(s => s.send)
  return (
    <div className="grid gap-2 p-3 sm:grid-cols-2">
      {matches.map(match => {
        const shot = safeShot(match.shot)
        const look = safeLook(match.look)
        return (
          <div key={`${match.author}/${match.slug}`} className="overflow-hidden rounded-xl border border-line bg-black/30">
            <div className="relative h-40 w-full bg-[#0a0a0c]" style={!shot && look ? { background: look } : undefined}>
              {shot ? (
                <img src={shot} alt="" className="h-full w-full object-cover object-top" draggable={false} />
              ) : !look ? (
                <div className="flex h-full items-center justify-center px-3 text-center text-[12px] text-fg-4">{t('tool.no_preview')}</div>
              ) : null}
            </div>
            <div className="flex items-center gap-2 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium text-fg">{match.name}</div>
                {match.description && <p className="m-0 mt-0.5 truncate text-[11.5px] text-fg-4">{match.description}</p>}
              </div>
              <button
                type="button"
                onClick={() => void send({
                  text: `Usa el componente "${match.name}" (${match.author}/${match.slug}). Léelo con read_ui y cópialo al proyecto como base.`,
                  attachments: [],
                })}
                className="shrink-0 cursor-pointer rounded-lg border-0 bg-accent px-2.5 py-1.5 text-[12px] font-medium text-white transition-colors hover:bg-accent-hover"
              >
                {t('tool.use_this')}
              </button>
            </div>
          </div>
        )
      })}
    </div>
  )
}

function Pre({ text, empty }: { text: string; empty: string }) {
  return (
    <pre className="selectable m-0 max-h-[300px] overflow-auto whitespace-pre-wrap break-words px-3.5 py-2.5 font-mono text-[12px] leading-[1.6] text-fg-2">
      {text.trim() ? text : <span className="text-fg-4">{empty}</span>}
    </pre>
  )
}

export const ToolCard = memo(function ToolCard({
  use,
  result,
  meta,
  running,
  output,
  waiting,
  workspace,
  streaming = false,
}: {
  use: ToolUseBlock
  result?: ToolResultBlock
  meta?: ToolRunMeta
  running: boolean
  output?: string
  waiting: boolean
  workspace: string
  /** The model is still writing this call's arguments. */
  streaming?: boolean
}) {
  const t = useT()
  const [open, setOpen] = useState<boolean | null>(null)
  const Icon = ICONS[use.name] ?? Programming
  const failed = meta?.status === 'error' || (!meta && result?.is_error)
  const writes = use.name === 'write_file' || use.name === 'edit_file'
  const terminal = use.name === 'run_command'
  const onDesktop = use.input.visible === true
  const label = t(`tool.${use.name}` as TranslationKey) || use.name
  const subtitle = toolSubtitle(use.name, use.input, workspace)
  const text = running ? output ?? '' : resultText(result) || output || ''
  const matches = use.name === 'find_ui' ? uiMatches(text) : null
  const expanded = open ?? ((streaming && (writes || terminal)) || (waiting && (writes || onDesktop)) || (running && (terminal || use.name === 'web_search' || use.name === 'web_fetch')) || (onDesktop && !failed) || Boolean(matches?.length))
  const content = str(use.input, 'content')

  let status: React.ReactNode
  if (streaming) {
    status = (
      <span className="inline-flex items-center gap-1.5 text-[11.5px] text-accent-light">
        <Spinner size={12} />
        {use.name === 'write_file' && content ? t('tool.writing_lines', { n: String(content.split('\n').length) }) : t('tool.writing')}
      </span>
    )
  } else if (waiting) status = <span className="text-[11.5px] text-warn">{t('tool.waiting')}</span>
  else if (running) status = <Spinner size={13} className="text-accent-light" />
  else if (meta?.status === 'denied') status = <span className="inline-flex items-center gap-1 text-[11.5px] text-fg-3"><Forbidden size={13} />{t('tool.denied')}</span>
  else if (meta?.status === 'cancelled') status = <span className="inline-flex items-center gap-1 text-[11.5px] text-fg-3"><Forbidden size={13} />{t('tool.cancelled')}</span>
  else if (failed) status = <span className="inline-flex items-center gap-1 text-[11.5px] text-danger"><CloseFilled size={14} />{meta ? duration(meta.durationMs) : t('tool.error')}</span>
  else if (meta || result) status = onDesktop
    ? <span className="inline-flex items-center gap-1 text-[11.5px] text-accent-light"><CheckFilled size={14} />{t('tool.on_pc')}</span>
    : <span className="inline-flex items-center gap-1 text-[11.5px] text-fg-4"><CheckFilled size={14} className="text-ok" />{meta ? duration(meta.durationMs) : ''}</span>

  return (
    <div className={cx('my-1.5 overflow-hidden rounded-xl border transition-colors', expanded ? 'border-line-2 bg-[#09090c]' : 'border-line bg-[rgba(255,255,255,0.015)]', waiting && 'border-[rgba(245,181,68,0.35)]')}>
      <button
        type="button"
        onClick={() => setOpen(!expanded)}
        className="flex h-10 w-full cursor-pointer items-center gap-2.5 border-0 bg-transparent px-3 text-left hover:bg-[rgba(255,255,255,0.02)]"
      >
        <span className={cx('inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md', running || streaming ? 'bg-accent-soft text-accent-light' : 'bg-[rgba(255,255,255,0.05)] text-fg-3')}>
          <Icon size={14} />
        </span>
        <span className="shrink-0 text-[12.8px] font-medium text-fg">{terminal ? t('tool.terminal') : label}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-fg-3">{subtitle}</span>
        <span className="shrink-0">{status}</span>
        <ChevronRight size={14} className={cx('shrink-0 text-fg-4 transition-transform duration-150', expanded && 'rotate-90')} />
      </button>
      {expanded && (
        <div className="border-t border-line">
          {terminal ? (
            <TerminalPane command={str(use.input, 'command')} output={streaming ? '' : text} live={streaming || running} onDesktop={onDesktop} />
          ) : use.name === 'edit_file' ? (
            <>
              <Diff oldText={str(use.input, 'old_string')} newText={str(use.input, 'new_string')} />
              {failed && <Pre text={text} empty="" />}
            </>
          ) : use.name === 'write_file' ? (
            <>
              {content || streaming
                ? <CodeView code={content} path={str(use.input, 'path')} streaming={streaming} />
                : <Pre text="" empty={t('tool.no_output')} />}
              {failed && <Pre text={text} empty="" />}
            </>
          ) : matches?.length ? (
            <UiPicker matches={matches} />
          ) : (
            <Pre text={text} empty={running ? '…' : t('tool.no_output')} />
          )}
        </div>
      )}
    </div>
  )
})
