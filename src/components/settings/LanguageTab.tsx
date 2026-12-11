import type { Language } from '@shared/types'
import { useLanguage, useT } from '../../i18n'
import { useApp } from '../../store'
import { CheckCircle } from '../icons'
import { cx } from '../ui'

const OPTIONS: { id: Language; code: string; sample: string }[] = [
  { id: 'en', code: 'EN', sample: 'What are we building today?' },
  { id: 'es', code: 'ES', sample: '¿Qué construimos hoy?' },
]

export function LanguageTab() {
  const t = useT()
  const language = useLanguage()
  const update = useApp(s => s.updateSettings)
  return (
    <div className="grid grid-cols-2 gap-3">
      {OPTIONS.map(option => {
        const selected = option.id === language
        return (
          <button
            key={option.id}
            type="button"
            onClick={() => void update({ language: option.id })}
            className={cx(
              'flex cursor-pointer flex-col items-start gap-3 rounded-2xl border p-5 text-left transition-all',
              selected ? 'border-[rgba(123,63,242,0.6)] bg-accent-soft' : 'border-line bg-[rgba(255,255,255,0.015)] hover:border-line-strong',
            )}
          >
            <div className="flex w-full items-center justify-between">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-canvas font-mono text-[12px] font-semibold text-accent-light">{option.code}</span>
              {selected && <CheckCircle size={20} className="text-accent-light" />}
            </div>
            <div>
              <p className="m-0 text-[15px] font-semibold text-fg">{t(`language.${option.id}`)}</p>
              <p className="m-0 mt-1 text-[12.5px] text-fg-3">{option.sample}</p>
            </div>
          </button>
        )
      })}
    </div>
  )
}
