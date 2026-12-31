import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useReducer,
  useState,
  type ReactNode,
  type ButtonHTMLAttributes,
} from 'react'
import { createPortal } from 'react-dom'
import { createRoot } from 'react-dom/client'
import {
  Check,
  ChartSpline,
  ChevronDown,
  CircleCheck,
  Download,
  Ellipsis,
  Hand,
  ImagePlus,
  Layers,
  Lock,
  LockOpen,
  Maximize,
  Maximize2,
  Minimize2,
  Minus,
  Monitor,
  PenLine,
  Plus,
  Redo2,
  Trash2,
  Undo2,
  WifiOff,
  X,
} from 'lucide-react'
import { errorMessage } from '../shared/model'
import type { TabletDrawing } from '../shared/tablet'
import { picturesFor, previewOf } from '../renderer/canvas/document'
import { inkColor } from '../renderer/canvas/paint'
import { CanvasBoard, tools, type CanvasControls } from '../renderer/canvas/CanvasBoard'
import { CanvasList } from '../renderer/canvas/CanvasList'
import { Thickness, ThicknessIcon } from '../renderer/canvas/Thickness'
import { isSelector } from '../renderer/canvas/useGestures'
import { TabletConnection } from './connection'
import './pad.css'

const connection = new TabletConnection()
const ActionBar = createContext<HTMLDivElement | null>(null)
const theme = matchMedia('(prefers-color-scheme: dark)')
const applyTheme = () => {
  document.documentElement.dataset.dark = String(theme.matches)
}
applyTheme()
theme.addEventListener('change', applyTheme)

function fullscreenFor(pad: HTMLElement & { webkitRequestFullscreen?: () => void }) {
  const doc = pad.ownerDocument as Document & {
    webkitFullscreenEnabled?: boolean
    webkitFullscreenElement?: Element
    webkitExitFullscreen?: () => void
  }
  if (doc.fullscreenEnabled) {
    return {
      active: () => doc.fullscreenElement === pad,
      enter: () => pad.requestFullscreen({ navigationUI: 'hide' }),
      exit: () => doc.exitFullscreen(),
      change: 'fullscreenchange',
    }
  }
  // Older iPads expose only the prefixed API. Respect an explicit denial
  // from the standard API even if a browser also supplies these aliases.
  if (
    doc.fullscreenEnabled === undefined &&
    doc.webkitFullscreenEnabled &&
    pad.webkitRequestFullscreen &&
    doc.webkitExitFullscreen
  ) {
    return {
      active: () => doc.webkitFullscreenElement === pad,
      enter: pad.webkitRequestFullscreen.bind(pad),
      exit: async () => doc.webkitExitFullscreen?.(),
      change: 'webkitfullscreenchange',
    }
  }
}

// The page stays mounted when the user switches canvas notes.
const pad = document.getElementById('pad')!
const fullscreen = fullscreenFor(pad)

// iPadOS Scribble can swallow the next quick Pencil stroke, even with
// touch-action: none and preventDefault on pointerdown. Claim the parallel
// touch events too, including a pen tap on a tool just before writing.
function keepPencilInput(e: TouchEvent) {
  if (!e.cancelable || !(e.target instanceof Element)) return
  const drawing = e.target.matches('.drawing-board')
  if (drawing && e.type === 'touchmove') return e.preventDefault()
  if (!drawing && !e.target.closest('[data-pen-tap]')) return
  const touches = Array.from(e.changedTouches)
  if (touches.length && touches.every((t) => 'touchType' in t && t.touchType === 'stylus'))
    e.preventDefault()
}
for (const type of ['touchstart', 'touchmove', 'touchend'] as const)
  pad.addEventListener(type, keepPencilInput, { passive: false })

// Android can omit the synthetic click immediately after a swipe on the
// canvas. Complete a pen/touch tap on release, ignoring its follow-up click.
// Mouse, keyboard and assistive activation keep the native button behavior.
function Button({
  activate,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { activate: () => void }) {
  const contact = useRef<number | undefined>(undefined)
  return (
    <button
      type="button"
      data-pen-tap=""
      {...props}
      onPointerDown={(e) => {
        contact.current =
          e.pointerType === 'touch' || e.pointerType === 'pen' ? e.pointerId : undefined
      }}
      onPointerUp={(e) => {
        if (props.disabled || e.pointerId !== contact.current || e.button !== 0 || !e.isPrimary)
          return
        const { left, top, right, bottom } = e.currentTarget.getBoundingClientRect()
        if (e.clientX >= left && e.clientX < right && e.clientY >= top && e.clientY < bottom)
          activate()
      }}
      onClick={(e) => {
        if (!e.detail || contact.current === undefined) activate()
      }}
    />
  )
}

function Tool({
  label,
  pressed,
  disabled,
  onClick,
  children,
}: {
  label: string
  pressed?: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Button
      aria-label={label}
      title={label}
      disabled={disabled}
      aria-pressed={pressed}
      activate={onClick}
    >
      {children}
    </Button>
  )
}

function Sheet({
  label,
  close,
  children,
}: {
  label: string
  close: () => void
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])
  return (
    <dialog
      ref={dialog}
      aria-label={label}
      onCancel={close}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div>{children}</div>
    </dialog>
  )
}

const primary = tools.filter(
  ({ id }) => id === 'select' || id === 'pen' || id === 'highlighter' || id === 'eraser',
)
const extra = tools.filter((t) => !primary.includes(t))

function PadControls({
  tool,
  choose,
  importing,
  insertImage,
  plotOpen,
  togglePlot,
  plotForm,
  palette,
  setPalette,
  thickness,
  sizing,
  setSizing,
  color,
  dark,
  highlighting,
  paletteColors,
  setColor,
  items,
  canUndo,
  canRedo,
  history,
  zoom,
  scale,
  fit,
  selectionCount,
  active,
  editSelected,
  removeSelected,
  touch,
  toggleTouch,
  navigationHint,
  typing,
  finish,
  hint,
}: CanvasControls) {
  const actions = useContext(ActionBar)
  const [more, setMore] = useState(false)
  const Other = extra.find((t) => t.id === tool)?.icon ?? Ellipsis
  const instrument = ({ id, label, icon: Icon }: (typeof tools)[number]) => (
    <Tool
      key={id}
      label={label}
      pressed={tool === id}
      onClick={() => {
        choose(id)
        setMore(false)
      }}
    >
      <Icon size={id === 'line' ? 19 : 22} />
    </Tool>
  )
  const { paused, closing, switching, viewLocked } = connection
  const busy = importing || paused || closing || switching
  const percent = Math.round(scale * 100) + '%'
  if (connection.ended) return null
  return (
    <>
      {more && <div className="dismiss-tools" onPointerDown={() => setMore(false)} />}
      <div className="bar" role="toolbar" aria-label="Drawing tools" inert={busy}>
        {primary.map(instrument)}
        <div className={'extra-tools' + (more ? ' expanded' : '')}>
          {extra.map(instrument)}
          <Tool
            label="Insert image"
            onClick={() => {
              setMore(false)
              insertImage()
            }}
          >
            <ImagePlus size={22} />
          </Tool>
          <Tool
            label="Plot function"
            pressed={plotOpen}
            onClick={() => {
              setMore(false)
              togglePlot(true)
            }}
          >
            <ChartSpline size={23} />
          </Tool>
        </div>
        <span className="more-tools">
          <Tool
            label="More drawing tools"
            pressed={more || Other !== Ellipsis}
            onClick={() => {
              setMore(!more)
              setPalette(false)
              setSizing(false)
            }}
          >
            <Other size={22} />
          </Tool>
        </span>
        <hr />
        <Tool
          label={tool === 'eraser' ? 'Eraser size' : 'Stroke thickness'}
          pressed={sizing}
          disabled={!thickness}
          onClick={() => {
            setMore(false)
            setSizing(!sizing)
          }}
        >
          <ThicknessIcon />
        </Tool>
        {sizing && thickness && (
          <div className="width-pop">
            <Thickness {...thickness} />
          </div>
        )}
        <Tool
          label="Ink color"
          pressed={palette}
          disabled={selectionCount > 1}
          onClick={() => {
            setMore(false)
            setPalette(!palette)
          }}
        >
          <span
            className="swatch"
            style={{ backgroundColor: inkColor(color, dark, highlighting) }}
          />
        </Tool>
        {palette && (
          <div className="palette" role="group" aria-label="Colors">
            {paletteColors.map((c) => (
              <Tool key={c} label={'Use ' + c} pressed={c === color} onClick={() => setColor(c)}>
                <span
                  className="swatch"
                  data-ink={c}
                  style={{ backgroundColor: inkColor(c, dark, highlighting) }}
                >
                  {c === color && <Check size={16} />}
                </span>
              </Tool>
            ))}
          </div>
        )}
      </div>
      {actions &&
        createPortal(
          <div className="pad-actions" inert={busy}>
            <Tool label="Draw with finger" pressed={touch} onClick={toggleTouch}>
              <Hand size={21} />
            </Tool>
            <hr />
            <Tool label="Undo drawing" disabled={!canUndo} onClick={() => history(false)}>
              <Undo2 size={21} />
            </Tool>
            <Tool label="Redo drawing" disabled={!canRedo} onClick={() => history(true)}>
              <Redo2 size={21} />
            </Tool>
          </div>,
          actions,
        )}
      <div className="pad-zoom" inert={busy}>
        {viewLocked ? (
          <span>{percent}</span>
        ) : (
          <>
            <Tool label="Zoom canvas out" onClick={() => zoom(1 / 1.2)}>
              <Minus size={17} />
            </Tool>
            <Tool label="Actual size" onClick={() => zoom(1 / scale)}>
              {percent}
            </Tool>
            <Tool label="Zoom canvas in" onClick={() => zoom(1.2)}>
              <Plus size={17} />
            </Tool>
            <hr />
            <Tool label="Fit drawing" onClick={fit}>
              <Maximize size={18} />
            </Tool>
          </>
        )}
        <Tool
          label="Lock horizontal scrolling and zoom"
          pressed={viewLocked}
          onClick={() => connection.toggleViewLock()}
        >
          {viewLocked ? <Lock size={18} /> : <LockOpen size={18} />}
        </Tool>
      </div>
      {(selectionCount > 0 || typing) && (
        <div className="pad-selection">
          {typing ? (
            <Tool label="Finish text" onClick={finish}>
              <Check size={20} />
            </Tool>
          ) : (
            <>
              {(active?.type === 'plot' || active?.type === 'text') && (
                <Tool
                  label={active.type === 'text' ? 'Edit text' : 'Edit plot'}
                  onClick={editSelected}
                >
                  <PenLine size={20} />
                </Tool>
              )}
              <Tool label="Delete selection" onClick={removeSelected}>
                <Trash2 size={19} />
              </Tool>
            </>
          )}
        </div>
      )}
      {!items.length && !typing && !plotOpen && (
        <div className="empty">
          {tool === 'text'
            ? 'Tap to place text'
            : isSelector(tool)
              ? 'Select a drawing tool'
              : touch
                ? 'Draw with a finger or pen'
                : 'Write with your pen'}
          <small>{navigationHint}</small>
        </div>
      )}
      {hint && (
        <div className="hint" role="status">
          {hint}
        </div>
      )}
      {plotOpen && (
        <Sheet label="Plot function" close={() => togglePlot(false)}>
          <div className="plot-title">
            <strong>Plot function</strong>
            <Tool label="Close" onClick={() => togglePlot(false)}>
              <X size={19} />
            </Tool>
          </div>
          {plotForm}
        </Sheet>
      )}
    </>
  )
}

function Board({ drawing }: { drawing: TabletDrawing }) {
  const { connected, pending, ended, closing, paused, switching, picking, choices, issue } =
    connection
  const [error, setError] = useState('')
  const [writing, setWriting] = useState(false)
  const [bar, setBar] = useState<HTMLDivElement | null>(null)
  const expanded = fullscreen?.active()
  function screenError() {
    setError('The browser blocked the full screen request.')
  }
  useEffect(() => {
    if (fullscreen?.change !== 'webkitfullscreenchange') return
    document.addEventListener('webkitfullscreenerror', screenError)
    return () => document.removeEventListener('webkitfullscreenerror', screenError)
  }, [])
  async function toggleFullscreen() {
    if (!fullscreen) return
    setError('')
    try {
      if (fullscreen.active()) await fullscreen.exit()
      else await fullscreen.enter()
    } catch {
      screenError()
    }
  }
  async function download() {
    try {
      const file = document.createElement('a')
      file.href = previewOf(drawing.items, await picturesFor(drawing.items), 'paper')
      file.download =
        'Rillo ' + connection.label + (file.href.startsWith('data:image/webp') ? '.webp' : '.png')
      file.click()
    } catch (e) {
      setError(errorMessage(e))
    }
  }
  const title = drawing.items.find((item) => item.type === 'text')?.text.split('\n')[0]
  const status = !connected
    ? 'Reconnecting' + (pending ? ' · ' + pending + ' waiting' : '…')
    : pending
      ? 'Saving…'
      : paused || switching
        ? 'Updating canvas…'
        : drawing.items.length
          ? 'Saved to computer'
          : 'Connected'
  return (
    <>
      <header>
        <Button
          aria-label="Choose canvas note"
          aria-expanded={picking}
          disabled={!connected || closing || paused || switching}
          activate={() => (picking ? connection.dismiss() : connection.list())}
        >
          <Layers size={19} />
          <strong>{connection.label}</strong>
          {title && <em>{title}</em>}
          <ChevronDown size={16} />
        </Button>
        {!ended && !connected && pending > 0 ? (
          <button
            className="export"
            title="Save a picture"
            aria-label="Save a picture"
            onClick={download}
          >
            <Download size={17} />
            <span role="status" className="offline">
              {status}
            </span>
          </button>
        ) : (
          <span
            role="status"
            className={
              connected ? (pending || paused || switching ? 'saving' : 'saved') : 'offline'
            }
          >
            {connected ? <i /> : <WifiOff size={16} />}
            {ended ? 'Disconnected' : status}
          </span>
        )}
        <div className="header-actions">
          <div ref={setBar} />
          {fullscreen && !ended && (
            <Tool
              label={expanded ? 'Exit full screen' : 'Enter full screen'}
              onClick={toggleFullscreen}
            >
              {expanded ? <Minimize2 size={20} /> : <Maximize2 size={20} />}
            </Tool>
          )}
        </div>
      </header>
      <ActionBar value={bar}>
        <CanvasBoard
          visible
          viewLocked={connection.viewLocked}
          start={drawing.items}
          controls={PadControls}
          live={{
            drawing,
            paused: !!ended || closing || paused || switching || picking,
            tablet: connection.tools,
            settings: (tools) => connection.setTools(tools),
            writing: (active) => {
              connection.writing(active)
              setWriting(active)
            },
            edit: (edit) => {
              connection.edit(edit)
              return connection.drawing!.scene
            },
          }}
        />
      </ActionBar>
      {picking && (
        <div
          className="picker-shade"
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) connection.dismiss()
          }}
        >
          <section className="pad-picker" role="dialog" aria-label="Canvas notes">
            <CanvasList
              list={choices}
              load={(offset) => connection.list(offset)}
              choose={(key) => {
                if (choices?.choices.some((c) => c.key === key && c.active)) connection.dismiss()
                else connection.choose(key)
              }}
            />
            <button
              className="end"
              disabled={!!pending || writing || closing || paused || !connected}
              onClick={() => connection.done()}
            >
              End session
            </button>
          </section>
        </div>
      )}
      {ended && (
        <div className="recover">
          <h1>{ended}</h1>
          <p>
            {pending} {pending === 1 ? 'edit is' : 'edits are'} still on this tablet. Save a picture
            before closing the tab.
          </p>
          <button onClick={download}>
            <Download size={18} />
            Save a picture
          </button>
          <button onClick={() => connection.discard()}>Discard unsaved edits</button>
        </div>
      )}

      {(error || issue) && (
        <button
          role="alert"
          className="pad-issue"
          onClick={() => {
            connection.dismiss()
            setError('')
          }}
        >
          {error || issue}
          <X size={16} />
        </button>
      )}
    </>
  )
}

function App() {
  const [, refresh] = useReducer((n) => n + 1, 0)
  useEffect(() => {
    connection.start(refresh)
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && connection.picking) connection.dismiss()
    })
  }, [])
  const { drawing, code, ended, connected } = connection
  useEffect(() => {
    if (!fullscreen) return
    // The browser can leave full screen independently (Escape or a swipe).
    document.addEventListener(fullscreen.change, refresh)
    return () => document.removeEventListener(fullscreen.change, refresh)
  }, [])
  const expanded = fullscreen?.active()
  useEffect(() => {
    if (ended && expanded) void fullscreen?.exit().catch(() => {})
  }, [ended, expanded])
  if (drawing) return <Board key={connection.version} drawing={drawing} />
  return (
    <div className="pair" role="status">
      {ended ? <CircleCheck size={36} /> : <Monitor size={36} />}
      <h1>
        {ended || (code && connected ? 'Check the code on your computer' : 'Connecting to Rillo…')}
      </h1>
      {!ended &&
        (code && connected ? (
          <>
            <strong>
              {code.slice(0, 3)} {code.slice(3)}
            </strong>
            <p>If both codes match, choose Allow on your computer.</p>
          </>
        ) : (
          <p>Keep this tab open and both devices on the same network.</p>
        ))}
      {ended === 'Session ended.' && <p>You can close this tab.</p>}
    </div>
  )
}

createRoot(pad).render(<App />)
