import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useT } from '../i18n'
import { useApp, useLive } from '../store'
import { ApprovalBar } from './ApprovalBar'
import { Composer, type ComposerHandle } from './Composer'
import { EmptyState } from './EmptyState'
import { Messages } from './Messages'
import { WindowControls } from './WindowControls'
import { FolderOpen, Globe, NewChat, Paperclip, SidebarIcon, WidgetAdd } from './icons'
import { Tooltip, cx } from './ui'

function folderName(p: string): string {
  const parts = p.replace(/[\\/]+$/, '').split(/[\\/]/)
  return parts.at(-1) || p
}

function WorkspaceChip() {
  const t = useT()
  const chat = useApp(s => s.chat)
  const settings = useApp(s => s.settings)
  const setSettingsView = useApp(s => s.setSettingsView)
  if (!chat || !settings) return null
  const empty = chat.messages.length === 0
  const path = empty ? settings.workspace ?? settings.defaultWorkspace : chat.workspace
  return (
    <Tooltip label={<span><b>{empty ? t('header.change_workspace') : t('header.open_workspace')}</b><br /><span className="font-mono text-[11px] text-fg-3">{path}</span></span>} side="bottom">
      <button
        type="button"
        onClick={async () => {
          if (empty) setSettingsView(await window.abyss.workspace.pick())
          else void window.abyss.workspace.open(path)
        }}
        className="no-drag inline-flex h-7 max-w-[260px] cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-[rgba(255,255,255,0.02)] px-2.5 text-[12px] text-fg-2 transition-colors hover:border-line-strong hover:text-fg"
      >
        <FolderOpen size={14} className="shrink-0 text-accent-light" />
        <span className="truncate font-mono">{folderName(path)}</span>
      </button>
    </Tooltip>
  )
}

function BrowserButton() {
  const t = useT()
  const open = useApp(s => s.browserOpen)
  const toggle = useApp(s => s.toggleBrowser)
  return (
    <Tooltip label={open ? t('browser.close') : t('browser.open')} side="bottom">
      <button
        type="button"
        aria-label={open ? t('browser.close') : t('browser.open')}
        aria-pressed={open}
        onClick={toggle}
        className={cx(
          'no-drag inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border-0 p-0 transition-colors',
          open ? 'bg-accent-soft text-accent-light' : 'bg-transparent text-fg-3 hover:bg-hover hover:text-fg',
        )}
      >
        <Globe size={16} />
      </button>
    </Tooltip>
  )
}

export function ChatView() {
  const t = useT()
  const chat = useApp(s => s.chat)
  const historyOpen = useApp(s => s.historyOpen)
  const toggleHistory = useApp(s => s.toggleHistory)
  const newChat = useApp(s => s.newChat)
  const live = useLive(chat?.id)
  const composer = useRef<ComposerHandle>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const [dragging, setDragging] = useState(false)
  const dragDepth = useRef(0)

  const empty = !chat || (chat.messages.length === 0 && !live.busy)
  const title = chat?.title || (chat?.mode === 'build-plugin' ? 'Build Plugin' : '')

  // Follow new content while the user is at the bottom; leave them alone if they scrolled up.
  useLayoutEffect(() => {
    const el = scroller.current
    const inner = content.current
    if (!el || !inner) return
    const observer = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight
    })
    observer.observe(inner)
    return () => observer.disconnect()
  }, [chat?.id, empty])

  useEffect(() => {
    stick.current = true
    const el = scroller.current
    if (el) el.scrollTop = el.scrollHeight
  }, [chat?.id, chat?.messages.length])

  const onScroll = () => {
    const el = scroller.current
    if (!el) return
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
  }

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault()
    dragDepth.current = 0
    setDragging(false)
    const files = Array.from(e.dataTransfer.files)
    if (files.length) composer.current?.addFiles(files)
  }

  return (
    <main
      className="relative flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl bg-primary"
      onDragEnter={e => {
        if (!e.dataTransfer.types.includes('Files')) return
        dragDepth.current++
        setDragging(true)
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1)
        if (dragDepth.current === 0) setDragging(false)
      }}
      onDragOver={e => e.preventDefault()}
      onDrop={onDrop}
    >
      {empty && <div className="abyss-glow pointer-events-none absolute inset-0" />}

      <header className="drag relative z-10 flex h-12 shrink-0 items-center gap-3 pl-3 pr-2">
        <div className="no-drag flex items-center gap-0.5">
          <Tooltip label={historyOpen ? t('header.hide_chats') : t('header.show_chats')} side="bottom">
            <button
              type="button"
              aria-label={historyOpen ? t('header.hide_chats') : t('header.show_chats')}
              aria-pressed={historyOpen}
              onClick={toggleHistory}
              className={cx('inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border-0 p-0 transition-colors', historyOpen ? 'bg-hover text-fg' : 'bg-transparent text-fg-3 hover:bg-hover hover:text-fg')}
            >
              <SidebarIcon size={16} />
            </button>
          </Tooltip>
          <Tooltip label={t('sidebar.new_chat')} side="bottom">
            <button
              type="button"
              aria-label={t('sidebar.new_chat')}
              onClick={() => void newChat()}
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent p-0 text-fg-3 transition-colors hover:bg-hover hover:text-fg"
            >
              <NewChat size={16} />
            </button>
          </Tooltip>
        </div>
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          {chat?.mode === 'build-plugin' && <WidgetAdd size={16} className="shrink-0 text-accent-light" />}
          <h1 className="m-0 truncate text-[13.5px] font-medium text-fg-2">{title}</h1>
        </div>
        <WorkspaceChip />
        <BrowserButton />
        <WindowControls />
      </header>

      <div ref={scroller} onScroll={onScroll} className="relative z-0 min-h-0 flex-1 overflow-y-auto">
        <div ref={content} className="mx-auto w-full max-w-[820px] px-6 pb-8 pt-2">
          {empty ? <EmptyState /> : chat && <Messages chat={chat} live={live} />}
        </div>
      </div>

      <div className="relative z-10 mx-auto w-full max-w-[820px] px-6 pb-5">
        <AnimatePresence>
          {chat && live.approvals[0] && <ApprovalBar key={live.approvals[0].requestId} approval={live.approvals[0]} workspace={chat.workspace} />}
        </AnimatePresence>
        <Composer ref={composer} />
      </div>

      <AnimatePresence>
        {dragging && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="pointer-events-none absolute inset-3 z-50 flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-[rgba(123,63,242,0.6)] bg-[rgba(10,6,20,0.85)]"
          >
            <Paperclip size={30} className="text-accent-light" />
            <span className="text-[14px] font-medium text-fg">{t('composer.drop')}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  )
}
