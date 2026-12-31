import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { visualHeight, type ChatVisual, type VisualLayout } from '../../shared/model'
import { validFigureAction, type FigureAction } from '../../shared/figure'
import { useCurrent } from './interactions'

// Chat and canvas use the same single-use, opaque-origin document. Only
// listen to this instance, even when both copies of a visual are open.
export function VisualFrame({
  visual,
  frame,
  layout,
  state,
  autoFocus,
  ...events
}: {
  visual: ChatVisual
  frame: RefObject<HTMLIFrameElement | null>
  layout: () => VisualLayout
  state?: FigureAction[]
  onAction?: (action: FigureAction) => void
  autoFocus?: boolean
  onEscape: () => void
  onError: () => void
  onInteract?: () => void
  onResize?: (height: number, container: HTMLElement | null) => void
}) {
  const handlers = useCurrent(events)
  const appearance = useCurrent(layout)
  const [url, setURL] = useState('')
  const loaded = useRef('')
  useEffect(() => {
    let live = true
    void window.rillo.visualURL(visual.html, appearance.current(), state).then(
      (src) => {
        if (live) setURL(src)
      },
      () => {
        if (live) handlers.current.onError()
      },
    )
    return () => {
      live = false
    }
  }, [visual.html, state, appearance, handlers])

  const updateAppearance = useCallback(() => {
    const { dark, fontSize } = layout()
    frame.current?.contentWindow?.postMessage({ fontSize, dark }, '*')
  }, [frame, layout])
  useEffect(() => {
    if (!url) return
    updateAppearance()
    const theme = new MutationObserver(updateAppearance)
    theme.observe(document.documentElement, { attributeFilter: ['data-dark'] })
    const reader = frame.current?.closest('.reader')
    if (reader) theme.observe(reader, { attributeFilter: ['style'] })
    return () => theme.disconnect()
  }, [url, updateAppearance, frame])

  useLayoutEffect(() => {
    if (!url) return
    let update = 0
    let controls: MessagePort | undefined
    const timeout = window.setTimeout(() => handlers.current.onError(), 8000)
    const receive = (event: MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow || event.origin !== 'null')
        return
      const { type, height } = event.data ?? {}
      if (type === 'interaction') handlers.current.onInteract?.()
      if (type === 'figure-controls' && handlers.current.onAction && !controls && event.ports[0]) {
        controls = event.ports[0]
        controls.onmessage = ({ data }) => {
          if (validFigureAction(data)) handlers.current.onAction?.(data)
        }
      }
      if (type === 'escape') {
        cancelAnimationFrame(update)
        handlers.current.onEscape()
        return
      }
      if (type !== 'resize' || !Number.isSafeInteger(height) || height < 0) return
      window.clearTimeout(timeout)
      if (!height || !handlers.current.onResize) return
      const container = frame.current.parentElement
      cancelAnimationFrame(update)
      update = requestAnimationFrame(() =>
        handlers.current.onResize?.(visualHeight(height), container),
      )
    }
    window.addEventListener('message', receive)
    return () => {
      controls?.close()
      window.clearTimeout(timeout)
      cancelAnimationFrame(update)
      window.removeEventListener('message', receive)
    }
  }, [url, frame, handlers])

  return url ? (
    <iframe
      title={visual.title}
      ref={frame}
      src={url}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      onLoad={() => {
        // Chromium replaces a frame with an error page if CSP blocks a
        // scripted navigation. Retrying needs a fresh, single-use URL.
        if (loaded.current === url) return handlers.current.onError()
        loaded.current = url
        updateAppearance()
        if (autoFocus) frame.current?.focus({ preventScroll: true })
      }}
    />
  ) : null
}
