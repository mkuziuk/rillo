import { memo, useCallback, useLayoutEffect, useMemo, useState } from 'react'
import { Check, Copy, Maximize2 } from 'lucide-react'
import type { HTMLAttributes, ReactNode } from 'react'
import Markdown, { type ExtraProps } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import type { Root, RootContent, Text } from 'mdast'
import type { Citation } from '../../shared/model'
import { remarkTex } from '../../shared/tex'
import { pageReferences } from '../chat/context'
import { useApp } from '../state'
import { renderFormula } from './renderFormula'
import { cx, Tip, IconButton, Modal } from './UI'
import 'katex/dist/katex.min.css'
import './markdown.css'

function linkedText(text: Text): RootContent[] {
  const parts: RootContent[] = []
  let start = 0
  for (const { index, end, pages } of pageReferences(text.value)) {
    if (start < index) parts.push({ type: 'text', value: text.value.slice(start, index) })
    for (const { page, separator } of pages) {
      if (separator) parts.push({ type: 'text', value: separator })
      parts.push({
        type: 'link',
        url: '#rillo-page-' + page,
        children: [{ type: 'text', value: 'p. ' + page }],
      })
    }
    start = end
  }
  if (!start) return [text]
  if (start < text.value.length) parts.push({ type: 'text', value: text.value.slice(start) })
  return parts
}

// Only link prose. A page label in a code block or existing link stays literal.
function pageLinks() {
  return (root: Root) => {
    function visit(node: Root | RootContent) {
      if (!('children' in node) || node.type === 'link' || node.type === 'linkReference') return
      node.children = node.children.flatMap((item): RootContent[] => {
        if (item.type === 'text') return linkedText(item)
        visit(item)
        return [item]
      }) as typeof node.children
    }
    visit(root)
  }
}

function ExternalLink({ url, children }: { url: string; children: ReactNode }) {
  const { error } = useApp()
  return (
    <a
      href={url}
      title={url}
      onClick={(event) => {
        event.preventDefault()
        void window.rillo.openLink(url).catch(error)
      }}
    >
      {children}
    </a>
  )
}

type OnCopy = (text: string) => void

// Let KaTeX build its own DOM once instead of serializing it, parsing it back
// and reconciling every glyph through React.
export const Formula = memo(function Formula({ tex, display }: { tex: string; display: boolean }) {
  return (
    <span
      ref={(node) => {
        if (node) renderFormula(node, tex, display)
      }}
    />
  )
})

function DisplayEquation({ tex, onCopyText }: { tex: string; onCopyText?: OnCopy }) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const close = useCallback(() => {
    setOpen(false)
    setCopied(false)
  }, [])
  // A note is itself a dialog. During the first frame of the equation
  // dialog, Radix may still have the note registered as the top layer.
  // Escape should dismiss only the equation, including during that frame.
  useLayoutEffect(() => {
    if (!open) return
    const dismiss = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented) return
      e.preventDefault()
      e.stopPropagation()
      close()
    }
    window.addEventListener('keydown', dismiss, true)
    return () => window.removeEventListener('keydown', dismiss, true)
  }, [open, close])
  const { error } = useApp()
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(tex.trim())
      onCopyText?.(tex.trim())
      setCopied(true)
    } catch (e) {
      error(e)
    }
  }
  return (
    <span className="equation-block">
      <span
        onClick={(event) => {
          if (window.getSelection()?.isCollapsed && !event.currentTarget.closest('a')) setOpen(true)
        }}
      >
        <Formula tex={tex} display />
      </span>
      <IconButton label="Enlarge equation" className="small" onClick={() => setOpen(true)}>
        <Maximize2 size={13} />
      </IconButton>
      {open && (
        <Modal
          title="Equation"
          className="equation-view"
          onKeyDown={(e) => e.stopPropagation()}
          onClose={close}
          headingActions={
            <button type="button" className="text-btn" onClick={() => void copy()}>
              {copied ? <Check size={15} /> : <Copy size={15} />}
              {copied ? 'Copied' : 'Copy LaTeX'}
            </button>
          }
        >
          <div className="rich-text" tabIndex={0} role="region" aria-label="Enlarged equation">
            <Formula tex={tex} display />
          </div>
        </Modal>
      )}
    </span>
  )
}

function mathCode(preview: boolean, onCopyText?: OnCopy) {
  return function Code({ node, children, ...props }: ExtraProps & HTMLAttributes<HTMLElement>) {
    // Display math and math fences have a pre wrapper. Inline math does not.
    const block = node?.tagName === 'pre'
    const code = block ? node.children[0] : node
    if (code?.type === 'element') {
      const classes = code.properties.className
      const text = code.children[0]
      if (Array.isArray(classes) && classes.includes('language-math') && text?.type === 'text') {
        const display = !classes.includes('math-inline')
        return display && !preview ? (
          <DisplayEquation tex={text.value} onCopyText={onCopyText} />
        ) : (
          <Formula tex={text.value} display={display} />
        )
      }
    }
    const Tag = block ? 'pre' : 'code'
    return <Tag {...props}>{children}</Tag>
  }
}

// Keep completed answers stable during streaming and typing. A compact
// preview lives inside a button, so it must have no interactive children.
export const MarkdownView = memo(function MarkdownView({
  text,
  className,
  citations,
  go,
  preview = false,
  onCopyText,
}: {
  text: string
  className?: string
  citations?: Citation[]
  go?: (location: Citation) => void
  preview?: boolean
  onCopyText?: OnCopy
}) {
  const code = useMemo(() => mathCode(preview, onCopyText), [preview, onCopyText])
  return (
    <div
      className={cx('rich-text', className)}
      inert={preview}
      onCopy={() => {
        const selection = window.getSelection()?.toString()
        if (selection) onCopyText?.(selection)
      }}
    >
      <Markdown
        skipHtml
        remarkPlugins={
          go ? [remarkGfm, remarkMath, remarkTex, pageLinks] : [remarkGfm, remarkMath, remarkTex]
        }
        components={{
          pre: code,
          code,
          a: ({ children, href }) => {
            if (preview) return <>{children}</>
            if (href?.startsWith('#rillo-page-')) {
              const page = Number(href.slice(12))
              const location = citations?.find((c) => c.page === page)
              return location && go ? (
                <Tip label={'Open cited passage from page ' + page}>
                  <button
                    type="button"
                    className="page-link"
                    aria-label={'Go to cited page ' + page}
                    onClick={() => go(location)}
                  >
                    {children}
                  </button>
                </Tip>
              ) : (
                <span>[{children}]</span>
              )
            }
            return href && /^https?:\/\//i.test(href) ? (
              <ExternalLink url={href}>{children}</ExternalLink>
            ) : (
              <>{children}</>
            )
          },
          img: ({ alt }) => <span>{alt}</span>,
          table: ({ children }) => (
            <div className="answer-table">
              <table>{children}</table>
            </div>
          ),
          input: ({ checked }) =>
            preview ? (
              <span>{checked ? '☑' : '☐'}</span>
            ) : (
              <input type="checkbox" checked={!!checked} readOnly disabled />
            ),
        }}
      >
        {preview && text.length > 1500 ? text.slice(0, 1500) + '…' : text}
      </Markdown>
    </div>
  )
})
