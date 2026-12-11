import { useT } from '../../i18n'
import { useLogo } from '../../logos'
import { Cpu, Crown, Programming } from '../icons'

function Row({ icon: Icon, label, value }: { icon: typeof Crown; label: string; value: string }) {
  return (
    <div className="flex items-center gap-4 rounded-xl border border-line bg-[rgba(255,255,255,0.015)] px-4 py-3.5">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-light">
        <Icon size={20} />
      </span>
      <div>
        <p className="m-0 text-[11.5px] font-medium uppercase tracking-[0.07em] text-fg-4">{label}</p>
        <p className="m-0 mt-0.5 text-[15px] font-semibold text-fg">{value}</p>
      </div>
    </div>
  )
}

export function CreditsTab() {
  const t = useT()
  const { full } = useLogo()
  return (
    <div className="flex flex-col gap-5">
      <div className="relative flex flex-col items-center overflow-hidden rounded-2xl border border-line bg-canvas px-6 pb-6 pt-8">
        <div className="abyss-glow pointer-events-none absolute inset-0" />
        <img src={full} alt="AbyssCode" className="relative w-[190px]" draggable={false} />
        <p className="relative m-0 mt-4 font-mono text-[12px] text-fg-3">{t('credits.version', { version: __APP_VERSION__ })}</p>
      </div>
      <div className="flex flex-col gap-2">
        <Row icon={Crown} label={t('credits.founder')} value="tokkyo" />
        <Row icon={Programming} label={t('credits.developer')} value="tokkyo / bzonka" />
        <Row icon={Cpu} label={t('credits.api')} value="Claude / DeepSeek / OpenAI / GrokAI" />
      </div>
      <p className="m-0 text-center text-[12px] text-fg-4">{t('credits.made_with')}</p>
    </div>
  )
}
