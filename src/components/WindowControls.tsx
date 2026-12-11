import { useEffect, useState } from 'react'
import { useT } from '../i18n'
import { cx } from './ui'

/** Minimize / maximize / close for the frameless window. */
export function WindowControls() {
  const t = useT()
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    void window.abyss.window.isMaximized().then(setMaximized)
    return window.abyss.window.onState(state => setMaximized(state.maximized))
  }, [])

  const base = 'no-drag inline-flex h-8 w-[38px] cursor-pointer items-center justify-center rounded-md border-0 bg-transparent p-0 text-fg-3 transition-colors duration-150'

  return (
    <div className="no-drag flex items-center gap-0.5">
      <button type="button" aria-label={t('window.minimize')} title={t('window.minimize')} onClick={() => window.abyss.window.minimize()} className={cx(base, 'hover:bg-hover hover:text-fg')}>
        <svg width="11" height="11" viewBox="0 0 11 11" aria-hidden><path d="M1.5 5.5h8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></svg>
      </button>
      <button
        type="button"
        aria-label={maximized ? t('window.restore') : t('window.maximize')}
        title={maximized ? t('window.restore') : t('window.maximize')}
        onClick={() => window.abyss.window.toggleMaximize()}
        className={cx(base, 'hover:bg-hover hover:text-fg')}
      >
        {maximized ? (
          <svg width="11" height="11" viewBox="0 0 11 11" aria-hidden>
            <rect x="1.5" y="3" width="6.5" height="6.5" rx="1.2" fill="none" stroke="currentColor" strokeWidth="1.2" />
            <path d="M3.5 1.5h4.8a1.2 1.2 0 0 1 1.2 1.2v4.8" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          </svg>
        ) : (
          <svg width="11" height="11" viewBox="0 0 11 11" aria-hidden><rect x="1.5" y="1.5" width="8" height="8" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.2" /></svg>
        )}
      </button>
      <button type="button" aria-label={t('window.close')} title={t('window.close')} onClick={() => window.abyss.window.close()} className={cx(base, 'hover:bg-[#e81123] hover:text-white')}>
        <svg width="11" height="11" viewBox="0 0 11 11" aria-hidden><path d="M2 2l7 7M9 2l-7 7" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></svg>
      </button>
    </div>
  )
}
