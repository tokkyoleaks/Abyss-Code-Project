import { AnimatePresence, motion } from 'framer-motion'
import {
  cloneElement,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ')
}

// ── Tooltip ─────────────────────────────────────────────────────────────────

type Side = 'top' | 'bottom' | 'right' | 'left'

export function Tooltip({ label, side = 'top', children, delay = 350 }: { label: ReactNode; side?: Side; children: ReactElement<any>; delay?: number }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)
  const ref = useRef<HTMLElement | null>(null)
  const timer = useRef<number | undefined>(undefined)

  const show = () => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      const el = ref.current
      if (!el) return
      const r = el.getBoundingClientRect()
      const gap = 8
      const point =
        side === 'right' ? { x: r.right + gap, y: r.top + r.height / 2 }
          : side === 'left' ? { x: r.left - gap, y: r.top + r.height / 2 }
            : side === 'bottom' ? { x: r.left + r.width / 2, y: r.bottom + gap }
              : { x: r.left + r.width / 2, y: r.top - gap }
      setPos(point)
      setOpen(true)
    }, delay)
  }
  const hide = () => {
    window.clearTimeout(timer.current)
    setOpen(false)
  }
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const transform =
    side === 'right' ? 'translate(0, -50%)'
      : side === 'left' ? 'translate(-100%, -50%)'
        : side === 'bottom' ? 'translate(-50%, 0)'
          : 'translate(-50%, -100%)'

  return (
    <>
      {cloneElement(children, {
        ref: (node: HTMLElement | null) => { ref.current = node },
        onMouseEnter: (e: React.MouseEvent) => { show(); children.props.onMouseEnter?.(e) },
        onMouseLeave: (e: React.MouseEvent) => { hide(); children.props.onMouseLeave?.(e) },
        onMouseDown: (e: React.MouseEvent) => { hide(); children.props.onMouseDown?.(e) },
      })}
      {open && pos && label && createPortal(
        <div
          className="pointer-events-none fixed z-[400] max-w-[260px] rounded-md border border-line-2 bg-panel px-2 py-1 text-[12px] leading-snug text-fg shadow-[0_8px_24px_rgba(0,0,0,0.5)]"
          style={{ left: pos.x, top: pos.y, transform }}
        >
          {label}
        </div>,
        document.body,
      )}
    </>
  )
}

// ── Buttons ─────────────────────────────────────────────────────────────────

export function IconButton({
  label,
  onClick,
  children,
  active = false,
  side = 'top',
  className = '',
  disabled = false,
  size = 32,
}: {
  label: string
  onClick?: () => void
  children: ReactNode
  active?: boolean
  side?: Side
  className?: string
  disabled?: boolean
  size?: number
}) {
  return (
    <Tooltip label={label} side={side}>
      <button
        type="button"
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
        style={{ width: size, height: size }}
        className={cx(
          'inline-flex shrink-0 items-center justify-center rounded-lg border-0 bg-transparent p-0 transition-colors duration-150',
          'cursor-pointer text-fg-3 hover:bg-hover hover:text-fg active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-40',
          active && 'bg-active text-fg',
          className,
        )}
      >
        {children}
      </button>
    </Tooltip>
  )
}

export function Button({
  children,
  onClick,
  variant = 'secondary',
  disabled = false,
  className = '',
  type = 'button',
}: {
  children: ReactNode
  onClick?: () => void
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  disabled?: boolean
  className?: string
  type?: 'button' | 'submit'
}) {
  const styles = {
    primary: 'bg-accent text-white hover:bg-accent-hover shadow-[0_0_0_1px_rgba(255,255,255,0.08)_inset,0_6px_20px_rgba(123,63,242,0.35)]',
    secondary: 'bg-elevated text-fg border border-line-2 hover:bg-panel hover:border-line-strong',
    ghost: 'bg-transparent text-fg-2 hover:bg-hover hover:text-fg',
    danger: 'bg-transparent text-danger border border-[rgba(255,92,108,0.3)] hover:bg-[rgba(255,92,108,0.1)]',
  }[variant]
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        'inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-lg px-3.5 text-[13px] font-medium transition-all duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50',
        styles,
        className,
      )}
    >
      {children}
    </button>
  )
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cx(
        'relative h-[22px] w-[38px] shrink-0 cursor-pointer rounded-full border-0 p-0 transition-colors duration-200',
        checked ? 'bg-accent' : 'bg-[#2a2a34]',
      )}
    >
      <span
        className={cx(
          'absolute left-0 top-[3px] h-4 w-4 rounded-full bg-white shadow transition-transform duration-200',
          checked ? 'translate-x-[19px]' : 'translate-x-[3px]',
        )}
      />
    </button>
  )
}

export function Spinner({ size = 14, className = '' }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={cx('spin shrink-0', className)} aria-hidden>
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2.5" />
      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  )
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'accent' | 'ok' | 'warn' | 'danger' }) {
  const styles = {
    neutral: 'bg-[rgba(255,255,255,0.06)] text-fg-2',
    accent: 'bg-accent-soft text-accent-light',
    ok: 'bg-[rgba(52,211,153,0.12)] text-ok',
    warn: 'bg-[rgba(245,181,68,0.12)] text-warn',
    danger: 'bg-[rgba(255,92,108,0.12)] text-danger',
  }[tone]
  return <span className={cx('inline-flex items-center gap-1 rounded-md px-1.5 py-[1px] text-[11px] font-medium', styles)}>{children}</span>
}

// ── Popover (anchored panel, opens above or below its trigger) ──────────────

export function Popover({
  open,
  onClose,
  anchor,
  children,
  placement = 'top-start',
  width = 300,
}: {
  open: boolean
  onClose: () => void
  anchor: React.RefObject<HTMLElement | null>
  children: ReactNode
  placement?: 'top-start' | 'top-end' | 'bottom-start' | 'bottom-end'
  width?: number
}) {
  const panel = useRef<HTMLDivElement>(null)
  const [style, setStyle] = useState<React.CSSProperties>({})

  useLayoutEffect(() => {
    if (!open || !anchor.current) return
    const r = anchor.current.getBoundingClientRect()
    const left = placement.endsWith('start') ? r.left : r.right - width
    const clampedLeft = Math.max(8, Math.min(left, window.innerWidth - width - 8))
    setStyle(placement.startsWith('top')
      ? { left: clampedLeft, bottom: window.innerHeight - r.top + 8, width }
      : { left: clampedLeft, top: r.bottom + 8, width })
  }, [open, anchor, placement, width])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (panel.current?.contains(target) || anchor.current?.contains(target)) return
      onClose()
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, onClose, anchor])

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          ref={panel}
          initial={{ opacity: 0, y: placement.startsWith('top') ? 6 : -6, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: placement.startsWith('top') ? 6 : -6, scale: 0.98 }}
          transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
          className="fixed z-[300] overflow-hidden rounded-xl border border-line-2 bg-elevated p-1.5 shadow-[0_18px_50px_rgba(0,0,0,0.65)]"
          style={style}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

// ── Dialog ──────────────────────────────────────────────────────────────────

export function Dialog({
  open,
  onClose,
  children,
  width = 880,
  height,
  className = '',
}: {
  open: boolean
  onClose: () => void
  children: ReactNode
  width?: number
  height?: number
  className?: string
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  return createPortal(
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            key="backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-[199] bg-black/60 backdrop-blur-[3px]"
            onMouseDown={onClose}
          />
          <motion.div
            key="dialog"
            initial={{ opacity: 0, scale: 0.97, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 10 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-none fixed inset-0 z-[200] flex items-center justify-center p-6"
          >
            <div
              role="dialog"
              aria-modal="true"
              className={cx('pointer-events-auto flex max-h-[88vh] w-full overflow-hidden rounded-2xl border border-line-2 bg-surface shadow-[0_30px_90px_rgba(0,0,0,0.75)]', className)}
              style={{ maxWidth: width, height }}
            >
              {children}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>,
    document.body,
  )
}

/** Two-step button: first click arms it, second click confirms. */
export function ConfirmButton({ onConfirm, label, confirmLabel, children, className = '' }: { onConfirm: () => void; label: string; confirmLabel: string; children: ReactNode; className?: string }) {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!armed) return
    const timer = window.setTimeout(() => setArmed(false), 2_500)
    return () => window.clearTimeout(timer)
  }, [armed])
  return (
    <Tooltip label={armed ? confirmLabel : label}>
      <button
        type="button"
        aria-label={label}
        onClick={e => {
          e.stopPropagation()
          if (armed) onConfirm()
          else setArmed(true)
        }}
        className={cx(
          'inline-flex h-7 cursor-pointer items-center justify-center rounded-md border-0 px-1.5 transition-colors',
          armed ? 'bg-[rgba(255,92,108,0.15)] text-danger' : 'bg-transparent text-fg-3 hover:bg-hover hover:text-fg',
          className,
        )}
      >
        {children}
      </button>
    </Tooltip>
  )
}
