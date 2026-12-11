import { useMemo, useState } from 'react'
import type { ChatSummary } from '@shared/types'
import { useT, type TranslationKey } from '../i18n'
import { useApp } from '../store'
import { ChatIcon, Pen, Search, Trash, WidgetAdd } from './icons'
import { ConfirmButton, Spinner, Tooltip, cx } from './ui'

const DAY = 86_400_000

function bucket(ts: number): TranslationKey {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  const today = start.getTime()
  if (ts >= today) return 'history.today'
  if (ts >= today - DAY) return 'history.yesterday'
  if (ts >= today - 7 * DAY) return 'history.week'
  return 'history.older'
}

function ChatRow({ chat, active }: { chat: ChatSummary; active: boolean }) {
  const t = useT()
  const openChat = useApp(s => s.openChat)
  const deleteChat = useApp(s => s.deleteChat)
  const renameChat = useApp(s => s.renameChat)
  const busy = useApp(s => s.live[chat.id]?.busy ?? false)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(chat.title)

  const commit = () => {
    setEditing(false)
    if (draft.trim() && draft.trim() !== chat.title) void renameChat(chat.id, draft)
  }

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => !editing && void openChat(chat.id)}
      onKeyDown={e => { if (e.key === 'Enter' && !editing) void openChat(chat.id) }}
      className={cx(
        'group relative flex h-9 cursor-pointer items-center gap-2 rounded-lg px-2.5 text-[13px] transition-colors',
        active ? 'bg-active text-fg' : 'text-fg-2 hover:bg-hover hover:text-fg',
      )}
    >
      {chat.mode === 'build-plugin'
        ? <WidgetAdd size={15} className="shrink-0 text-accent-light" />
        : busy ? <Spinner size={13} className="text-accent-light" /> : <ChatIcon size={15} className="shrink-0 text-fg-4" />}
      {editing ? (
        <input
          autoFocus
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onBlur={commit}
          onClick={e => e.stopPropagation()}
          onKeyDown={e => {
            if (e.key === 'Enter') commit()
            if (e.key === 'Escape') { setEditing(false); setDraft(chat.title) }
          }}
          className="h-7 min-w-0 flex-1 rounded-md border border-line-strong bg-canvas px-2 text-[13px] text-fg outline-none"
        />
      ) : (
        <span className="min-w-0 flex-1 truncate">{chat.title || t('history.untitled')}</span>
      )}
      {!editing && (
        <div className="absolute right-1 hidden items-center gap-0.5 rounded-md bg-panel pl-1 group-hover:flex">
          <Tooltip label={t('common.rename')}>
            <button
              type="button"
              aria-label={t('common.rename')}
              onClick={e => { e.stopPropagation(); setDraft(chat.title); setEditing(true) }}
              className="inline-flex h-7 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent px-1.5 text-fg-3 hover:bg-hover hover:text-fg"
            >
              <Pen size={14} />
            </button>
          </Tooltip>
          <ConfirmButton label={t('common.delete')} confirmLabel={t('common.sure')} onConfirm={() => void deleteChat(chat.id)}>
            <Trash size={14} />
          </ConfirmButton>
        </div>
      )}
    </div>
  )
}

/** Searchable list of saved chats, grouped by date. */
export function HistoryPanel() {
  const t = useT()
  const chats = useApp(s => s.chats)
  const current = useApp(s => s.chat?.id)
  const [query, setQuery] = useState('')

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase()
    const filtered = q ? chats.filter(c => (c.title || '').toLowerCase().includes(q)) : chats
    const out: { key: TranslationKey; items: ChatSummary[] }[] = []
    for (const chat of filtered) {
      const key = bucket(chat.updatedAt)
      const group = out.find(g => g.key === key)
      if (group) group.items.push(chat)
      else out.push({ key, items: [chat] })
    }
    return out
  }, [chats, query])

  return (
    <aside className="flex h-full w-[264px] shrink-0 flex-col rounded-2xl bg-primary">
      <div className="drag px-4 pb-2 pt-4">
        <h2 className="m-0 text-[13px] font-semibold tracking-[-0.01em] text-fg">{t('history.title')}</h2>
      </div>
      <div className="px-3 pb-2">
        <div className="relative flex items-center">
          <Search size={15} className="pointer-events-none absolute left-2.5 text-fg-4" />
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={t('history.search')}
            className="h-8 w-full rounded-lg border border-transparent bg-[rgba(255,255,255,0.04)] pl-8 pr-2 text-[13px] text-fg outline-none transition-colors placeholder:text-fg-4 focus:border-line-strong"
          />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {groups.length === 0 ? (
          <p className="m-0 px-3 py-6 text-center text-[12.5px] leading-relaxed text-fg-4">
            {query ? t('history.no_results') : t('history.empty')}
          </p>
        ) : (
          groups.map(group => (
            <div key={group.key} className="mb-3">
              <p className="m-0 px-2.5 pb-1 pt-2 text-[11px] font-medium uppercase tracking-[0.06em] text-fg-4">{t(group.key)}</p>
              <div className="flex flex-col gap-0.5">
                {group.items.map(chat => <ChatRow key={chat.id} chat={chat} active={chat.id === current} />)}
              </div>
            </div>
          ))
        )}
      </div>
    </aside>
  )
}
