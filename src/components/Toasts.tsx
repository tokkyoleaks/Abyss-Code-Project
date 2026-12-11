import { AnimatePresence, motion } from 'framer-motion'
import { useApp } from '../store'
import { CheckCircle, Close, Info, Warning } from './icons'

export function Toasts() {
  const toasts = useApp(s => s.toasts)
  const dismiss = useApp(s => s.dismissToast)
  return (
    <div className="pointer-events-none fixed right-5 top-16 z-[500] flex w-[340px] flex-col gap-2">
      <AnimatePresence>
        {toasts.map(toast => {
          const Icon = toast.kind === 'ok' ? CheckCircle : toast.kind === 'error' ? Warning : Info
          return (
            <motion.div
              key={toast.id}
              layout
              initial={{ opacity: 0, y: -12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, x: 24 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="pointer-events-auto flex items-start gap-2.5 rounded-xl border border-line-2 bg-panel px-3.5 py-3 shadow-[0_18px_50px_rgba(0,0,0,0.6)]"
            >
              <Icon size={18} className={toast.kind === 'ok' ? 'mt-[1px] shrink-0 text-ok' : toast.kind === 'error' ? 'mt-[1px] shrink-0 text-danger' : 'mt-[1px] shrink-0 text-accent-light'} />
              <span className="flex-1 text-[13px] leading-snug text-fg">{toast.text}</span>
              <button type="button" aria-label="×" onClick={() => dismiss(toast.id)} className="cursor-pointer border-0 bg-transparent p-0 text-fg-4 hover:text-fg">
                <Close size={14} />
              </button>
            </motion.div>
          )
        })}
      </AnimatePresence>
    </div>
  )
}
