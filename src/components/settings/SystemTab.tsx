import { useEffect, useState } from 'react'
import { useT } from '../../i18n'
import { useApp } from '../../store'
import { Bolt, Cpu, FolderOpen, Refresh, Trash } from '../icons'
import { Button } from '../ui'

interface Info {
  ramGb: number
  cpu: string
  vramGb: number | null
  gpu: string | null
  path: string
  bytes: number
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 ** 2) return `${Math.round(bytes / 1024)} KB`
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`
}

export function SystemTab() {
  const t = useT()
  const tune = useApp(s => s.settings?.localTune ?? null)
  const setSettingsView = useApp(s => s.setSettingsView)
  const toast = useApp(s => s.toast)
  const [info, setInfo] = useState<Info | null>(null)
  const [library, setLibrary] = useState('')
  const [busy, setBusy] = useState<'optimize' | 'cache' | 'update' | 'install' | null>(null)
  const [updateNote, setUpdateNote] = useState('')
  const [canInstall, setCanInstall] = useState(false)

  const refresh = () => {
    void window.abyss.pc.info().then(setInfo)
    void window.abyss.library.info().then(next => setLibrary(next.path))
  }
  useEffect(refresh, [])

  const optimize = async () => {
    setBusy('optimize')
    const view = await window.abyss.pc.optimize()
    setSettingsView(view)
    setBusy(null)
    toast('ok', t('system.optimized'))
  }

  const checkUpdate = async () => {
    setBusy('update')
    setUpdateNote('')
    setCanInstall(false)
    try {
      const result = await window.abyss.update.check()
      setCanInstall(result.behind)
      setUpdateNote(result.behind ? t('system.update_available', { message: result.message || result.remote }) : t('system.up_to_date'))
    } catch (error) {
      toast('error', error instanceof Error ? error.message : String(error))
    }
    setBusy(null)
  }

  const installUpdate = async () => {
    setBusy('install')
    setUpdateNote(t('system.updating'))
    try {
      await window.abyss.update.install()
    } catch (error) {
      toast('error', error instanceof Error ? error.message : String(error))
      setBusy(null)
    }
  }

  const clear = async () => {
    setBusy('cache')
    const result = await window.abyss.pc.clearCache()
    setBusy(null)
    refresh()
    toast('ok', t('system.cleared', { size: formatBytes(result.bytes) }))
  }

  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-2xl border border-line bg-[rgba(255,255,255,0.015)] p-4">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="m-0 flex items-center gap-2 text-[13.5px] font-medium text-fg"><Cpu size={16} className="text-accent-light" /> {t('system.optimize')}</p>
            <p className="m-0 mt-1 text-[12.5px] leading-relaxed text-fg-3">{t('system.optimize_desc')}</p>
            {info && (
              <p className="m-0 mt-2 font-mono text-[11.5px] text-fg-4">
                {info.gpu ? `${info.gpu} · ${info.vramGb} GB` : t('system.no_gpu')} · {info.ramGb} GB RAM
              </p>
            )}
            {tune && (
              <p className="m-0 mt-1 text-[12.5px] text-fg-2">
                {t('system.tune', { ctx: String(tune.ctx), batch: String(tune.batch), cache: tune.cacheType })}
              </p>
            )}
          </div>
          <Button variant="primary" disabled={busy !== null} onClick={() => void optimize()}>
            <Bolt size={16} /> {t('system.optimize_button')}
          </Button>
        </div>
      </section>

      <section className="rounded-2xl border border-line bg-[rgba(255,255,255,0.015)] p-4">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="m-0 flex items-center gap-2 text-[13.5px] font-medium text-fg"><Trash size={16} className="text-accent-light" /> {t('system.cache')}</p>
            <p className="m-0 mt-1 text-[12.5px] leading-relaxed text-fg-3">{t('system.cache_desc')}</p>
            {info && <p className="m-0 mt-2 truncate font-mono text-[11.5px] text-fg-4">{info.path}</p>}
            {info && <p className="m-0 mt-1 text-[12.5px] text-fg-2">{t('system.cache_size', { size: formatBytes(info.bytes) })}</p>}
          </div>
          <Button variant="secondary" disabled={busy !== null} onClick={() => void clear()}>{t('system.clear')}</Button>
        </div>
      </section>

      <section className="rounded-2xl border border-line bg-[rgba(255,255,255,0.015)] p-4">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="m-0 flex items-center gap-2 text-[13.5px] font-medium text-fg"><Refresh size={16} className="text-accent-light" /> {t('system.check_update')}</p>
            <p className="m-0 mt-1 text-[12.5px] leading-relaxed text-fg-3">{t('system.check_update_desc')}</p>
            {updateNote && <p className="m-0 mt-2 text-[12.5px] text-fg-2">{updateNote}</p>}
          </div>
          <div className="flex shrink-0 gap-2">
            <Button variant="secondary" disabled={busy !== null} onClick={() => void checkUpdate()}>{t('system.check_update')}</Button>
            {canInstall && <Button variant="primary" disabled={busy !== null} onClick={() => void installUpdate()}>{t('system.install')}</Button>}
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-line bg-[rgba(255,255,255,0.015)] p-4">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="m-0 flex items-center gap-2 text-[13.5px] font-medium text-fg"><FolderOpen size={16} className="text-accent-light" /> {t('system.library')}</p>
            <p className="m-0 mt-1 text-[12.5px] leading-relaxed text-fg-3">{t('system.library_desc')}</p>
            <p className="m-0 mt-2 truncate font-mono text-[11.5px] text-fg-4">{library}</p>
          </div>
          <Button variant="secondary" onClick={async () => { setSettingsView(await window.abyss.library.pick()); refresh() }}>{t('connection.change')}</Button>
        </div>
      </section>
    </div>
  )
}
