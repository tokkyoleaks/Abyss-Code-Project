import { useT } from '../i18n'
import { useLogo } from '../logos'
import { useApp } from '../store'
import { ChatIcon, NewChat, Settings, WidgetAdd } from './icons'
import { Tooltip, cx } from './ui'

function RailButton({ label, active, onClick, children }: { label: string; active?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <Tooltip label={label} side="right">
      <button
        type="button"
        aria-label={label}
        aria-pressed={active}
        onClick={onClick}
        className={cx(
          'group relative inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl border-0 bg-transparent p-0 transition-all duration-150 active:scale-[0.95]',
          active ? 'bg-accent-soft text-accent-light' : 'text-fg-3 hover:bg-hover hover:text-fg',
        )}
      >
        {active && <span className="absolute -left-[11px] top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-accent" />}
        {children}
      </button>
    </Tooltip>
  )
}

/** Narrow icon sidebar on the left edge. */
export function Rail() {
  const t = useT()
  const { mark } = useLogo()
  const historyOpen = useApp(s => s.historyOpen)
  const settingsOpen = useApp(s => s.settingsOpen)
  const settingsTab = useApp(s => s.settingsTab)
  const toggleHistory = useApp(s => s.toggleHistory)
  const openSettings = useApp(s => s.openSettings)
  const newChat = useApp(s => s.newChat)

  return (
    <aside className="drag flex h-full w-[60px] shrink-0 flex-col items-center rounded-2xl bg-primary py-3">
      <div className="mb-4 flex h-10 w-10 items-center justify-center">
        <img src={mark} alt="AbyssCode" className="h-8 w-8 object-contain drop-shadow-[0_0_14px_rgba(123,63,242,0.45)]" draggable={false} />
      </div>
      <nav className="flex flex-1 flex-col items-center gap-2">
        <RailButton label={t('sidebar.new_chat')} onClick={() => void newChat()}>
          <NewChat size={21} />
        </RailButton>
        <RailButton label={t('sidebar.history')} active={historyOpen} onClick={toggleHistory}>
          <ChatIcon size={21} />
        </RailButton>
        <RailButton label={t('sidebar.plugins')} active={settingsOpen && settingsTab === 'plugins'} onClick={() => openSettings('plugins')}>
          <WidgetAdd size={21} />
        </RailButton>
      </nav>
      <RailButton label={t('sidebar.settings')} active={settingsOpen && settingsTab !== 'plugins'} onClick={() => openSettings(settingsTab === 'plugins' ? 'connection' : undefined)}>
        <Settings size={21} />
      </RailButton>
    </aside>
  )
}
