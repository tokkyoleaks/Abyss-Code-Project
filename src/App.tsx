import { AnimatePresence, motion } from 'framer-motion'
import { useEffect } from 'react'
import { BrowserPanel } from './components/BrowserPanel'
import { ChatView } from './components/ChatView'
import { HistoryPanel } from './components/HistoryPanel'
import { Rail } from './components/Rail'
import { SettingsModal } from './components/settings/SettingsModal'
import { Toasts } from './components/Toasts'
import { useLanguage } from './i18n'
import { useLogo } from './logos'
import { useApp } from './store'

function Splash() {
  const { mark } = useLogo()
  return (
    <div className="flex h-full items-center justify-center bg-canvas">
      <img src={mark} alt="" className="pulse-dot h-14 w-14 object-contain" draggable={false} />
    </div>
  )
}

export function App() {
  const ready = useApp(s => s.ready)
  const historyOpen = useApp(s => s.historyOpen)
  const browserOpen = useApp(s => s.browserOpen)
  const language = useLanguage()
  const init = useApp(s => s.init)

  useEffect(() => { void init() }, [init])
  useEffect(() => { document.documentElement.lang = language }, [language])

  if (!ready) return <Splash />

  return (
    <div className="flex h-full gap-1.5 bg-canvas p-1.5">
      <Rail />
      <AnimatePresence initial={false}>
        {historyOpen && (
          <motion.div
            key="history"
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 264, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="h-full shrink-0 overflow-hidden"
          >
            <HistoryPanel />
          </motion.div>
        )}
      </AnimatePresence>
      <ChatView />
      <AnimatePresence initial={false}>
        {browserOpen && <BrowserPanel key="browser" />}
      </AnimatePresence>
      <SettingsModal />
      <Toasts />
    </div>
  )
}
