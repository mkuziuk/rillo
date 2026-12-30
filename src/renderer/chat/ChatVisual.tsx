import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { Check, Copy, Maximize2, RefreshCcw } from 'lucide-react'
import { visualHeight, type ChatVisual as Visual, type VisualLayout } from '../../shared/model'
import { IconButton, Modal } from '../components/UI'
import { VisualFrame } from '../components/VisualFrame'
import { AddToCanvas, type VisualTargets } from './AddToCanvas'
import { useApp } from '../state'
import './visual.css'

export function visualLayout(): VisualLayout {
  const log = document.querySelector<HTMLElement>('.chat-messages')
  const style = getComputedStyle(log ?? document.documentElement)
  // The frame extends 4px into each chat margin for focus rings and shadows.
  const width = log?.clientWidth
    ? log.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) + 8
    : 326
  return {
    width: Math.max(240, Math.round(width)),
    fontSize: parseFloat(style.getPropertyValue('--chat-font-size')) || 14,
    dark: style.colorScheme === 'dark',
  }
}

export const ChatVisual = memo(function ChatVisual({
  visual,
  reply,
  targets,
}: {
  visual: Visual
  reply: string
  targets: VisualTargets
}) {
  const {
    error,
    library: {
      settings: { chatFontSize },
    },
  } = useApp()
  const host = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const visibility = useRef<IntersectionObserver>(null)
  const [near, setNear] = useState(false)
  const [failed, setFailed] = useState(false)
  const [height, setHeight] = useState(visualHeight(visual.height))
  const [expanded, setExpanded] = useState<number>()
  const [copied, setCopied] = useState(false)
  const close = useCallback(() => {
    setExpanded(undefined)
    setCopied(false)
  }, [])

  useEffect(() => {
    const node = host.current!
    // Keep only nearby figures running in a long discussion. Disconnect on
    // first use so scrolling away never resets a control the reader changed.
    visibility.current = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), {
      root: node.closest('.chat-log'),
      rootMargin: '400px',
    })
    visibility.current.observe(node)
    return () => visibility.current?.disconnect()
  }, [])

  const layout = useCallback(() => ({ ...visualLayout(), fontSize: chatFontSize }), [chatFontSize])
  const action = <AddToCanvas targets={targets} reply={reply} visual={visual} close={close} />

  // Chromium's state-preserving move keeps the same document, canvas and
  // controls alive when entering and leaving the reader's standard dialog.
  const enlarge = useCallback((target: HTMLDivElement | null) => {
    const node = frame.current
    const inline = host.current
    if (!target || !node || !inline) return
    target.moveBefore(node, null)
    return () => {
      if (!inline.isConnected || !node.isConnected) return
      inline.moveBefore(node, null)
      // The frame retains focus on its own. Restore button focus after
      // removal, before another figure can open and close in the same frame.
      queueMicrotask(() => {
        if (document.activeElement === document.body)
          trigger.current?.focus({ preventScroll: true })
      })
    }
  }, [])
  const copy = () => {
    void navigator.clipboard
      .writeText(visual.html)
      .then(() => {
        setCopied(true)
        window.setTimeout(() => setCopied(false), 1600)
      })
      .catch(error)
  }
  return (
    <div className="chat-visual">
      <div className="visual-space" ref={host} style={{ height: failed ? undefined : height }}>
        {failed ? (
          <div className="visual-error">
            <span>Couldn’t load {visual.title}.</span>
            <button type="button" className="text-btn" onClick={() => setFailed(false)}>
              <RefreshCcw size={14} /> Retry
            </button>
          </div>
        ) : (
          near && (
            <VisualFrame
              visual={visual}
              frame={frame}
              layout={layout}
              onInteract={() => visibility.current?.disconnect()}
              onEscape={close}
              onError={() => {
                close()
                setFailed(true)
              }}
              onResize={(size, container) => {
                if (container === host.current) setHeight(size)
                // A resize queued just before close must not reopen the dialog.
                else setExpanded((current) => (current === undefined ? undefined : size))
              }}
            />
          )
        )}
      </div>
      {!failed && (
        <div className="visual-actions">
          {near && (
            <>
              {action}
              <IconButton
                ref={trigger}
                className="small"
                label="Enlarge visual"
                aria-description={visual.title}
                aria-haspopup="dialog"
                onClick={() => {
                  if (!frame.current) return
                  visibility.current?.disconnect()
                  setExpanded(height)
                }}
                side="left"
              >
                <Maximize2 size={14} />
              </IconButton>
            </>
          )}
        </div>
      )}
      {expanded && (
        <Modal
          title={visual.title}
          className="visual-dialog"
          onClose={close}
          headingActions={
            <div className="visual-actions">
              <button type="button" className="text-btn" onClick={copy}>
                {copied ? <Check size={15} /> : <Copy size={15} />}
                {copied ? 'Copied' : 'Copy HTML'}
              </button>
              {action}
            </div>
          }
        >
          <div className="visual-space" ref={enlarge} style={{ height: expanded }} />
        </Modal>
      )}
    </div>
  )
})
