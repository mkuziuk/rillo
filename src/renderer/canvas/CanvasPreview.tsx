import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { maxCanvasDescription, type CanvasItem, type CanvasNote } from '../../shared/canvas'
import type { Mark, Paper } from '../../shared/model'

function needsPaper(canvas: CanvasNote, paper: Paper) {
  if (canvas.figurePaper !== undefined) return !!canvas.figurePaper && canvas.figurePaper !== paper
  // Older notes only identified figures in the item list, which can be truncated.
  return (
    typeof canvas.description === 'string' &&
    (canvas.description.includes(' interactive visual') ||
      canvas.description.length === maxCanvasDescription)
  )
}

// Share a capture between a highlight, its read view and the editor. Scope
// the cache to this book and paper, and never retain a whole list of drawings.
export function createPaperDrawings(paper: Paper) {
  const recent = new Map<Mark, { items: Promise<CanvasItem[]>; preview?: string }>()
  let queue = Promise.resolve()
  function drawing(mark: Mark) {
    let entry = recent.get(mark)
    if (!entry) {
      entry = { items: import('./document').then((m) => m.drawingOnPaper(mark, paper)) }
      if (recent.size === 3) recent.delete(recent.keys().next().value!)
      recent.set(mark, entry)
    }
    return entry
  }
  return {
    paper,
    read(mark: Mark) {
      return mark.canvas && needsPaper(mark.canvas, paper)
        ? drawing(mark).items
        : import('./document').then((m) => m.readCanvas(mark))
    },
    cached: (mark: Mark) => recent.get(mark)?.preview,
    // Only one visible thumbnail at a time may start a sandboxed renderer.
    preview(mark: Mark, visible: () => boolean, show: (src: string) => void) {
      queue = queue
        .then(async () => {
          if (!visible()) return
          const entry = drawing(mark)
          const items = await entry.items
          if (!visible()) return
          if (!entry.preview) {
            const { picturesFor, previewOf } = await import('./document')
            const refreshed = items.some(
              (item) => item.type === 'image' && item.visual?.paper === paper,
            )
            entry.preview = refreshed
              ? previewOf(items, await picturesFor(items), paper)
              : mark.canvas!.preview
          }
          if (visible()) show(entry.preview)
        })
        .catch(() => {
          // The saved preview stays readable if the underlying drawing is unavailable.
          recent.delete(mark)
          if (visible()) show(mark.canvas!.preview)
        })
    },
  }
}

export const PaperDrawings = createContext(createPaperDrawings('paper'))

export function CanvasPreview({ mark, alt }: { mark: Mark; alt?: string }) {
  const drawings = useContext(PaperDrawings)
  const canvas = mark.canvas!
  const label = alt ?? canvas.label
  if (!needsPaper(canvas, drawings.paper))
    return <img alt={label} src={canvas.preview} loading="lazy" />
  return <VisibleFigure key={canvas.key + drawings.paper} mark={mark} alt={label} />
}

function VisibleFigure({ mark, alt }: { mark: Mark; alt: string }) {
  const drawings = useContext(PaperDrawings)
  const image = useRef<HTMLImageElement>(null)
  const [src, setSrc] = useState(() => drawings.cached(mark))
  useEffect(() => {
    if (src) return
    let visible = false
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      if (visible) drawings.preview(mark, () => visible, setSrc)
    })
    observer.observe(image.current!)
    return () => {
      visible = false
      observer.disconnect()
    }
  }, [mark, drawings, src])
  return (
    <img ref={image} alt={alt} src={src ?? mark.canvas!.preview} loading="lazy" aria-busy={!src} />
  )
}
