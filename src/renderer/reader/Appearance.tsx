import { useState } from 'react'
import { DropdownMenu } from 'radix-ui'
import {
  AlignJustify,
  ArrowLeftRight,
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Crop,
  File,
  Lock,
  LockOpen,
  Minus,
  Percent,
  Plus,
  RectangleVertical,
  RotateCcw,
  RotateCw,
  ScrollText,
  Settings2,
  Sun,
  SunDim,
} from 'lucide-react'
import type { CSSProperties, ReactElement } from 'react'
import { defaultReader, clamp } from '../../shared/model'
import type { FixedZoom, FontName, Paper, ReaderSettings } from '../../shared/model'
import { papers } from '../../shared/paper'
import {
  cx,
  Divider,
  SizeControl,
  IconButton,
  Menu,
  MenuItem,
  Pop,
  Row,
  ToggleRow,
} from '../components/UI'
import { fontStack } from './FlowView'
import { zoomLimits } from './viewer'
import './appearance.css'

const fonts: FontName[] = [
  'Iowan Old Style',
  'Georgia',
  'Charter',
  'Athelas',
  'Baskerville',
  'Palatino',
  'System',
  'Helvetica Neue',
  'Menlo',
]
const textRanges = [
  { key: 'lineHeight', label: 'Line spacing', min: 1.15, max: 2.25, step: 0.05 },
  { key: 'paragraph', label: 'Paragraph spacing', min: 0, max: 1.5, step: 0.05 },
  { key: 'spacing', label: 'Letter spacing', min: -0.03, max: 0.14, step: 0.005 },
  { key: 'width', label: 'Page width', min: 420, max: 1040, step: 20 },
] as const
const switches = {
  matchBook: { label: 'Match book', description: 'Tint the controls and side panels.' },
  pdfTint: { label: 'Tint document pages' },
  justify: { label: 'Justify text', icon: <AlignJustify size={15} /> },
  hyphenate: { label: 'Hyphenation' },
  showChapterTitle: { label: 'Show chapter title' },
  autoHide: { label: 'Hide controls while reading' },
  pageMotion: { label: 'Page animation' },
}
const modes = [
  { value: 'single', label: 'Single page', icon: File },
  { value: 'spread', label: 'Two pages', icon: BookOpen },
  { value: 'scroll', label: 'Scroll', icon: ScrollText },
] as const

export function RangeControl({
  label,
  min,
  max,
  step,
  value,
  change,
}: {
  label: string
  min: number
  max: number
  step: number
  value: number
  change: (n: number) => void
}) {
  return (
    <input
      className="range"
      aria-label={label}
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      style={
        {
          '--progress': clamp((value - min) / Math.max(0.00001, max - min), 0, 1) * 100 + '%',
        } as CSSProperties
      }
      onKeyDown={(event) => {
        if (event.key === 'Enter' && event.currentTarget.form) {
          event.preventDefault()
          event.currentTarget.form.requestSubmit()
        }
      }}
      onChange={(event) => change(event.currentTarget.valueAsNumber)}
    />
  )
}

interface AppearanceProps {
  trigger: ReactElement
  fixed: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  settings: ReaderSettings
  set: (changes: Partial<ReaderSettings>) => void
  personal: boolean
  customize: (enabled: boolean) => void
}
export function Appearance({
  trigger,
  fixed,
  open,
  onOpenChange,
  settings: r,
  set,
  personal,
  customize,
}: AppearanceProps) {
  const [detail, setDetail] = useState(false)
  const toggle = (key: keyof typeof switches) => (
    <ToggleRow {...switches[key]} checked={r[key]} onChange={(value) => set({ [key]: value })} />
  )
  const controls = open && (
    <>
      <div className="setting-top">
        <strong>Reading settings</strong>
        <IconButton
          label="Reset reading settings"
          className="small"
          onClick={() => set(defaultReader)}
        >
          <RotateCcw size={15} />
        </IconButton>
      </div>
      {!fixed && (
        <div className="type-controls">
          <Menu
            trigger={
              <button
                className="font-choice"
                aria-label="Font family"
                style={{ fontFamily: fontStack(r.font) }}
              >
                <span className="ellipsis">{r.font}</span>
                <ChevronDown size={14} />
              </button>
            }
            align="start"
          >
            {fonts.map((font) => (
              <MenuItem key={font} checked={r.font === font} onClick={() => set({ font })}>
                <span style={{ fontFamily: fontStack(font), fontSize: 16 }}>{font}</span>
              </MenuItem>
            ))}
          </Menu>
          <SizeControl
            label="Text size"
            value={r.fontSize}
            min={13}
            max={44}
            onChange={(fontSize) => set({ fontSize })}
          />
        </div>
      )}
      <div className="brightness">
        <SunDim size={16} />
        <RangeControl
          label="Page brightness"
          value={r.brightness}
          min={45}
          max={100}
          step={1}
          change={(brightness) => set({ brightness })}
        />
        <Sun size={18} />
      </div>
      <div className="paper-choices" role="group" aria-label="Page color">
        {(Object.entries(papers) as [Paper, (typeof papers)[Paper]][]).map(([id, p]) => (
          <button
            type="button"
            className={cx('paper-swatch', r.theme === id && 'chosen')}
            key={id}
            style={{ color: p.ink, backgroundColor: p.bg }}
            onClick={() => set({ theme: id })}
            aria-label={p.name}
            aria-pressed={r.theme === id}
          >
            <span style={{ fontFamily: fontStack(r.font) }}>Aa</span>
            {p.name}
            {r.theme === id && <Check size={12} />}
          </button>
        ))}
      </div>
      {toggle('matchBook')}
      {fixed && toggle('pdfTint')}
      <div className="mode-options" role="group" aria-label="Page layout">
        {modes.map(({ label, value, icon: Icon }) => (
          <button
            type="button"
            key={value}
            aria-label={label}
            aria-pressed={r.mode === value}
            className={cx(r.mode === value && 'chosen')}
            onClick={() => set({ mode: value })}
          >
            <Icon size={20} />
            {label}
          </button>
        ))}
      </div>
      {!fixed && (
        <>
          <button
            className="detail-toggle"
            aria-expanded={detail}
            onClick={() => setDetail(!detail)}
          >
            <Settings2 size={17} />
            <span>Spacing & alignment</span>
            {detail ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          </button>
          {detail && (
            <div className="type-detail">
              {textRanges.map(({ key, ...range }) => (
                <Row
                  key={key}
                  label={key === 'paragraph' ? 'Paragraphs' : range.label}
                  icon={key === 'width' && <ArrowLeftRight size={15} />}
                >
                  <RangeControl
                    {...range}
                    value={r[key]}
                    change={(value) => set({ [key]: value })}
                  />
                </Row>
              ))}
              {toggle('justify')}
              {toggle('hyphenate')}
            </div>
          )}
        </>
      )}
      {toggle('showChapterTitle')}
      {toggle('autoHide')}
      {(!fixed || r.mode === 'scroll') && toggle('pageMotion')}
      <ToggleRow label="Customize for this book" checked={personal} onChange={customize} />
    </>
  )
  return (
    <Pop
      open={open}
      onOpenChange={onOpenChange}
      trigger={trigger}
      className="reading-settings"
      label="Reading settings"
    >
      {controls}
    </Pop>
  )
}

const zoomPresets = [0.75, 1.25, 1.5, 2]

function CustomZoom({ initial, apply }: { initial: number; apply: (zoom: number) => void }) {
  const [input, setInput] = useState(String(initial))
  const percent = Number(input)
  const { min, max } = zoomLimits
  const valid = Number.isInteger(percent) && percent >= min && percent <= max
  return (
    <form
      className="custom-zoom"
      onSubmit={(event) => {
        event.preventDefault()
        if (valid) apply(percent / 100)
      }}
    >
      <div className="page-entry">
        <span>Zoom</span>
        <input
          aria-label="Zoom percentage"
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          required
          value={input}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => setInput(event.currentTarget.value)}
        />
        <span>%</span>
        <button className="go-page" aria-label="Apply zoom" type="submit" disabled={!valid}>
          <ArrowRight size={16} />
        </button>
      </div>
      <RangeControl
        label="Zoom"
        min={min}
        max={max}
        step={1}
        value={clamp(percent, min, max)}
        change={(n) => setInput(String(n))}
      />
      <div className="zoom-limits">
        <span>{min}%</span>
        <span>{max}%</span>
      </div>
    </form>
  )
}

export function ZoomControls({
  zoom,
  onZoom,
  zoomPercent,
  stepZoom,
  trimMargins,
  onTrimMargins,
  rotate,
  locked,
  toggleLock,
}: {
  zoom: FixedZoom
  onZoom: (zoom: FixedZoom) => void
  zoomPercent: number
  stepZoom: (delta: number) => void
  trimMargins?: boolean
  onTrimMargins: (enabled: boolean) => void
  rotate: (degrees: number) => void
  locked: boolean
  toggleLock: () => void
}) {
  const [custom, setCustom] = useState(false)
  const value = typeof zoom === 'number' ? zoom : 1
  const trigger = (
    <button className="zoom-label" aria-label="Page zoom">
      {zoom === 'width' ? 'Width' : zoom === 1 ? 'Fit' : zoomPercent + '%'}
    </button>
  )
  return (
    <div className="zoom-controls">
      {(locked || value > 1) && (
        <IconButton
          className="small horizontal-lock"
          label={locked ? 'Unlock horizontal position' : 'Lock horizontal position'}
          active={locked}
          aria-pressed={locked}
          onClick={toggleLock}
        >
          {locked ? <Lock size={14} /> : <LockOpen size={14} />}
        </IconButton>
      )}
      <IconButton
        className="small"
        label="Zoom out"
        disabled={zoomPercent <= zoomLimits.min}
        onClick={() => stepZoom(-1)}
      >
        <Minus size={14} />
      </IconButton>
      {custom ? (
        <Pop
          trigger={trigger}
          side="top"
          open
          onOpenChange={setCustom}
          label="Custom zoom"
          autofocus
        >
          <CustomZoom
            initial={clamp(zoomPercent, zoomLimits.min, zoomLimits.max)}
            apply={(zoom) => {
              onZoom(zoom)
              setCustom(false)
            }}
          />
        </Pop>
      ) : (
        <Menu side="top" trigger={trigger}>
          <MenuItem
            icon={<RectangleVertical size={16} />}
            checked={zoom === 1}
            onClick={() => onZoom(1)}
          >
            Fit page
          </MenuItem>
          <MenuItem
            icon={<ArrowLeftRight size={16} />}
            checked={zoom === 'width'}
            onClick={() => onZoom('width')}
          >
            Fit width
          </MenuItem>
          {trimMargins !== undefined && (
            <DropdownMenu.CheckboxItem
              className="menu-item"
              checked={trimMargins}
              onCheckedChange={onTrimMargins}
            >
              <Crop size={16} />
              <span className="grow">Trim margins</span>
              <DropdownMenu.ItemIndicator asChild>
                <Check size={15} strokeWidth={2.2} className="accent" />
              </DropdownMenu.ItemIndicator>
            </DropdownMenu.CheckboxItem>
          )}
          <MenuItem
            icon={<Percent size={16} />}
            checked={value !== 1 && !zoomPresets.includes(value)}
            onClick={() => setCustom(true)}
          >
            Custom zoom…
          </MenuItem>
          {zoomPresets.map((z) => (
            <MenuItem key={z} checked={z === zoom} onClick={() => onZoom(z)}>
              {Math.round(z * 100)}%
            </MenuItem>
          ))}
          <Divider />
          <MenuItem icon={<RotateCcw size={16} />} onClick={() => rotate(-90)}>
            Rotate page left
          </MenuItem>
          <MenuItem icon={<RotateCw size={16} />} onClick={() => rotate(90)}>
            Rotate page right
          </MenuItem>
        </Menu>
      )}
      <IconButton
        className="small"
        label="Zoom in"
        disabled={zoomPercent >= zoomLimits.max}
        onClick={() => stepZoom(1)}
      >
        <Plus size={14} />
      </IconButton>
    </div>
  )
}
