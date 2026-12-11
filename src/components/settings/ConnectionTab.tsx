import { AnimatePresence, motion } from 'framer-motion'
import { useState } from 'react'
import { useT } from '../../i18n'
import { useLogo } from '../../logos'
import { useApp } from '../../store'
import { CheckCircle, Eye, FolderOpen, Key, Plug } from '../icons'
import { Badge, Button, Spinner } from '../ui'

export function ConnectionTab() {
  const t = useT()
  const { mark } = useLogo()
  const settings = useApp(s => s.settings)
  const setSettingsView = useApp(s => s.setSettingsView)
  const refreshModels = useApp(s => s.refreshModels)
  const toast = useApp(s => s.toast)
  const [editing, setEditing] = useState(false)
  const [key, setKey] = useState('')
  const [show, setShow] = useState(false)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!settings) return null
  const connected = settings.connected

  const connect = async () => {
    setChecking(true)
    setError(null)
    const result = await window.abyss.key.set(key)
    setChecking(false)
    if (result.ok && result.settings) {
      setSettingsView(result.settings)
      setKey('')
      setEditing(false)
      void refreshModels()
      toast('ok', t('connection.success'))
    } else {
      setError(result.error ?? 'Error')
    }
  }

  const disconnect = async () => {
    setSettingsView(await window.abyss.key.clear())
    setEditing(false)
  }

  const showForm = editing

  return (
    <div className="flex flex-col gap-4">
      <div className="abyss-border relative overflow-hidden rounded-2xl bg-[linear-gradient(135deg,rgba(123,63,242,0.12),rgba(123,63,242,0.02)_60%)] p-5">
        <div className="flex items-center gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-line-2 bg-canvas">
            <img src={mark} alt="" className="h-7 w-7 object-contain" draggable={false} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="text-[15px] font-semibold text-fg">AbyssCode</span>
              {connected ? <Badge tone="ok"><CheckCircle size={12} />{t('connection.status_on')}</Badge> : <Badge tone="warn">{t('connection.status_off')}</Badge>}
            </div>
            <p className="m-0 mt-1 text-[12.5px] text-fg-3">
              {connected && settings.keyHint ? t('connection.key_hint', { hint: settings.keyHint }) : t('connection.api_desc')}
            </p>
          </div>
          {!showForm && (
            connected ? (
              <div className="flex gap-2">
                <Button variant="ghost" onClick={() => setEditing(true)}>{t('connection.replace')}</Button>
                <Button variant="danger" onClick={() => void disconnect()}>{t('connection.disconnect')}</Button>
              </div>
            ) : (
              <Button variant="primary" onClick={() => setEditing(true)}>
                <Plug size={16} /> {t('connection.connect')}
              </Button>
            )
          )}
        </div>

        <AnimatePresence initial={false}>
          {showForm && (
            <motion.form
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden"
              onSubmit={e => {
                e.preventDefault()
                if (key.trim() && !checking) void connect()
              }}
            >
              <div className="mt-5 border-t border-line-2 pt-5">
                <div className="flex items-center gap-2 text-[13.5px] font-semibold text-fg">
                  <Key size={16} className="text-accent-light" /> {t('connection.api_title')}
                </div>
                <p className="m-0 mt-1 text-[12.5px] leading-relaxed text-fg-3">{t('connection.api_desc')}</p>
                <div className="mt-3 flex gap-2">
                  <div className="relative flex-1">
                    <input
                      autoFocus
                      type={show ? 'text' : 'password'}
                      value={key}
                      onChange={e => { setKey(e.target.value); setError(null) }}
                      placeholder={t('connection.placeholder')}
                      spellCheck={false}
                      autoComplete="off"
                      className="h-10 w-full rounded-lg border border-line-2 bg-canvas pl-3 pr-10 font-mono text-[13px] text-fg outline-none transition-colors placeholder:font-sans placeholder:text-fg-4 focus:border-[rgba(123,63,242,0.6)]"
                    />
                    <button
                      type="button"
                      aria-label={t('connection.show')}
                      onClick={() => setShow(!show)}
                      className="absolute right-1.5 top-1.5 inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent p-0 text-fg-4 hover:text-fg"
                    >
                      <Eye size={16} />
                    </button>
                  </div>
                  <Button variant="primary" type="submit" disabled={!key.trim() || checking} className="h-10">
                    {checking ? <><Spinner size={14} /> {t('connection.checking')}</> : t('connection.save')}
                  </Button>
                  <Button variant="ghost" className="h-10" onClick={() => { setEditing(false); setKey(''); setError(null) }}>{t('common.cancel')}</Button>
                </div>
                {error && <p className="m-0 mt-2.5 text-[12.5px] text-danger">{error}</p>}
              </div>
            </motion.form>
          )}
        </AnimatePresence>
      </div>

      <div className="flex items-center gap-4 rounded-2xl border border-line bg-[rgba(255,255,255,0.015)] p-5">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-light">
          <FolderOpen size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="m-0 text-[13.5px] font-medium text-fg">{t('connection.workspace')}</p>
          <p className="m-0 mt-0.5 text-[12.5px] text-fg-3">{t('connection.workspace_desc')}</p>
          <p className="m-0 mt-1.5 truncate font-mono text-[12px] text-fg-2">{settings.workspace ?? settings.defaultWorkspace}</p>
        </div>
        <Button variant="secondary" onClick={async () => setSettingsView(await window.abyss.workspace.pick())}>{t('connection.change')}</Button>
      </div>
    </div>
  )
}
