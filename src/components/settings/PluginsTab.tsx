import { useEffect, useState } from 'react'
import type { Language, PluginInfo } from '@shared/types'
import { useLanguage, useT } from '../../i18n'
import { useApp } from '../../store'
import { Markdown } from '../Markdown'
import { ChevronRight, Folder, Info, MagicWand, ShieldCheck, Trash, Upload, Warning, Widget } from '../icons'
import { Badge, Button, ConfirmButton, Toggle, cx } from '../ui'

// Texts shown in the app use { en = ..., es = ... } so they follow the interface language.
const EXAMPLES: Record<Language, string> = {
  en: `\`\`\`lua
return {
  id = "explainer",
  name = { en = "Explainer", es = "Explicador" },
  version = "1.0.0",
  author = "Your name",
  description = {
    en = "Explains the code step by step for beginners.",
    es = "Explica el código paso a paso para principiantes.",
  },
  type = "behavior",

  -- AbyssCode always follows this while the plugin is on
  instructions = [[
After writing code, explain in a few simple sentences
what each part does and how to run it.
]],

  -- Commands that appear when you type / in the chat
  commands = {
    {
      name = { en = "explain", es = "explica" },
      description = { en = "Explain the project", es = "Explica el proyecto" },
      prompt = { en = "Explain how this project works.", es = "Explícame cómo funciona este proyecto." },
    },
  },
}
\`\`\``,
  es: `\`\`\`lua
return {
  id = "explicador",
  name = { en = "Explainer", es = "Explicador" },
  version = "1.0.0",
  author = "Tu nombre",
  description = {
    en = "Explains the code step by step for beginners.",
    es = "Explica el código paso a paso para principiantes.",
  },
  type = "behavior",

  -- AbyssCode seguirá esto siempre mientras el plugin esté activo
  instructions = [[
Después de escribir código, explica en pocas frases y con palabras
sencillas qué hace cada parte y cómo se ejecuta.
]],

  -- Comandos que aparecen al escribir / en el chat
  commands = {
    {
      name = { en = "explain", es = "explica" },
      description = { en = "Explain the project", es = "Explica el proyecto" },
      prompt = { en = "Explain how this project works.", es = "Explícame cómo funciona este proyecto." },
    },
  },
}
\`\`\``,
}

function PluginRow({ plugin }: { plugin: PluginInfo }) {
  const t = useT()
  const setPlugins = useApp(s => s.setPlugins)
  const Icon = plugin.type === 'subagent' ? ShieldCheck : Widget
  return (
    <div className={cx('flex items-start gap-3.5 rounded-xl border p-4 transition-colors', plugin.enabled ? 'border-line-2 bg-[rgba(255,255,255,0.02)]' : 'border-line bg-transparent opacity-70')}>
      <span className={cx('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', plugin.enabled ? 'bg-accent-soft text-accent-light' : 'bg-[rgba(255,255,255,0.05)] text-fg-3')}>
        <Icon size={18} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[13.5px] font-semibold text-fg">{plugin.name}</span>
          <span className="text-[11.5px] text-fg-4">v{plugin.version}</span>
          {plugin.builtin && <Badge tone="accent">{t('plugins.builtin')}</Badge>}
          <Badge>{plugin.type === 'subagent' ? t('plugins.subagent') : t('plugins.behavior')}</Badge>
        </div>
        {plugin.description && <p className="m-0 mt-1 text-[12.5px] leading-relaxed text-fg-3">{plugin.description}</p>}
        {plugin.commands.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {plugin.commands.map(c => (
              <span key={c.name} title={c.description} className="rounded-md bg-[rgba(123,63,242,0.1)] px-1.5 py-[1px] font-mono text-[11.5px] text-accent-light">/{c.name}</span>
            ))}
          </div>
        )}
        <p className="m-0 mt-1.5 text-[11.5px] text-fg-4">{t('plugins.by', { author: plugin.author })}</p>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {!plugin.builtin && (
          <ConfirmButton label={t('plugins.remove')} confirmLabel={t('common.sure')} onConfirm={async () => setPlugins(await window.abyss.plugins.remove(plugin.id))}>
            <Trash size={15} />
          </ConfirmButton>
        )}
        <Toggle checked={plugin.enabled} label={plugin.name} onChange={async value => setPlugins(await window.abyss.plugins.setEnabled(plugin.id, value))} />
      </div>
    </div>
  )
}

export function PluginsTab() {
  const t = useT()
  const language = useLanguage()
  const plugins = useApp(s => s.plugins)
  const setPlugins = useApp(s => s.setPlugins)
  const startBuildPlugin = useApp(s => s.startBuildPlugin)
  const toast = useApp(s => s.toast)
  const [howOpen, setHowOpen] = useState(false)
  const [errors, setErrors] = useState<{ file: string; error: string }[]>([])

  useEffect(() => {
    void window.abyss.plugins.errors().then(setErrors)
    void window.abyss.plugins.list().then(setPlugins)
  }, [setPlugins])

  const importFile = async () => {
    const result = await window.abyss.plugins.importFile()
    if (!result) return
    if (result.ok) {
      setPlugins(await window.abyss.plugins.list())
      toast('ok', t('plugin_card.done', { name: result.plugin?.name ?? '' }))
    } else {
      toast('error', result.error ?? 'Error')
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <button
        type="button"
        onClick={() => void startBuildPlugin()}
        className="abyss-border group flex cursor-pointer items-center gap-4 rounded-2xl border-0 bg-[linear-gradient(135deg,rgba(123,63,242,0.2),rgba(123,63,242,0.03)_70%)] p-5 text-left transition-all hover:shadow-[0_0_30px_rgba(123,63,242,0.25)]"
      >
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent text-white shadow-[0_6px_20px_rgba(123,63,242,0.5)]">
          <MagicWand size={22} />
        </span>
        <span className="flex-1">
          <span className="block text-[14.5px] font-semibold text-fg">{t('plugins.create')}</span>
          <span className="mt-0.5 block text-[12.5px] text-fg-3">{t('plugins.create_desc')}</span>
        </span>
        <ChevronRight size={18} className="text-fg-3 transition-transform group-hover:translate-x-0.5" />
      </button>

      <div className="flex gap-2">
        <Button variant="secondary" onClick={() => void importFile()}><Upload size={16} /> {t('plugins.load')}</Button>
        <Button variant="ghost" onClick={() => void window.abyss.plugins.openFolder()}><Folder size={16} /> {t('plugins.open_folder')}</Button>
      </div>

      <div className="overflow-hidden rounded-2xl border border-line bg-[rgba(255,255,255,0.015)]">
        <button type="button" onClick={() => setHowOpen(!howOpen)} className="flex h-12 w-full cursor-pointer items-center gap-2.5 border-0 bg-transparent px-4 text-left">
          <Info size={18} className="text-accent-light" />
          <span className="flex-1 text-[13.5px] font-medium text-fg">{t('plugins.how_title')}</span>
          <ChevronRight size={15} className={cx('text-fg-4 transition-transform', howOpen && 'rotate-90')} />
        </button>
        {howOpen && (
          <div className="border-t border-line px-4 pb-4 pt-3">
            <p className="m-0 text-[13px] leading-relaxed text-fg-2">{t('plugins.how_body')}</p>
            <p className="m-0 mb-1 mt-3 text-[11.5px] font-medium uppercase tracking-[0.06em] text-fg-4">{t('plugins.example')}</p>
            <Markdown text={EXAMPLES[language]} />
          </div>
        )}
      </div>

      <div>
        <p className="m-0 mb-2 text-[11.5px] font-medium uppercase tracking-[0.06em] text-fg-4">{t('plugins.installed')} · {plugins.length}</p>
        <div className="flex flex-col gap-2">
          {plugins.map(plugin => <PluginRow key={plugin.id} plugin={plugin} />)}
        </div>
      </div>

      {errors.length > 0 && (
        <div className="rounded-xl border border-[rgba(255,92,108,0.3)] bg-[rgba(255,92,108,0.05)] p-4">
          <p className="m-0 mb-2 flex items-center gap-2 text-[13px] font-medium text-danger"><Warning size={16} /> {t('plugins.load_errors')}</p>
          {errors.map(e => (
            <p key={e.file} className="m-0 mt-1 text-[12px] text-fg-3"><span className="font-mono text-fg-2">{e.file.split(/[\\/]/).pop()}</span>: {e.error}</p>
          ))}
        </div>
      )}
    </div>
  )
}
