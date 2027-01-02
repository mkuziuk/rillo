import rest from '../../../resources/icon/Rillo.png'
import { shortcutLabel } from '../platform'
import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { ComponentProps, ReactElement, ReactNode, Ref } from 'react'
import { Dialog, DropdownMenu, Popover, Tooltip, Switch } from 'radix-ui'
import { Check, ChevronRight, Ellipsis, Minus, Plus, X } from 'lucide-react'
import type { MenuCommand } from '../../shared/api'

import { cx } from './interactions'
export { cx, useCurrent, isTyping } from './interactions'
export function useKeyDown(handle: (event: KeyboardEvent) => void) {
  const key = useEffectEvent(handle)
  useEffect(() => {
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
}
export function useMenu(handler: (cmd: MenuCommand) => void) {
  const onMenu = useEffectEvent(handler)
  useEffect(() => window.rillo.onMenu(onMenu), [])
}
// Keep an opened panel mounted when hidden, and show it as soon as its
// local module resolves without waiting for a Suspense fallback to clear.
export function useModule<T>(
  needed: boolean | 'idle',
  load: () => Promise<T>,
  fail: (e: unknown) => void,
) {
  const [module, setModule] = useState<T>()
  const request = useEffectEvent(load)
  const onError = useEffectEvent(fail)
  useEffect(() => {
    if (!needed || module) return
    let live = true
    async function start() {
      try {
        const value = await request()
        if (live) setModule(() => value)
      } catch (e) {
        if (live && needed !== 'idle') onError(e)
      }
    }
    const idle = needed === 'idle' ? requestIdleCallback(start) : undefined
    if (idle === undefined) void start()
    return () => {
      live = false
      if (idle !== undefined) cancelIdleCallback(idle)
    }
  }, [needed, module])
  return module
}
export function overlayOpen() {
  return !!document.querySelector('[data-rillo-overlay][data-state=open]')
}
// Radix portals live under body, outside the reader's CSS scope.
export const PanelThemeContext = createContext<React.CSSProperties | undefined>(undefined)
function usePanelProps(kind: string, className?: string, style?: React.CSSProperties) {
  const theme = useContext(PanelThemeContext)
  return {
    className: cx('panel', kind, className, theme && 'match-book'),
    style: theme ? { ...theme, ...style } : style,
  }
}
export function Tip({
  label,
  children,
  side = 'top',
  shortcut,
}: {
  label: ReactNode
  children: ReactElement
  side?: 'top' | 'bottom' | 'left' | 'right'
  shortcut?: string
}) {
  if (!label) return children
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content className="tooltip" sideOffset={7} side={side} collisionPadding={8}>
          {label}
          {shortcut && <kbd>{shortcutLabel(shortcut)}</kbd>}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}
type IconButtonProps = ComponentProps<'button'> & {
  label: string
  shortcut?: string
  active?: boolean
  tip?: boolean
  side?: 'top' | 'bottom' | 'left' | 'right'
}
export function IconButton(props: IconButtonProps) {
  const { label, shortcut, active, className, tip = true, side, ...buttonProps } = props
  const button = (
    <button
      type="button"
      className={cx('icon-btn', active && 'active', className)}
      aria-label={label}
      {...buttonProps}
    />
  )
  return tip ? (
    <Tip label={label} side={side} shortcut={shortcut}>
      {button}
    </Tip>
  ) : (
    button
  )
}
type PopProps = {
  trigger: ReactElement
  children: ReactNode
  align?: 'start' | 'center' | 'end'
  side?: 'top' | 'bottom' | 'left' | 'right'
  open?: boolean
  onOpenChange?: (value: boolean) => void
  className?: string
  label?: string
  autofocus?: boolean
  modal?: boolean
}
const preventFocus = (event: Event) => event.preventDefault()

function createPanel(kind: 'pop' | 'menu') {
  const menu = kind === 'menu'
  const Root = menu ? DropdownMenu.Root : Popover.Root
  const Trigger = menu ? DropdownMenu.Trigger : Popover.Trigger
  const Portal = menu ? DropdownMenu.Portal : Popover.Portal
  const Content = menu ? DropdownMenu.Content : Popover.Content
  return function Panel({
    trigger,
    children,
    align = 'end',
    side = 'bottom',
    open,
    onOpenChange,
    className,
    label,
    autofocus,
    modal = false,
  }: PopProps) {
    return (
      <Root open={open} onOpenChange={onOpenChange} modal={modal}>
        <Trigger asChild>{trigger}</Trigger>
        <Portal>
          <Content
            data-rillo-overlay=""
            {...usePanelProps(kind, className)}
            side={side}
            align={align}
            aria-label={label}
            sideOffset={menu ? 7 : 9}
            collisionPadding={menu ? 10 : 12}
            onOpenAutoFocus={menu || autofocus ? undefined : preventFocus}
            onCloseAutoFocus={preventFocus}
          >
            {children}
          </Content>
        </Portal>
      </Root>
    )
  }
}
export const Pop = createPanel('pop')
export const Menu = createPanel('menu')

// In long lists mount only the trigger until someone opens the menu.
export function useOptionsMenu(label: string, size: number, className?: string) {
  const [open, onOpenChange] = useState(false)
  const trigger = useMemo(
    () => (
      <IconButton
        className={cx('small', className)}
        tip={false}
        aria-haspopup="menu"
        aria-expanded={open}
        label={label}
        onClick={open ? undefined : () => onOpenChange(true)}
        onKeyDown={(e) => {
          if (open || e.key !== 'ArrowDown') return
          e.preventDefault()
          e.stopPropagation()
          onOpenChange(true)
        }}
      >
        <Ellipsis size={size} />
      </IconButton>
    ),
    [label, size, className, open],
  )
  return { trigger, open, onOpenChange }
}
export function SubMenu({
  label,
  icon,
  children,
}: {
  label: string
  icon?: ReactNode
  children: ReactNode
}) {
  return (
    <DropdownMenu.Sub>
      <DropdownMenu.SubTrigger className="menu-item">
        {icon}
        <span className="grow">{label}</span>
        <ChevronRight size={14} />
      </DropdownMenu.SubTrigger>
      <DropdownMenu.Portal>
        <DropdownMenu.SubContent {...usePanelProps('menu')} sideOffset={4} collisionPadding={8}>
          {children}
        </DropdownMenu.SubContent>
      </DropdownMenu.Portal>
    </DropdownMenu.Sub>
  )
}
export type ItemProps = {
  children: ReactNode
  onClick: () => void
  icon?: ReactNode
  checked?: boolean
  danger?: boolean
  disabled?: boolean
  shortcut?: string
  keep?: boolean
}
export function MenuItem({
  children,
  onClick,
  icon,
  checked,
  danger,
  disabled,
  shortcut,
  keep,
}: ItemProps) {
  return (
    <DropdownMenu.Item
      disabled={disabled}
      onSelect={(e) => {
        if (keep) e.preventDefault()
        onClick()
      }}
      className={cx('menu-item', danger && 'danger')}
    >
      {icon}
      <span className="grow">{children}</span>
      {shortcut && <kbd>{shortcutLabel(shortcut)}</kbd>}
      {checked !== undefined &&
        (checked ? (
          <Check size={15} strokeWidth={2.2} className="accent" />
        ) : (
          <span className="check-space" />
        ))}
    </DropdownMenu.Item>
  )
}
export const Divider = () => <DropdownMenu.Separator className="divider" />
export const MenuLabel = ({ children }: { children: ReactNode }) => (
  <DropdownMenu.Label className="menu-label">{children}</DropdownMenu.Label>
)
export function Modal({
  title,
  children,
  onClose,
  inert,
  className,
  style,
  subtitle,
  initial,
  hideClose,
  headingActions,
  onKeyDown,
  onEscapeKeyDown,
}: {
  title: string
  children: ReactNode
  onClose: () => void
  inert?: boolean
  className?: string
  style?: React.CSSProperties
  subtitle?: ReactNode
  initial?: React.RefObject<HTMLElement | null>
  hideClose?: boolean
  headingActions?: ReactNode
  onKeyDown?: React.KeyboardEventHandler<HTMLDivElement>
  onEscapeKeyDown?: (event: KeyboardEvent) => void
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="scrim" />
        <Dialog.Content
          data-rillo-overlay=""
          inert={inert}
          {...usePanelProps('modal', className, style)}
          aria-describedby={undefined}
          onKeyDown={onKeyDown}
          onEscapeKeyDown={onEscapeKeyDown}
          onOpenAutoFocus={(e) => {
            if (initial?.current) {
              e.preventDefault()
              initial.current.focus()
            }
          }}
        >
          <div className="modal-heading">
            <Dialog.Title>{title}</Dialog.Title>
            {headingActions}
            {!hideClose && (
              <Dialog.Close asChild>
                <IconButton label="Close" tip={false}>
                  <X size={17} />
                </IconButton>
              </Dialog.Close>
            )}
          </div>
          {subtitle && <Dialog.Description>{subtitle}</Dialog.Description>}
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
export function Confirm({
  title,
  description,
  ok,
  danger,
  onConfirm,
  onClose,
}: {
  title: string
  description: string
  ok: string
  danger?: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  const cancel = useRef<HTMLButtonElement>(null)
  return (
    <Modal
      title={title}
      subtitle={description}
      onClose={onClose}
      className="confirm"
      initial={cancel}
      hideClose
    >
      <div className="actions">
        <button ref={cancel} className="btn toned" onClick={onClose}>
          Cancel
        </button>
        <button
          className={cx('btn', danger ? 'destructive' : 'primary')}
          onClick={() => {
            onClose()
            onConfirm()
          }}
        >
          {ok}
        </button>
      </div>
    </Modal>
  )
}
export function ToggleRow({
  label,
  ariaLabel = label,
  checked,
  onChange,
  ...row
}: {
  label: string
  ariaLabel?: string
  description?: string
  icon?: ReactNode
  checked: boolean
  onChange: (value: boolean) => void
}) {
  return (
    <Row label={label} {...row}>
      <Switch.Root
        className="toggle"
        aria-label={ariaLabel}
        checked={checked}
        onCheckedChange={onChange}
      >
        <Switch.Thumb />
      </Switch.Root>
    </Row>
  )
}
export function SizeControl({
  value,
  min,
  max,
  step = 1,
  unit = '',
  label,
  onChange,
  shortcuts,
  reset,
}: {
  value: number
  min: number
  max: number
  step?: number
  unit?: string
  label: string
  onChange: (size: number) => void
  shortcuts?: boolean
  reset?: number
}) {
  const name = label.toLowerCase()
  const number = (
    <output aria-label={label}>
      {value}
      {unit}
    </output>
  )
  return (
    <div className="font-step">
      <IconButton
        label={'Decrease ' + name}
        disabled={value <= min}
        shortcut={shortcuts ? '⌘−' : undefined}
        onClick={() => onChange(value - step)}
      >
        <Minus size={16} />
      </IconButton>
      {reset === undefined ? (
        number
      ) : (
        <Tip label={'Reset to ' + reset + unit} shortcut={shortcuts ? '⌘0' : undefined}>
          <button type="button" aria-label={'Reset ' + name} onClick={() => onChange(reset)}>
            {number}
          </button>
        </Tip>
      )}
      <IconButton
        label={'Increase ' + name}
        disabled={value >= max}
        shortcut={shortcuts ? '⌘+' : undefined}
        onClick={() => onChange(value + step)}
      >
        <Plus size={16} />
      </IconButton>
    </div>
  )
}
export function Row({
  label,
  description,
  children,
  icon,
}: {
  label: string
  description?: string
  children: ReactNode
  icon?: ReactNode
}) {
  return (
    <div className="setting-row">
      {icon}
      <div className="grow">
        <div>{label}</div>
        {description && <p>{description}</p>}
      </div>
      {children}
    </div>
  )
}
export function Logo({ blink = false }: { blink?: boolean }) {
  return (
    <span className="rillo" aria-hidden="true">
      <span className={cx('rillo-art', blink && 'sleepy')}>
        <img src={rest} alt="" draggable={false} />
      </span>
    </span>
  )
}
export function FolderIcon({ color = 'slate', size = 19 }: { color?: string; size?: number }) {
  return (
    <svg
      className="folder-icon"
      style={{ color: 'var(--folder-' + color + ')' }}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M2 6.5a2.8 2.8 0 0 1 2.8-2.8h4.4c1.9 0 2.2 2.5 4 2.5h6A2.8 2.8 0 0 1 22 9v8.4a2.8 2.8 0 0 1-2.8 2.8H4.8A2.8 2.8 0 0 1 2 17.4z"
        fill="currentColor"
      />
      <path
        d="M2 9.2h20v7.9c0 2.1-.9 3.1-3.1 3.1H5.1c-2.1 0-3.1-1-3.1-3.1z"
        fill="white"
        opacity=".17"
      />
      <path d="M2 9h20" stroke="white" strokeOpacity=".37" />
    </svg>
  )
}
export function Busy({ size = 16 }: { size?: number }) {
  return (
    <span
      role="progressbar"
      aria-label="Working"
      className="spinner"
      style={{ width: size, height: size }}
    />
  )
}

export function Segment<T extends string>({
  label,
  value,
  options,
  disabled,
  onChange,
  innerRef,
}: {
  label: string
  value: T
  options: { value: T; label: string; icon?: ReactNode }[]
  disabled?: boolean
  onChange: (v: T) => void
  innerRef?: Ref<HTMLDivElement>
}) {
  return (
    <div ref={innerRef} className="segments" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          type="button"
          key={option.value}
          className={cx(value === option.value && 'selected')}
          aria-pressed={option.value === value}
          aria-label={option.label}
          disabled={disabled}
          onClick={() => onChange(option.value)}
        >
          {option.icon}
          {option.label}
        </button>
      ))}
    </div>
  )
}
