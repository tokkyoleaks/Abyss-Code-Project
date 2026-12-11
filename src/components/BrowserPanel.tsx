import { motion } from 'framer-motion'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { BrowserState } from '@shared/types'
import { useT } from '../i18n'
import { useApp } from '../store'
import { Close, ExternalLink, Maximize, Minimize, Monitor, Refresh } from './icons'
import { cx } from './ui'

const EMPTY: BrowserState = { url: '', title: '', loading: false, canGoBack: false, canGoForward: false }
const MIN_WIDTH = 320
const DEFAULT_WIDTH = 460
/** The chat next to the panel never gets narrower than this. */
const CHAT_MIN = 560
const QUICK = ['localhost:3000', 'localhost:5173', 'localhost:8080']

/** Widest the panel can be: everything right of the chat's left edge, minus the chat's minimum. */
function measureMax(panel: HTMLElement | null): number {
  const chat = panel?.previousElementSibling
  if (!panel || !(chat instanceof HTMLElement)) return Math.max(MIN_WIDTH, window.innerWidth - 760)
  // Layout offsets ignore the slide-in transform, unlike getBoundingClientRect.
  const room = panel.offsetLeft + panel.offsetWidth - chat.offsetLeft
  return Math.max(MIN_WIDTH, Math.floor(room - CHAT_MIN - 6))
}
const clamp = (width: number, max: number) => Math.min(Math.max(width, MIN_WIDTH), max)

function IconButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        'no-drag inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent p-0 text-fg-3 transition-colors',
        disabled ? 'cursor-default opacity-30' : 'hover:bg-hover hover:text-fg',
      )}
    >
      {children}
    </button>
  )
}

function EmptyState({ onPick }: { onPick: (address: string) => void }) {
  const t = useT()
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 px-8 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-line-2 bg-white/[0.03] text-fg-3">
        <Monitor size={22} />
      </div>
      <div className="text-[14px] font-semibold text-fg">{t('browser.empty_title')}</div>
      <p className="m-0 max-w-[300px] text-[12.5px] leading-relaxed text-fg-3">{t('browser.empty_body')}</p>
      <div className="mt-1 flex flex-wrap items-center justify-center gap-1.5">
        <span className="text-[11.5px] text-fg-4">{t('browser.empty_hint')}</span>
        {QUICK.map(address => (
          <button
            key={address}
            type="button"
            onClick={() => onPick(address)}
            className="no-drag cursor-pointer rounded-full border border-line-2 bg-transparent px-2.5 py-1 font-mono text-[11.5px] text-fg-2 transition-colors hover:border-[rgba(123,63,242,0.55)] hover:text-fg"
          >
            {address}
          </button>
        ))}
      </div>
    </div>
  )
}

/**
 * Right-hand browser for previews, the way Grok and ChatGPT open a side panel.
 * The page is a native view laid over the empty area; the left edge resizes the panel.
 */
export function BrowserPanel() {
  const t = useT()
  const closeBrowser = useApp(s => s.closeBrowser)
  const settingsOpen = useApp(s => s.settingsOpen)
  const savedWidth = useApp(s => s.browserWidth)
  const setBrowserWidth = useApp(s => s.setBrowserWidth)
  const panel = useRef<HTMLElement>(null)
  const hole = useRef<HTMLDivElement>(null)
  const typing = useRef(false)
  const [page, setPage] = useState<BrowserState>(EMPTY)
  const [address, setAddress] = useState('')
  const [max, setMax] = useState(() => Math.max(MIN_WIDTH, window.innerWidth - 760))
  /** Width while the user drags the edge; null when not dragging. */
  const [dragWidth, setDragWidth] = useState<number | null>(null)
  const [settled, setSettled] = useState(false)

  const width = clamp(dragWidth ?? savedWidth, max)
  const dragging = dragWidth !== null
  const expanded = width >= max - 8

  useEffect(() => {
    void window.abyss.browser.state().then(current => {
      setPage(current)
      if (!typing.current) setAddress(current.url)
    })
    return window.abyss.browser.onState(next => {
      setPage(next)
      if (!typing.current) setAddress(next.url)
    })
  }, [])

  // The limit depends on the window and on the sidebar, so it is measured from the layout.
  useLayoutEffect(() => {
    const update = () => setMax(measureMax(panel.current))
    update()
    const observer = new ResizeObserver(update)
    if (panel.current?.parentElement) observer.observe(panel.current.parentElement)
    window.addEventListener('resize', update)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [])

  const sendBounds = useCallback(() => {
    const el = hole.current
    if (!el) return
    const box = el.getBoundingClientRect()
    // The native page stays hidden while the panel slides in, while dragging (so the
    // drag keeps receiving the mouse) and under the settings screen.
    if (!settled || dragging || settingsOpen || box.width < 20 || box.height < 20) {
      void window.abyss.browser.hide()
      return
    }
    void window.abyss.browser.setBounds({ x: box.x, y: box.y, width: box.width, height: box.height })
  }, [settled, dragging, settingsOpen])

  useLayoutEffect(() => {
    const el = hole.current
    if (!el) return
    sendBounds()
    const observer = new ResizeObserver(sendBounds)
    observer.observe(el)
    window.addEventListener('resize', sendBounds)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', sendBounds)
    }
  }, [sendBounds])

  useEffect(() => () => void window.abyss.browser.hide(), [])

  const go = (input: string) => {
    typing.current = false
    setAddress(input)
    void window.abyss.browser.navigate(input)
  }

  const startDrag = (event: React.PointerEvent) => {
    event.preventDefault()
    const startX = event.clientX
    const startWidth = width
    const limit = measureMax(panel.current)
    let latest = startWidth
    setMax(limit)
    setDragWidth(startWidth)
    const onMove = (e: PointerEvent) => {
      latest = clamp(startWidth + (startX - e.clientX), limit)
      setDragWidth(latest)
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      setBrowserWidth(latest)
      setDragWidth(null)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  return (
    <motion.aside
      ref={panel}
      initial={{ opacity: 0, x: 28 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 28 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      onAnimationComplete={() => setSettled(true)}
      style={{ width }}
      className="relative h-full shrink-0"
    >
      {/* Left edge: drag to make the panel bigger or smaller; double click to toggle. */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t('browser.resize')}
        title={t('browser.resize')}
        onPointerDown={startDrag}
        onDoubleClick={() => setBrowserWidth(expanded ? DEFAULT_WIDTH : max)}
        className="no-drag group absolute -left-[7px] top-0 z-10 flex h-full w-[10px] cursor-col-resize items-center justify-center"
      >
        <div className={cx('h-10 w-[3px] rounded-full transition-colors', dragging ? 'bg-accent' : 'bg-transparent group-hover:bg-white/25')} />
      </div>

      <div className="flex h-full w-full flex-col overflow-hidden rounded-2xl border border-line bg-[#0c0c10]">
        <header className="flex h-12 shrink-0 items-center gap-1 px-2">
          <IconButton label={t('browser.back')} disabled={!page.canGoBack} onClick={() => window.abyss.browser.go('back')}>
            <svg width="15" height="15" viewBox="0 0 15 15" aria-hidden><path d="M9.5 3L5 7.5 9.5 12" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </IconButton>
          <IconButton label={t('browser.forward')} disabled={!page.canGoForward} onClick={() => window.abyss.browser.go('forward')}>
            <svg width="15" height="15" viewBox="0 0 15 15" aria-hidden><path d="M5.5 3L10 7.5 5.5 12" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </IconButton>
          <IconButton label={t('browser.reload')} disabled={!page.url} onClick={() => window.abyss.browser.go('reload')}>
            <Refresh size={15} className={page.loading ? 'spin' : ''} />
          </IconButton>
          <form
            className="min-w-0 flex-1"
            onSubmit={e => {
              e.preventDefault()
              go(address)
            }}
          >
            <input
              value={address}
              onChange={e => setAddress(e.target.value)}
              onFocus={e => { typing.current = true; e.currentTarget.select() }}
              onBlur={() => { typing.current = false; setAddress(page.url) }}
              placeholder={t('browser.placeholder')}
              spellCheck={false}
              className="no-drag h-8 w-full rounded-full border border-line-2 bg-black/40 px-3 text-[12.5px] text-fg outline-none transition-colors placeholder:text-fg-4 focus:border-[rgba(123,63,242,0.55)]"
            />
          </form>
          {page.url && (
            <IconButton label={t('browser.blank')} onClick={() => { setAddress(''); void window.abyss.browser.go('blank') }}>
              <svg width="15" height="15" viewBox="0 0 15 15" aria-hidden><rect x="3" y="2.5" width="9" height="10" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.3" /></svg>
            </IconButton>
          )}
          {page.url && (
            <IconButton label={t('browser.external')} onClick={() => window.abyss.browser.openExternal()}>
              <ExternalLink size={15} />
            </IconButton>
          )}
          <IconButton
            label={expanded ? t('browser.shrink') : t('browser.expand')}
            onClick={() => setBrowserWidth(expanded ? DEFAULT_WIDTH : max)}
          >
            {expanded ? <Minimize size={15} /> : <Maximize size={15} />}
          </IconButton>
          <IconButton label={t('browser.close')} onClick={closeBrowser}>
            <Close size={15} />
          </IconButton>
        </header>
        <div className="h-[2px] shrink-0">{page.loading && <div className="h-full animate-pulse bg-accent" />}</div>
        <div ref={hole} className="relative min-h-0 flex-1 bg-[#07070a]">
          {!page.url && <EmptyState onPick={go} />}
          {page.url && (dragging || !settled) && (
            <div className="flex h-full items-center justify-center px-6 text-center text-[12px] text-fg-4">
              <span className="truncate">{page.title || page.url}</span>
            </div>
          )}
        </div>
      </div>
      {/* While dragging, a cover keeps the resize cursor and the mouse over the whole window. */}
      {dragging && createPortal(<div className="fixed inset-0 z-[100] cursor-col-resize" />, document.body)}
    </motion.aside>
  )
}
