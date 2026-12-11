import { useT } from '../../i18n'
import { useApp } from '../../store'
import { MagicWand, Trash } from '../icons'
import { Button } from '../ui'

export function SkillsTab() {
  const t = useT()
  const skills = useApp(s => s.settings?.skills ?? [])
  const setSettingsView = useApp(s => s.setSettingsView)
  const toast = useApp(s => s.toast)

  const add = async () => {
    const before = skills.length
    const view = await window.abyss.skills.add()
    setSettingsView(view)
    const gained = view.skills.length - before
    toast(gained > 0 ? 'ok' : 'error', gained > 0 ? t('skills.added', { n: String(gained) }) : t('skills.none'))
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4 rounded-2xl border border-line bg-[rgba(255,255,255,0.015)] p-4">
        <div>
          <p className="m-0 text-[13.5px] font-medium text-fg">{t('skills.add')}</p>
          <p className="m-0 mt-0.5 text-[12.5px] text-fg-3">{t('skills.add_desc')}</p>
        </div>
        <Button variant="primary" onClick={() => void add()}>
          <MagicWand size={16} /> {t('skills.add_button')}
        </Button>
      </div>
      {skills.length === 0 ? (
        <p className="m-0 rounded-xl border border-dashed border-line px-4 py-8 text-center text-[13px] text-fg-4">{t('skills.empty')}</p>
      ) : (
        <div className="flex flex-col gap-2">
          {skills.map(skill => (
            <div key={skill.id} className="flex items-center gap-3 rounded-xl border border-line bg-[rgba(255,255,255,0.015)] px-3.5 py-3">
              <button
                type="button"
                role="switch"
                aria-checked={skill.enabled}
                onClick={() => void window.abyss.skills.setEnabled(skill.id, !skill.enabled).then(setSettingsView)}
                className={`relative h-5 w-9 shrink-0 cursor-pointer rounded-full border-0 p-0 transition-colors ${skill.enabled ? 'bg-accent' : 'bg-white/15'}`}
              >
                <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${skill.enabled ? 'left-[18px]' : 'left-0.5'}`} />
              </button>
              <div className="min-w-0 flex-1">
                <p className="m-0 truncate text-[13.5px] font-medium text-fg">{skill.name}</p>
                <p className="m-0 mt-0.5 truncate font-mono text-[11px] text-fg-4">{skill.file}</p>
              </div>
              <button
                type="button"
                aria-label={t('skills.remove')}
                onClick={() => void window.abyss.skills.remove(skill.id).then(setSettingsView)}
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent text-fg-4 transition-colors hover:bg-hover hover:text-danger"
              >
                <Trash size={16} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
