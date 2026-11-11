import {
  forwardRef, useCallback, useEffect, useId, useMemo, useRef, useState,
  type ButtonHTMLAttributes, type KeyboardEvent, type ReactNode,
} from 'react'

/* ---------- Button ---------- */

type ButtonVariant = 'default' | 'primary' | 'navy' | 'ghost' | 'link' | 'danger-link'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: 'md' | 'lg'
  block?: boolean
  busy?: boolean
  icon?: ReactNode
  iconOnly?: boolean
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'default', size = 'md', block, busy, icon, iconOnly, className, children, type = 'button', disabled, ...rest },
  ref,
) {
  const classes = [
    'btn',
    variant === 'danger-link' ? 'btn--link btn--danger-link' : variant !== 'default' ? `btn--${variant}` : '',
    size === 'lg' ? 'btn--lg' : '',
    block ? 'btn--block' : '',
    iconOnly ? 'btn--icon' : '',
    className ?? '',
  ].filter(Boolean).join(' ')

  return (
    <button ref={ref} type={type} className={classes} disabled={disabled} aria-busy={busy || undefined} {...rest}>
      {busy ? <span className="spinner" aria-hidden="true" /> : icon}
      {children !== undefined && <span className="btn-label">{children}</span>}
    </button>
  )
})

/* ---------- Segmented (a radio group) ---------- */

export interface SegmentOption<T extends string> {
  value: T
  label: string
  icon?: ReactNode
  disabled?: boolean
  hint?: string
}

export function Segmented<T extends string>({ label, options, value, onChange }: {
  label: string
  options: SegmentOption<T>[]
  value: T | null
  onChange: (value: T) => void
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const enabled = options.filter((o) => !o.disabled)
  const current = options.findIndex((o) => o.value === value)

  const move = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const keys: Record<string, number> = { ArrowLeft: 1, ArrowRight: -1, ArrowDown: 1, ArrowUp: -1 }
    const step = keys[event.key]
    if (step === undefined && event.key !== 'Home' && event.key !== 'End') return
    event.preventDefault()
    const order = options.map((_, i) => i).filter((i) => !options[i]?.disabled)
    if (order.length === 0) return
    let next: number
    if (event.key === 'Home') next = order[0] ?? 0
    else if (event.key === 'End') next = order[order.length - 1] ?? 0
    else {
      // In RTL, ArrowLeft moves forward (towards the end of the row).
      const position = order.indexOf(index)
      next = order[(position + (step ?? 0) + order.length) % order.length] ?? index
    }
    const option = options[next]
    if (option) {
      onChange(option.value)
      refs.current[next]?.focus()
    }
  }

  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((option, index) => {
        const checked = option.value === value
        const focusable = checked || (current === -1 && option === enabled[0])
        return (
          <button
            key={option.value}
            ref={(node) => { refs.current[index] = node }}
            type="button"
            role="radio"
            className="segmented-option"
            aria-checked={checked}
            aria-disabled={option.disabled || undefined}
            title={option.hint}
            tabIndex={focusable ? 0 : -1}
            onClick={() => { if (!option.disabled) onChange(option.value) }}
            onKeyDown={(event) => move(event, index)}
          >
            {option.icon}
            <span>{option.label}</span>
          </button>
        )
      })}
    </div>
  )
}

/* ---------- Menu (a popover list with keyboard support) ---------- */

export interface MenuItem {
  id: string
  label: ReactNode
  description?: ReactNode
  icon?: ReactNode
  checked?: boolean
  disabled?: boolean
  separatorBefore?: boolean
  onSelect: () => void
}

export function useDismiss(open: boolean, onClose: () => void, refs: React.RefObject<HTMLElement | null>[]) {
  useEffect(() => {
    if (!open) return
    const onPointer = (event: PointerEvent) => {
      if (refs.some((ref) => ref.current?.contains(event.target as Node))) return
      onClose()
    }
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('pointerdown', onPointer, true)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onPointer, true)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open, onClose, refs])
}

export function MenuButton({ label, items, trigger, align = 'end', placement = 'below', className }: {
  label: string
  items: MenuItem[]
  trigger: (props: { open: boolean; toggle: () => void; ref: React.Ref<HTMLButtonElement>; 'aria-haspopup': 'menu'; 'aria-expanded': boolean; 'aria-controls': string | undefined }) => ReactNode
  align?: 'start' | 'end'
  placement?: 'below' | 'above'
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const menuId = useId()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])
  const close = useCallback(() => {
    setOpen(false)
    buttonRef.current?.focus({ preventScroll: true })
  }, [])
  const dismissRefs = useMemo(() => [buttonRef, menuRef], [])
  useDismiss(open, close, dismissRefs)

  const toggle = () => {
    if (!open) {
      const first = items.findIndex((item) => item.checked && !item.disabled)
      const start = first >= 0 ? first : items.findIndex((item) => !item.disabled)
      setActive(start < 0 ? 0 : start)
    }
    setOpen((value) => !value)
  }

  useEffect(() => {
    if (open) itemRefs.current[active]?.focus({ preventScroll: true })
  }, [open, active])

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const enabled = items.map((item, i) => (item.disabled ? -1 : i)).filter((i) => i >= 0)
    const position = enabled.indexOf(active)
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive(enabled[(position + 1) % enabled.length] ?? 0)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive(enabled[(position - 1 + enabled.length) % enabled.length] ?? 0)
    } else if (event.key === 'Home') {
      event.preventDefault()
      setActive(enabled[0] ?? 0)
    } else if (event.key === 'End') {
      event.preventDefault()
      setActive(enabled[enabled.length - 1] ?? 0)
    } else if (event.key === 'Tab') {
      setOpen(false)
    }
  }

  const style: React.CSSProperties = {
    [placement === 'below' ? 'insetBlockStart' : 'insetBlockEnd']: 'calc(100% + 4px)',
    [align === 'end' ? 'insetInlineEnd' : 'insetInlineStart']: 0,
    ['--menu-origin' as string]: placement === 'below' ? 'top' : 'bottom',
  }

  return (
    <div className={className} style={{ position: 'relative' }}>
      {trigger({
        open,
        toggle,
        ref: buttonRef,
        'aria-haspopup': 'menu',
        'aria-expanded': open,
        // Only while the menu exists: an id that points at nothing is invalid ARIA.
        'aria-controls': open ? menuId : undefined,
      })}
      {open && (
        <div ref={menuRef} id={menuId} className="menu" role="menu" aria-label={label} style={style} tabIndex={-1} onKeyDown={onKeyDown}>
          {items.map((item, index) => (
            <div key={item.id} role="none">
              {item.separatorBefore && <div className="menu-separator" role="separator" />}
              <button
                ref={(node) => { itemRefs.current[index] = node }}
                type="button"
                role={item.checked !== undefined ? 'menuitemradio' : 'menuitem'}
                aria-checked={item.checked}
                className="menu-item"
                data-active={index === active || undefined}
                tabIndex={index === active ? 0 : -1}
                disabled={item.disabled}
                onClick={() => {
                  setOpen(false)
                  item.onSelect()
                }}
              >
                {item.icon}
                <span className="menu-item-text">
                  <span>{item.label}</span>
                  {item.description && <span>{item.description}</span>}
                </span>
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/* ---------- Text field ---------- */

interface FieldProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string
  hint?: ReactNode
  error?: string | null
  ltr?: boolean
}

export const TextField = forwardRef<HTMLInputElement, FieldProps>(function TextField(
  { label, hint, error, ltr, id, className, ...rest },
  ref,
) {
  const generated = useId()
  const inputId = id ?? generated
  const hintId = `${inputId}-hint`
  const errorId = `${inputId}-error`
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined

  return (
    <div className={`field ${className ?? ''}`}>
      <label className="field-label" htmlFor={inputId}>{label}</label>
      <input
        ref={ref}
        id={inputId}
        className="input"
        dir={ltr ? 'ltr' : undefined}
        style={ltr ? { textAlign: 'end' } : undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        {...rest}
      />
      {hint && !error && <p id={hintId} className="field-hint">{hint}</p>}
      {error && <p id={errorId} className="field-error" role="alert">{error}</p>}
    </div>
  )
})

/* ---------- Live region ---------- */

/** One polite announcer per surface; status changes and the return are read out once. */
let announceTimer: number | undefined
export function announce(message: string) {
  const node = document.getElementById('formy-live')
  if (!node) return
  node.textContent = ''
  window.clearTimeout(announceTimer)
  announceTimer = window.setTimeout(() => { node.textContent = message }, 60)
}

export function LiveRegion() {
  return <div id="formy-live" className="sr-only" role="status" aria-live="polite" aria-atomic="true" />
}

/* ---------- Skeleton ---------- */

/*
 * The panel's scrolling body. It takes focus so a keyboard can scroll it even
 * when nothing inside it does (a deal with one form shows only text and the
 * depicted phone).
 */
export function PanelBody({ children, busy }: { children: ReactNode; busy?: boolean }) {
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrolling region must be reachable by keyboard (WCAG 2.1.1)
    <main className="panel-body" tabIndex={0} aria-busy={busy || undefined}>
      {children}
    </main>
  )
}

/** The bottom dock, a named region so a screen reader can jump to the send controls. */
export function Dock({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="dock" aria-label={label}>
      {children}
    </section>
  )
}

export function Skeleton({ width, height = 12, radius, style }: { width: number | string; height?: number; radius?: number; style?: React.CSSProperties }) {
  return <span className="skeleton" aria-hidden="true" style={{ inlineSize: width, blockSize: height, borderRadius: radius, ...style }} />
}

/* ---------- Bidi helpers ---------- */

/** Latin, digits, emails and phone numbers inside Hebrew text, isolated so they never reorder the sentence. */
export function Ltr({ children, className }: { children: ReactNode; className?: string }) {
  return <bdi dir="ltr" className={className}>{children}</bdi>
}
