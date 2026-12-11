import { motion } from 'framer-motion'
import { useT, type TranslationKey } from '../../i18n'
import { useApp, type SettingsTab } from '../../store'
import { Close, Cpu, Globe, Heart, MagicWand, Palette, Plug, WidgetAdd } from '../icons'
import { Dialog, cx } from '../ui'
import { ConnectionTab } from './ConnectionTab'
import { CreditsTab } from './CreditsTab'
import { LanguageTab } from './LanguageTab'
import { LogosTab } from './LogosTab'
import { PluginsTab } from './PluginsTab'
import { SkillsTab } from './SkillsTab'
import { SystemTab } from './SystemTab'

const TABS: { id: SettingsTab; icon: typeof Plug }[] = [
  { id: 'connection', icon: Plug },
  { id: 'language', icon: Globe },
  { id: 'plugins', icon: WidgetAdd },
  { id: 'skills', icon: MagicWand },
  { id: 'system', icon: Cpu },
  { id: 'logos', icon: Palette },
  { id: 'credits', icon: Heart },
]

export function SettingsModal() {
  const t = useT()
  const open = useApp(s => s.settingsOpen)
  const tab = useApp(s => s.settingsTab)
  const openSettings = useApp(s => s.openSettings)
  const close = useApp(s => s.closeSettings)
  const connected = useApp(s => s.settings?.connected ?? false)

  return (
    <Dialog open={open} onClose={close} width={900} height={640}>
      <aside className="flex w-[232px] shrink-0 flex-col border-r border-line bg-canvas p-3">
        <p className="m-0 px-2.5 pb-3 pt-2 text-[15px] font-semibold tracking-[-0.01em] text-fg">{t('settings.title')}</p>
        <nav className="flex flex-col gap-0.5" role="tablist">
          {TABS.map(({ id, icon: Icon }) => {
            const active = id === tab
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => openSettings(id)}
                className={cx(
                  'flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-lg border-0 px-2.5 text-left text-[13.5px] transition-colors',
                  active ? 'bg-active font-medium text-fg' : 'bg-transparent text-fg-2 hover:bg-hover hover:text-fg',
                )}
              >
                <Icon size={18} className={active ? 'text-accent-light' : 'text-fg-4'} />
                <span className="flex-1">{t(`settings.tab.${id}` as TranslationKey)}</span>
                {id === 'connection' && <span className={cx('h-2 w-2 rounded-full', connected ? 'bg-ok' : 'bg-warn')} />}
              </button>
            )
          })}
        </nav>
      </aside>
      <section className="flex min-w-0 flex-1 flex-col bg-primary">
        <div className="flex items-start justify-between gap-4 px-7 pb-3 pt-6">
          <div>
            <h2 className="m-0 text-[17px] font-semibold tracking-[-0.015em] text-fg">{t(`settings.tab.${tab}` as TranslationKey)}</h2>
            <p className="m-0 mt-1 text-[13px] text-fg-3">{t(`settings.desc.${tab}` as TranslationKey)}</p>
          </div>
          <button
            type="button"
            aria-label={t('common.close')}
            onClick={close}
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent p-0 text-fg-3 transition-colors hover:bg-hover hover:text-fg"
          >
            <Close size={18} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-7 pb-7">
          <motion.div key={tab} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.16 }}>
            {tab === 'connection' && <ConnectionTab />}
            {tab === 'language' && <LanguageTab />}
            {tab === 'plugins' && <PluginsTab />}
            {tab === 'skills' && <SkillsTab />}
            {tab === 'system' && <SystemTab />}
            {tab === 'logos' && <LogosTab />}
            {tab === 'credits' && <CreditsTab />}
          </motion.div>
        </div>
      </section>
    </Dialog>
  )
}
