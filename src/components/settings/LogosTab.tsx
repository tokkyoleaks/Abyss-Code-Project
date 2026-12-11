import type { LogoId } from '@shared/types'
import { useT } from '../../i18n'
import { LOGOS } from '../../logos'
import { useApp } from '../../store'
import { CheckCircle } from '../icons'
import { Badge, cx } from '../ui'

export function LogosTab() {
  const t = useT()
  const current = useApp(s => s.settings?.logo ?? 1)
  const update = useApp(s => s.updateSettings)
  return (
    <div className="grid grid-cols-2 gap-3">
      {([1, 2, 3, 4] as LogoId[]).map(id => {
        const selected = id === current
        return (
          <button
            key={id}
            type="button"
            onClick={() => void update({ logo: id })}
            className={cx(
              'group relative flex h-[200px] cursor-pointer flex-col items-center justify-center overflow-hidden rounded-2xl border p-6 transition-all',
              selected ? 'border-[rgba(123,63,242,0.7)] bg-[radial-gradient(80%_70%_at_50%_30%,rgba(123,63,242,0.22),transparent_75%)]' : 'border-line bg-canvas hover:border-line-strong',
            )}
          >
            <img src={LOGOS[id].full} alt={`Logo ${id}`} className="max-h-[140px] max-w-[85%] object-contain transition-transform duration-300 group-hover:scale-[1.03]" draggable={false} />
            <span className="absolute left-3 top-3 font-mono text-[11px] text-fg-4">0{id}</span>
            {selected && (
              <span className="absolute right-3 top-3 flex items-center gap-1.5">
                <Badge tone="accent">{t('logos.current')}</Badge>
                <CheckCircle size={18} className="text-accent-light" />
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
