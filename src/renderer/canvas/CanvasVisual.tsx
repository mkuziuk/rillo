import { useCallback, useRef, useState, type CSSProperties } from 'react'
import { Check, ChevronDown, Play } from 'lucide-react'
import { canvasVisualLayout } from '../../shared/canvas'
import type { FigureAction } from '../../shared/figure'
import { Menu, MenuItem } from '../components/UI'
import { VisualFrame } from '../components/VisualFrame'
import type { VisualControls } from './CanvasBoard'

const initialState: FigureAction[] = []

// Keep a single interactive document on the desktop, anchored to its
// drawing. At small zoom levels give its controls room to stay usable.
function LiveFigure({
  item,
  view,
  play,
  fail,
  record,
  paper,
}: Pick<VisualControls, 'view' | 'play' | 'fail' | 'paper' | 'record'> & {
  item: VisualControls['choices'][number]
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [height, setHeight] = useState(item.visual.height)
  const layout = useCallback(() => canvasVisualLayout(paper), [paper])
  const style = {
    '--figure-x': Math.round(view.x + (item.x + item.width / 2) * view.zoom) + 'px',
    '--figure-y': Math.round(view.y + (item.y + item.height / 2) * view.zoom) + 'px',
    '--figure-width': Math.round(item.width * view.zoom) + 'px',
    '--figure-height': height + 'px',
  } as CSSProperties
  return (
    <div className="canvas-live" style={style}>
      <VisualFrame
        visual={item.visual}
        frame={frame}
        layout={layout}
        state={item.visual.state ?? initialState}
        onAction={record}
        onEscape={() => play()}
        onResize={setHeight}
        onError={fail}
        autoFocus
      />
    </div>
  )
}

export function CanvasVisual(props: VisualControls) {
  const { choices, playing, play } = props
  if (playing)
    return (
      <>
        <LiveFigure {...props} item={playing} />
        <button
          type="button"
          className="canvas-strip canvas-interact text-btn"
          onClick={() => play()}
        >
          <Check size={15} /> Done
        </button>
      </>
    )
  const multiple = choices.length > 1
  const button = (
    <button
      type="button"
      className="canvas-strip canvas-interact text-btn"
      aria-description={multiple ? undefined : choices[0].visual.title}
      onClick={multiple ? undefined : () => play(choices[0])}
    >
      <Play size={12} fill="currentColor" /> Interact
      {multiple && <ChevronDown size={13} />}
    </button>
  )
  if (!multiple) return button
  return (
    <Menu
      trigger={button}
      side="top"
      align="center"
      label="Choose a visual"
      className="canvas-visual-menu"
    >
      {choices.map((item, index) => (
        <MenuItem key={index} onClick={() => play(item)}>
          {index + 1}. {item.visual.title}
        </MenuItem>
      ))}
    </Menu>
  )
}
