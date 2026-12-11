import { motion } from 'framer-motion'
import { useT, type TranslationKey } from '../i18n'
import { useApp, type Approval } from '../store'
import { shortPath, toolSubtitle } from './ToolCard'
import { ShieldWarning } from './icons'
import { Button } from './ui'

function Detail({ approval, workspace }: { approval: Approval; workspace: string }) {
  const t = useT()
  const input = approval.input
  const s = (key: string) => (typeof input[key] === 'string' ? (input[key] as string) : '')
  if (approval.name === 'run_command') {
    return (
      <div className="selectable max-h-[180px] overflow-auto rounded-lg border border-line bg-[#07070a] px-3 py-2 font-mono text-[12.5px] leading-relaxed text-fg">
        <span className="select-none text-accent-light">❯ </span>
        <span className="whitespace-pre-wrap break-words">{s('command')}</span>
        <div className="mt-1 text-[11px] text-fg-4">{t('approval.in')} {s('cwd') ? shortPath(s('cwd'), workspace) : workspace}</div>
      </div>
    )
  }
  const lines = approval.name === 'write_file' ? s('content').split('\n').length : 0
  return (
    <div className="rounded-lg border border-line bg-[#07070a] px-3 py-2 font-mono text-[12.5px] text-fg">
      {t(`tool.${approval.name}` as TranslationKey)} · {toolSubtitle(approval.name, input, workspace)}
      {lines > 0 && <span className="text-fg-4">  ({t('approval.lines', { n: lines })})</span>}
    </div>
  )
}

/** Shown above the composer while a tool call waits for the user's decision. */
export function ApprovalBar({ approval, workspace }: { approval: Approval; workspace: string }) {
  const t = useT()
  const approve = useApp(s => s.approve)
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
      className="mb-3 rounded-2xl border border-[rgba(245,181,68,0.35)] bg-[linear-gradient(180deg,rgba(245,181,68,0.08),rgba(245,181,68,0.02))] p-3.5 shadow-[0_20px_50px_rgba(0,0,0,0.5)]"
    >
      <div className="mb-2.5 flex items-center gap-2">
        <ShieldWarning size={18} className="text-warn" />
        <span className="text-[13.5px] font-semibold text-fg">{t('approval.title')}</span>
        <span className="text-[12.5px] text-fg-3">· {t(`approval.reason.${approval.reason}` as TranslationKey)}</span>
      </div>
      <Detail approval={approval} workspace={workspace} />
      <div className="mt-3 flex items-center justify-end gap-2">
        <Button variant="ghost" onClick={() => approve(approval.requestId, 'deny')}>{t('approval.deny')}</Button>
        <Button variant="secondary" onClick={() => approve(approval.requestId, 'allow-chat')}>{t('approval.allow_chat')}</Button>
        <Button variant="primary" onClick={() => approve(approval.requestId, 'allow')}>{t('approval.allow')}</Button>
      </div>
    </motion.div>
  )
}
