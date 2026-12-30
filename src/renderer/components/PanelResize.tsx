import { useRef, useState } from 'react'
import { clamp, defaultPanelWidth } from '../../shared/model'
import { cx } from './interactions'

// Move only the guide during a drag. Paginating a long EPUB or rasterizing a
// zoomed PDF on every pointer event would make the divider lag behind the mouse.
export function PanelResize({
  label,
  edge,
  width,
  min,
  max,
  onResize,
}: {
  label: string
  edge: 'left' | 'right'
  width: number
  min: number
  max: number
  onResize: (width: number) => void
}) {
  const [drag, setDrag] = useState<number>()
  const start = useRef(0)
  const direction = edge === 'right' ? 1 : -1
  const resize = (x: number) => {
    const next = Math.round(width + direction * (x - start.current))
    // Snap the right sidebar to the window edge even when grabbed off center.
    if (edge === 'left' && (x <= 8 || next >= max - 8)) return max
    return clamp(next, min, max)
  }
  return (
    <div
      className={cx(
        'panel-handle',
        edge,
        edge === 'left' && width === max && 'full',
        drag !== undefined && 'resizing',
      )}
      role="separator"
      aria-label={label}
      tabIndex={0}
      aria-orientation="vertical"
      aria-valuenow={drag ?? width}
      aria-valuemin={min}
      aria-valuemax={max}
      style={{
        transform:
          drag === undefined ? undefined : 'translateX(' + direction * (drag - width) + 'px)',
      }}
      onPointerDown={(e) => {
        if (e.button !== 0 || !e.isPrimary) return
        start.current = e.clientX
        e.currentTarget.setPointerCapture(e.pointerId)
        setDrag(width)
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) setDrag(resize(e.clientX))
      }}
      onLostPointerCapture={() => setDrag(undefined)}
      onPointerUp={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
        setDrag(undefined)
        const next = resize(e.clientX)
        if (next !== width && e.clientX !== start.current) onResize(next)
      }}
      onDoubleClick={() => onResize(defaultPanelWidth)}
      onKeyDown={(e) => {
        if (e.key === 'Home') onResize(min)
        else if (e.key === 'End') onResize(max)
        else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft')
          onResize(clamp(width + direction * (e.key === 'ArrowRight' ? 20 : -20), min, max))
        else return
        e.preventDefault()
        e.stopPropagation()
      }}
    />
  )
}
