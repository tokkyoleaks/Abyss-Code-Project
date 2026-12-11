import { motion } from 'framer-motion'
import { useT } from '../i18n'
import { useLogo } from '../logos'
import { useApp } from '../store'
import { Bolt, Folder, Programming, Search, WidgetAdd } from './icons'
import { Button } from './ui'

function Suggestion({ icon: Icon, title, onClick }: { icon: typeof Bolt; title: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex cursor-pointer items-center gap-3 rounded-xl border border-line bg-[rgba(255,255,255,0.02)] px-3.5 py-3 text-left transition-all duration-150 hover:-translate-y-[1px] hover:border-[rgba(123,63,242,0.45)] hover:bg-[rgba(123,63,242,0.06)]"
    >
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-light transition-colors group-hover:bg-accent group-hover:text-white">
        <Icon size={17} />
      </span>
      <span className="text-[13px] font-medium text-fg-2 group-hover:text-fg">{title}</span>
    </button>
  )
}

/** Welcome screen of an empty chat. */
export function EmptyState() {
  const t = useT()
  const { full } = useLogo()
  const workspace = useApp(s => s.settings?.workspace)
  const newChat = useApp(s => s.newChat)
  const seedComposer = useApp(s => s.seedComposer)
  const send = useApp(s => s.send)
  const startBuildPlugin = useApp(s => s.startBuildPlugin)

  return (
    <div className="flex flex-col items-center px-6 pt-[9vh] text-center">
      <motion.img
        key={full}
        src={full}
        alt="AbyssCode"
        draggable={false}
        initial={{ opacity: 0, y: 8, filter: 'blur(6px)' }}
        animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        className="w-[230px] drop-shadow-[0_10px_40px_rgba(123,63,242,0.35)]"
      />
      <motion.h1
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.08, duration: 0.4 }}
        className="m-0 mt-8 text-[26px] font-semibold tracking-[-0.025em] text-fg"
      >
        {t('empty.headline')}
      </motion.h1>
      <p className="m-0 mt-2 max-w-[440px] text-[14px] leading-relaxed text-fg-3">{t('empty.subtitle')}</p>

      {!workspace && (
        <Button variant="primary" className="mt-6" onClick={() => void newChat()}>
          <Folder size={16} /> {t('empty.pick_workspace')}
        </Button>
      )}
      {workspace && (
        <div className="mt-8 grid w-full max-w-[560px] grid-cols-2 gap-2.5">
          <Suggestion icon={Programming} title={t('empty.s1.title')} onClick={() => seedComposer(t('empty.s1.prompt'))} />
          <Suggestion icon={Folder} title={t('empty.s2.title')} onClick={() => void send({ text: t('empty.s2.prompt'), attachments: [] })} />
          <Suggestion icon={Search} title={t('empty.s3.title')} onClick={() => seedComposer(t('empty.s3.prompt'))} />
          <Suggestion icon={WidgetAdd} title={t('empty.s4.title')} onClick={() => void startBuildPlugin()} />
        </div>
      )}
    </div>
  )
}
