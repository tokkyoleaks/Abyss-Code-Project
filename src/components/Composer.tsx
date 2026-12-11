import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import type { OutgoingAttachment, PluginCommand } from '@shared/types'
import { useT } from '../i18n'
import { useLogo } from '../logos'
import { useApp, useLive } from '../store'
import { formatBytes, MAX_IMAGE_BYTES, MAX_TEXT_BYTES, readAttachment } from './attachments'
import { AccessPicker, ModelPicker } from './Pickers'
import { ArrowUp, Close, CodeFile, Paperclip, Stop, WidgetAdd } from './icons'
import { IconButton, Tooltip, cx } from './ui'

export interface ComposerHandle {
  addFiles(files: File[]): void
  focus(): void
}

interface SlashItem extends PluginCommand {
  plugin: string
}

export const Composer = forwardRef<ComposerHandle>(function Composer(_props, ref) {
  const t = useT()
  const { mark } = useLogo()
  const chat = useApp(s => s.chat)
  const live = useLive(chat?.id)
  const settings = useApp(s => s.settings)
  const models = useApp(s => s.models)
  const plugins = useApp(s => s.plugins)
  const seed = useApp(s => s.composerSeed)
  const send = useApp(s => s.send)
  const sendQuickPrompt = useApp(s => s.sendQuickPrompt)
  const stop = useApp(s => s.stop)
  const toast = useApp(s => s.toast)
  const openSettings = useApp(s => s.openSettings)

  const [text, setText] = useState('')
  const [files, setFiles] = useState<OutgoingAttachment[]>([])
  const [slashIndex, setSlashIndex] = useState(0)
  const textarea = useRef<HTMLTextAreaElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  const busy = live.busy
  const vision = models.find(m => m.id === settings?.model)?.vision ?? false

  // Grow with the text, up to a limit.
  useEffect(() => {
    const el = textarea.current
    if (!el) return
    el.style.height = '0px'
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`
  }, [text])

  useEffect(() => {
    if (!seed) return
    setText(seed.text)
    requestAnimationFrame(() => {
      const el = textarea.current
      if (!el) return
      el.focus()
      el.setSelectionRange(seed.text.length, seed.text.length)
    })
  }, [seed])

  useEffect(() => { textarea.current?.focus() }, [chat?.id])

  const addFiles = async (list: File[]) => {
    const results = await Promise.all(list.slice(0, 10).map(readAttachment))
    const ok: OutgoingAttachment[] = []
    for (const result of results) {
      if ('data' in result) {
        ok.push(result)
      } else if (result.kind === 'too-big') {
        const max = /\.(png|jpe?g|gif|webp|bmp)$/i.test(result.name) ? MAX_IMAGE_BYTES : MAX_TEXT_BYTES
        toast('error', t('composer.too_big', { name: result.name, max: formatBytes(max) }))
      } else {
        toast('error', t('composer.unsupported', { name: result.name }))
      }
    }
    if (ok.some(f => f.kind === 'image') && !vision) toast('info', t('composer.no_vision'))
    setFiles(prev => [...prev, ...ok].slice(0, 10))
  }

  useImperativeHandle(ref, () => ({
    addFiles: list => void addFiles(list),
    focus: () => textarea.current?.focus(),
  }))

  // Plugin commands shown when the message starts with "/".
  const slash = useMemo<SlashItem[] | null>(() => {
    if (!text.startsWith('/') || text.includes('\n') || text.includes(' ')) return null
    const query = text.slice(1).toLowerCase()
    return plugins
      .filter(p => p.enabled)
      .flatMap(p => p.commands.map(c => ({ ...c, plugin: p.name })))
      .filter(c => c.name.includes(query))
  }, [text, plugins])

  useEffect(() => setSlashIndex(0), [slash?.length])

  const ensureConnected = (): boolean => {
    if (settings?.ready) return true
    toast('info', t('composer.not_connected'))
    openSettings('connection')
    return false
  }

  const submit = async () => {
    if (busy) return
    const body = text.trim()
    if (!body && files.length === 0) return
    if (!ensureConnected()) return
    if (files.some(f => f.kind === 'image') && !vision) {
      toast('error', t('composer.no_vision'))
      return
    }
    const ok = await send({ text: body, attachments: files })
    if (ok) {
      setText('')
      setFiles([])
    }
  }

  const runCommand = async (command: SlashItem) => {
    if (!ensureConnected() || busy) return
    setText('')
    await send({ text: command.prompt, attachments: [], kind: 'quick', label: `/${command.name}` })
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (slash && slash.length > 0) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setSlashIndex(i => (i + 1) % slash.length); return }
      if (e.key === 'ArrowUp') { e.preventDefault(); setSlashIndex(i => (i - 1 + slash.length) % slash.length); return }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); void runCommand(slash[slashIndex]!); return }
    }
    if (e.key === 'Escape' && slash) { setText(''); return }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      void submit()
    }
  }

  const onPaste = (e: React.ClipboardEvent) => {
    const pasted = Array.from(e.clipboardData.files)
    if (pasted.length > 0) {
      e.preventDefault()
      void addFiles(pasted)
    }
  }

  const canSend = (text.trim().length > 0 || files.length > 0) && !busy

  return (
    <div className="relative">
      {slash && (
        <div className="absolute bottom-full left-0 right-0 mb-2 overflow-hidden rounded-xl border border-line-2 bg-elevated p-1.5 shadow-[0_18px_50px_rgba(0,0,0,0.6)]">
          <p className="m-0 flex items-center gap-1.5 px-2.5 pb-1.5 pt-1 text-[11px] font-medium uppercase tracking-[0.06em] text-fg-4">
            <WidgetAdd size={12} /> {t('composer.commands')}
          </p>
          {slash.length === 0 ? (
            <p className="m-0 px-2.5 py-2 text-[12.5px] text-fg-3">{t('composer.no_commands')}</p>
          ) : (
            slash.map((command, i) => (
              <button
                key={`${command.plugin}/${command.name}`}
                type="button"
                onMouseEnter={() => setSlashIndex(i)}
                onClick={() => void runCommand(command)}
                className={cx('flex w-full cursor-pointer items-center gap-3 rounded-lg border-0 px-2.5 py-2 text-left', i === slashIndex ? 'bg-accent-soft' : 'bg-transparent')}
              >
                <span className="font-mono text-[13px] text-accent-light">/{command.name}</span>
                <span className="min-w-0 flex-1 truncate text-[12.5px] text-fg-2">{command.description}</span>
                <span className="shrink-0 text-[11px] text-fg-4">{command.plugin}</span>
              </button>
            ))
          )}
        </div>
      )}

      <div className="abyss-border rounded-2xl bg-elevated shadow-[0_20px_60px_rgba(0,0,0,0.55)] transition-shadow focus-within:shadow-[0_0_0_1px_rgba(123,63,242,0.35),0_20px_60px_rgba(0,0,0,0.55)]">
        {files.length > 0 && (
          <div className="flex flex-wrap gap-2 px-3 pt-3">
            {files.map((file, i) => (
              <div key={`${file.name}-${i}`} className="group relative flex h-12 items-center gap-2 rounded-xl border border-line-2 bg-panel pr-3 pl-1.5">
                {file.kind === 'image' ? (
                  <img src={`data:${file.mediaType};base64,${file.data}`} alt="" className="h-9 w-9 rounded-lg object-cover" />
                ) : (
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent-soft text-accent-light"><CodeFile size={17} /></span>
                )}
                <span className="flex max-w-[160px] flex-col">
                  <span className="truncate text-[12.5px] text-fg">{file.name}</span>
                  <span className="text-[11px] text-fg-4">{formatBytes(file.size)}</span>
                </span>
                <button
                  type="button"
                  aria-label={t('common.delete')}
                  onClick={() => setFiles(prev => prev.filter((_, j) => j !== i))}
                  className="absolute -right-1.5 -top-1.5 hidden h-5 w-5 cursor-pointer items-center justify-center rounded-full border border-line-strong bg-panel p-0 text-fg-2 group-hover:flex"
                >
                  <Close size={11} />
                </button>
              </div>
            ))}
          </div>
        )}

        <textarea
          ref={textarea}
          value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          rows={1}
          placeholder={chat?.mode === 'build-plugin' ? t('composer.placeholder_build') : t('composer.placeholder')}
          className="block max-h-[240px] min-h-[52px] w-full resize-none border-0 bg-transparent px-4 pt-3.5 pb-1 text-[14.5px] leading-relaxed text-fg outline-none placeholder:text-fg-4"
        />

        <div className="flex items-center gap-1 px-2 pb-2 pt-1">
          <input
            ref={fileInput}
            type="file"
            multiple
            className="hidden"
            onChange={e => {
              void addFiles(Array.from(e.target.files ?? []))
              e.target.value = ''
            }}
          />
          <IconButton label={t('composer.attach')} onClick={() => fileInput.current?.click()}>
            <Paperclip size={18} />
          </IconButton>
          <Tooltip label={t('composer.abyss_tooltip')}>
            <button
              type="button"
              disabled={busy}
              onClick={() => { if (ensureConnected()) void sendQuickPrompt() }}
              className="group inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[rgba(123,63,242,0.45)] bg-[linear-gradient(135deg,rgba(123,63,242,0.28),rgba(123,63,242,0.08))] px-2.5 text-[12.5px] font-semibold text-white transition-all hover:border-[rgba(141,87,255,0.8)] hover:shadow-[0_0_18px_rgba(123,63,242,0.45)] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <img src={mark} alt="" className="h-4 w-4 object-contain" draggable={false} />
              {t('composer.abyss')}
            </button>
          </Tooltip>
          <AccessPicker />
          <div className="flex-1" />
          <ModelPicker />
          {busy ? (
            <Tooltip label={t('composer.stop')}>
              <button
                type="button"
                aria-label={t('composer.stop')}
                onClick={stop}
                className="ml-1 inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-line-strong bg-panel p-0 text-fg transition-colors hover:bg-[#23232c]"
              >
                <Stop size={16} />
              </button>
            </Tooltip>
          ) : (
            <Tooltip label={t('composer.send')}>
              <button
                type="button"
                aria-label={t('composer.send')}
                disabled={!canSend}
                onClick={() => void submit()}
                className={cx(
                  'ml-1 inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border-0 p-0 transition-all',
                  canSend ? 'bg-accent text-white shadow-[0_6px_20px_rgba(123,63,242,0.45)] hover:bg-accent-hover' : 'cursor-not-allowed bg-[rgba(255,255,255,0.06)] text-fg-4',
                )}
              >
                <ArrowUp size={18} />
              </button>
            </Tooltip>
          )}
        </div>
      </div>
    </div>
  )
})
