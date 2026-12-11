import { createContext, memo, useContext, useState, type ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import rehypeHighlight from 'rehype-highlight'
import remarkGfm from 'remark-gfm'
import { useT } from '../i18n'
import { useApp } from '../store'
import { CheckCircle, Copy, CopyCheck, WidgetAdd } from './icons'
import { Button, Spinner, cx } from './ui'

interface HastNode {
  type: string
  value?: string
  tagName?: string
  properties?: { className?: string[] }
  children?: HastNode[]
}

function hastText(node: HastNode | undefined): string {
  if (!node) return ''
  if (node.type === 'text') return node.value ?? ''
  return (node.children ?? []).map(hastText).join('')
}

/** A Lua block that returns a plugin table gets an install button. */
export function looksLikePlugin(language: string, code: string): boolean {
  return language === 'lua' && /return\s*\{/.test(code) && /\bname\s*=/.test(code) && /\b(instructions|commands|subagent)\s*=/.test(code)
}

function CopyButton({ text }: { text: string }) {
  const t = useT()
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true)
          window.setTimeout(() => setCopied(false), 1_600)
        })
      }}
      className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-1.5 text-[11.5px] text-fg-3 transition-colors hover:bg-hover hover:text-fg"
    >
      {copied ? <CopyCheck size={13} className="text-ok" /> : <Copy size={13} />}
      {copied ? t('common.copied') : t('common.copy')}
    </button>
  )
}

/** True while the text is still streaming in; plugin install buttons wait until the code is complete. */
export const StreamingContext = createContext(false)

function PluginInstall({ code }: { code: string }) {
  const t = useT()
  const toast = useApp(s => s.toast)
  const setPlugins = useApp(s => s.setPlugins)
  // Installed state comes from the plugin list, so it survives re-renders and app restarts.
  const id = /\bid\s*=\s*["']([^"']+)["']/.exec(code)?.[1]
  const installed = useApp(s => Boolean(id && s.plugins.some(p => p.id === id && !p.builtin)))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const install = async () => {
    setBusy(true)
    setError(null)
    const result = await window.abyss.plugins.install(code)
    setBusy(false)
    if (result.ok) {
      setPlugins(await window.abyss.plugins.list())
      toast('ok', t('plugin_card.done', { name: result.plugin?.name ?? '' }))
    } else {
      setError(result.error ?? 'Error')
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-line-2 bg-[linear-gradient(90deg,rgba(123,63,242,0.14),rgba(123,63,242,0.02))] px-3.5 py-2.5">
      <WidgetAdd size={18} className="text-accent-light" />
      <span className="flex-1 text-[12.5px] text-fg-2">{t('plugin_card.title')}</span>
      {error && <span className="basis-full text-[12px] text-danger">{error}</span>}
      {installed && (
        <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-ok">
          <CheckCircle size={16} /> {t('plugin_card.installed')}
        </span>
      )}
      <Button variant={installed ? 'secondary' : 'primary'} className="h-8 px-3" onClick={() => void install()} disabled={busy}>
        {busy ? <Spinner size={13} /> : <WidgetAdd size={15} />}
        {installed ? t('plugin_card.update') : t('plugin_card.install')}
      </Button>
    </div>
  )
}

function CodeBlock({ node, children }: { node?: HastNode; children?: ReactNode }) {
  const code = node?.children?.find(c => c.tagName === 'code')
  const classes = code?.properties?.className ?? []
  const language = (classes.find(c => c.startsWith('language-')) ?? '').replace('language-', '')
  const text = hastText(code).replace(/\n$/, '')
  const streaming = useContext(StreamingContext)
  const plugin = looksLikePlugin(language, text)

  return (
    <div className={cx('my-3 overflow-hidden rounded-xl border bg-[#07070a]', plugin ? 'border-[rgba(123,63,242,0.45)]' : 'border-line-2')}>
      <div className="flex h-8 items-center justify-between border-b border-line px-3">
        <span className="font-mono text-[11.5px] lowercase text-fg-4">{language || 'text'}</span>
        <CopyButton text={text} />
      </div>
      <pre className="selectable m-0 max-h-[520px] overflow-auto px-4 py-3 font-mono text-[12.8px] leading-[1.65]">{children}</pre>
      {plugin && !streaming && <PluginInstall code={text} />}
    </div>
  )
}

const components = {
  pre: CodeBlock as never,
  a: ({ href, children }: { href?: string; children?: ReactNode }) => (
    <a
      href={href}
      onClick={e => {
        e.preventDefault()
        if (href) void window.abyss.app.openExternal(href)
      }}
    >
      {children}
    </a>
  ),
}

export const Markdown = memo(function Markdown({ text, streaming = false }: { text: string; streaming?: boolean }) {
  return (
    <StreamingContext.Provider value={streaming}>
      <div className="markdown selectable">
        <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[[rehypeHighlight, { detect: false }]]} components={components}>
          {text}
        </ReactMarkdown>
      </div>
    </StreamingContext.Provider>
  )
})
