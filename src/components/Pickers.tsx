import { useRef, useState } from 'react'
import type { AccessMode, Effort } from '@shared/types'
import { isTranslationKey, useT, type TranslationKey } from '../i18n'
import { useApp } from '../store'
import { Bolt, CheckCircle, ChevronDown, Cpu, Gallery, ShieldCheck, ShieldKey, ShieldWarning } from './icons'
import { Popover, cx } from './ui'

const EFFORTS: Effort[] = ['off', 'low', 'high', 'max']

function Pill({ children, onClick, active, tone = 'default', anchorRef, label }: {
  children: React.ReactNode
  onClick: () => void
  active: boolean
  tone?: 'default' | 'warn'
  anchorRef: React.RefObject<HTMLButtonElement | null>
  label: string
}) {
  return (
    <button
      ref={anchorRef}
      type="button"
      aria-label={label}
      aria-expanded={active}
      onClick={onClick}
      className={cx(
        'inline-flex h-8 min-w-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border-0 px-2.5 text-[12.5px] font-medium transition-colors [&>svg]:shrink-0',
        tone === 'warn'
          ? 'bg-[rgba(245,181,68,0.1)] text-warn hover:bg-[rgba(245,181,68,0.16)]'
          : active ? 'bg-active text-fg' : 'bg-transparent text-fg-2 hover:bg-hover hover:text-fg',
      )}
    >
      {children}
    </button>
  )
}

export function ModelPicker() {
  const t = useT()
  const anchor = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const models = useApp(s => s.models)
  const settings = useApp(s => s.settings)
  const update = useApp(s => s.updateSettings)
  if (!settings) return null
  const current = models.find(m => m.id === settings.model)
  const label = current?.label ?? settings.model

  return (
    <>
      <Pill anchorRef={anchor} active={open} onClick={() => setOpen(!open)} label={t('model.title')}>
        <Cpu size={15} className="text-accent-light" />
        <span className="min-w-0 truncate" title={label}>{label.replace(/^AbyssCode /, '')}</span>
        <span className="text-fg-4">·</span>
        <span className="text-fg-3">{t(`model.effort.${settings.effort}` as TranslationKey)}</span>
        <ChevronDown size={13} className="text-fg-4" />
      </Pill>
      <Popover open={open} onClose={() => setOpen(false)} anchor={anchor} placement="top-end" width={340}>
        <p className="m-0 px-2.5 pb-1.5 pt-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-fg-4">{t('model.title')}</p>
        <div className="flex flex-col gap-0.5">
          {models.map(model => {
            const selected = model.id === settings.model
            return (
              <button
                key={model.id}
                type="button"
                onClick={() => void update({ model: model.id })}
                className={cx(
                  'flex w-full cursor-pointer items-start gap-2.5 rounded-lg border-0 px-2.5 py-2 text-left transition-colors',
                  selected ? 'bg-accent-soft' : 'bg-transparent hover:bg-hover',
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 text-[13px] font-medium text-fg">
                    {model.label}
                    {model.vision && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-[rgba(255,255,255,0.06)] px-1.5 py-[1px] text-[10.5px] font-medium text-fg-2">
                        <Gallery size={11} /> {t('model.vision')}
                      </span>
                    )}
                  </span>
                  <span className="mt-0.5 block text-[12px] leading-snug text-fg-3">
                    {t(model.id.startsWith('local/')
                      ? 'model.desc.local'
                      : isTranslationKey(`model.desc.${model.id}`) ? (`model.desc.${model.id}` as TranslationKey) : 'model.desc.other')}
                  </span>
                </span>
                {selected && <CheckCircle size={17} className="mt-0.5 shrink-0 text-accent-light" />}
              </button>
            )
          })}
        </div>
        <div className="mx-1 my-2 h-px bg-line-2" />
        <p className="m-0 flex items-center gap-1.5 px-2.5 pb-2 text-[11px] font-medium uppercase tracking-[0.06em] text-fg-4">
          <Bolt size={12} /> {t('model.effort')}
        </p>
        <div className="grid grid-cols-4 gap-1 px-1.5">
          {EFFORTS.map(effort => (
            <button
              key={effort}
              type="button"
              onClick={() => void update({ effort })}
              className={cx(
                'h-8 cursor-pointer rounded-lg border text-[12.5px] font-medium transition-colors',
                settings.effort === effort
                  ? 'border-[rgba(123,63,242,0.6)] bg-accent-soft text-fg'
                  : 'border-line-2 bg-transparent text-fg-3 hover:border-line-strong hover:text-fg',
              )}
            >
              {t(`model.effort.${effort}` as TranslationKey)}
            </button>
          ))}
        </div>
        <p className="m-0 px-2.5 pb-1.5 pt-2 text-[12px] text-fg-3">{t(`model.effort.${settings.effort}_desc` as TranslationKey)}</p>
      </Popover>
    </>
  )
}

const ACCESS: { id: AccessMode; icon: typeof ShieldCheck }[] = [
  { id: 'ask', icon: ShieldCheck },
  { id: 'auto-edit', icon: ShieldKey },
  { id: 'full', icon: ShieldWarning },
]

export function AccessPicker() {
  const t = useT()
  const anchor = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const access = useApp(s => s.settings?.access ?? 'ask')
  const update = useApp(s => s.updateSettings)
  const Current = ACCESS.find(a => a.id === access)!.icon

  return (
    <>
      <Pill anchorRef={anchor} active={open} onClick={() => setOpen(!open)} tone={access === 'full' ? 'warn' : 'default'} label={t('access.title')}>
        <Current size={15} />
        <span>{t(`access.${access}` as TranslationKey)}</span>
        <ChevronDown size={13} className="opacity-60" />
      </Pill>
      <Popover open={open} onClose={() => setOpen(false)} anchor={anchor} placement="top-start" width={320}>
        <p className="m-0 px-2.5 pb-1.5 pt-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-fg-4">{t('access.title')}</p>
        {ACCESS.map(({ id, icon: Icon }) => {
          const selected = id === access
          return (
            <button
              key={id}
              type="button"
              onClick={() => { void update({ access: id }); setOpen(false) }}
              className={cx(
                'flex w-full cursor-pointer items-start gap-2.5 rounded-lg border-0 px-2.5 py-2 text-left transition-colors',
                selected ? (id === 'full' ? 'bg-[rgba(245,181,68,0.1)]' : 'bg-accent-soft') : 'bg-transparent hover:bg-hover',
              )}
            >
              <Icon size={18} className={cx('mt-0.5 shrink-0', id === 'full' ? 'text-warn' : 'text-accent-light')} />
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-medium text-fg">{t(`access.${id}` as TranslationKey)}</span>
                <span className="mt-0.5 block text-[12px] leading-snug text-fg-3">{t(`access.${id}_desc` as TranslationKey)}</span>
              </span>
              {selected && <CheckCircle size={17} className="mt-0.5 shrink-0 text-accent-light" />}
            </button>
          )
        })}
      </Popover>
    </>
  )
}
