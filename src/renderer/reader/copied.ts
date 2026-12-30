import type { Citation, TextSources } from '../../shared/model'
import { sourceLimits } from '../../shared/bookContext'

// Keep provenance local to this reader. The system clipboard still contains
// just the selected text or PNG. Browsers can re-encode PNGs between events.
type Selection = string | HTMLImageElement | HTMLCanvasElement
type Copy = {
  book: string
  value: string
  sources: Citation[]
  markdown?: { text: string; ranges: TextSources; linewise: boolean }
}
let last: Copy | undefined

function key(selection: Selection) {
  if (typeof selection === 'string') return selection.replaceAll('\r\n', '\n').trim()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 32
  canvas.getContext('2d')!.drawImage(selection, 0, 0, 32, 32)
  const width = selection instanceof HTMLImageElement ? selection.naturalWidth : selection.width
  const height = selection instanceof HTMLImageElement ? selection.naturalHeight : selection.height
  return [width, height, canvas.toDataURL()].join('/')
}

export function rememberCopy(book: string, selection: Selection, sources: Citation[]) {
  last = sources.length
    ? { book, value: key(selection), sources: sourceLimits(sources) }
    : undefined
}

// A rendered selection may have no unique Markdown position. In that case
// keep the whole note's limits, without guessing at offsets in the paste.
export function markdownCopy(
  book: string,
  text: string,
  origins: TextSources,
  from?: number,
  linewise = false,
): Copy {
  let markdown: Copy['markdown']
  if (from !== undefined) {
    const to = from + text.length
    const ranges = origins
      .filter((r) => r.end > from && r.start < to)
      .map((r) => ({
        start: Math.max(from, r.start) - from,
        end: Math.min(to, r.end) - from,
        sources: sourceLimits(r.sources),
      }))
    markdown = { text, ranges, linewise }
  }
  const sources = sourceLimits((markdown?.ranges ?? origins).flatMap((r) => r.sources))
  return { book, value: key(text), sources, markdown }
}

export function rememberMarkdown(copy: Copy) {
  last = copy.sources.length ? copy : undefined
}

export function pastedSources(book: string, selection: Selection) {
  if (last?.book === book && last.value === key(selection)) return last.sources
}

export function pastedMarkdown(book: string, text: string, transfer = last) {
  if (transfer?.book !== book || transfer.value !== key(text) || !transfer.sources.length) return
  const copy = transfer.markdown
  // CodeMirror adds a newline when pasting a line copied without a selection.
  // A trimmed match alone is enough for the limits, but not for positions.
  const exact = copy && (text === copy.text || (copy.linewise && text === copy.text + '\n'))
  // Even identical pasted words can replace an earlier passage. When the
  // exact runs are unknown, apply the combined bounds to the insertion.
  const sources = transfer.sources
  const ranges = exact ? copy.ranges : [{ start: 0, end: text.length, sources }]
  return { sources, ranges }
}
