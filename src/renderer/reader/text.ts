import { clamp, clean } from '../../shared/model'
import type { TextSpan } from '../../shared/model'
import { lowerBound, type Hit } from './viewer'

// Keep a search reference short and bounded to the pages the reader can share.
// In a PDF a line break is often a line of type, so include nearby lines too.
export function passageExcerpt(text: string, match: TextSpan, limit = text.length, fixed = false) {
  if (match.start < 0 || match.end > limit || match.end > text.length || match.start >= match.end)
    return
  const floor = Math.max(0, match.start - 620)
  const ceiling = Math.min(limit, match.end + 820, text.length)
  let start = match.start,
    end = match.end
  for (let n = 0; n < (fixed ? 3 : 1); n++) {
    if (start > floor) start = Math.max(floor, text.lastIndexOf('\n', start - 1 - (n ? 1 : 0)) + 1)
    if (end < ceiling) {
      const next = text.indexOf('\n', end + (n ? 1 : 0))
      end = next === -1 ? ceiling : Math.min(next, ceiling)
    }
  }
  // Avoid splitting a word when capping the size of an unusually long block.
  if (start > 0 && start === floor && !/\s/.test(text[start - 1])) {
    const next = text.slice(start, match.start).search(/\s/)
    if (next !== -1) start += next + 1
  }
  if (end === ceiling && end < text.length && end > match.end && !/\s/.test(text[end])) {
    const previous = text.slice(match.end, end).search(/\s\S*$/)
    if (previous !== -1) end = match.end + previous
  }
  const raw = text.slice(start, end).replaceAll('\ufffc', ' ')
  const excerpt = raw.trim()
  if (!excerpt) return
  const offset = start + (raw.length - raw.trimStart().length)
  return {
    text: excerpt,
    endOffset: end,
    match: { start: match.start - offset, end: match.end - offset },
  }
}

const block = new Set(
  'article section div header footer p blockquote h1 h2 h3 h4 h5 h6 hgroup figure figcaption li tr dl dt dd aside table pre address'.split(
    ' ',
  ),
)
type Run = TextSpan & { node: Text | HTMLElement | MathMLElement }
type DomPoint = { node: Node; offset: number }

// Offsets describe the book, never the temporary columns. Images take one
// position and paragraph separators take one, including on text-free pages.
export class TextIndex {
  readonly text: string
  readonly images: { offset: number; image: HTMLImageElement }[] = []
  private runs: Run[] = []
  private spans = new WeakMap<Node, TextSpan>()
  constructor(
    readonly root: HTMLElement,
    private readonly token?: { selector: string; text: (node: HTMLElement) => string },
  ) {
    const parts: string[] = []
    let length = 0
    const append = (value: string) => {
      if (!value) return
      parts.push(value)
      length += value.length
    }
    const visit = (node: Node) => {
      const start = length
      if (node instanceof Text) append(node.data)
      else if (token && node instanceof HTMLElement && node.matches(token.selector)) {
        // Treat all rendered representations of a formula as a single run.
        append(token.text(node))
      } else if (node instanceof HTMLImageElement) {
        this.images.push({ offset: start, image: node })
        append('\ufffc')
      } else if (node instanceof MathMLElement && node.localName === 'math') {
        const src = node.getAttribute('data-tex')
        const display = node.getAttribute('display') === 'block'
        append(
          src ? (display ? '\n$$' + src + '$$\n' : '$' + src + '$') : node.textContent || '\ufffc',
        )
      } else {
        for (let child = node.firstChild; child; child = child.nextSibling) visit(child)
        if (node instanceof HTMLTableCellElement && node.nextElementSibling) append('\t')
        if (
          node instanceof HTMLElement &&
          (node.localName === 'br' ||
            node.localName === 'hr' ||
            (block.has(node.localName) && !parts.at(-1)?.endsWith('\n')))
        )
          append('\n')
        this.spans.set(node, { start, end: length })
        return
      }
      const run = { node, start, end: length }
      this.spans.set(node, run)
      if (start !== length) this.runs.push(run)
    }
    visit(root)
    this.text = parts.join('')
  }
  private bounds(node: Node) {
    // Only the outer formula is indexed, even when it contains nested math.
    let span = this.spans.get(node)
    for (let parent = node.parentElement; !span && parent; parent = parent.parentElement)
      span = this.spans.get(parent)
    return span
  }
  start(node: Node) {
    return this.bounds(node)?.start ?? 0
  }
  end(node: Node) {
    return this.bounds(node)?.end ?? 0
  }
  at(node: Node, offset: number, end = false) {
    // A formula occupies one selectable run even if a drag starts at a single
    // rendered symbol inside it. Include the whole original expression.
    const element = node instanceof Element ? node : node.parentElement
    const token = this.token && element?.closest(this.token.selector)
    if (token) return end ? this.end(token) : this.start(token)
    if (element instanceof MathMLElement) {
      const math = element.closest('math')
      if (math) return end ? this.end(math) : this.start(math)
    }
    if (node instanceof Text) return this.start(node) + clamp(offset, 0, node.length)
    const child = node.childNodes[offset]
    return child ? this.start(child) : this.end(node)
  }
  span(range: Range) {
    return {
      start: this.at(range.startContainer, range.startOffset),
      end: this.at(range.endContainer, range.endOffset, true),
    }
  }
  private runAt(target: number) {
    return lowerBound(0, this.runs.length, (i) => this.runs[i].end <= target)
  }
  // Keep the original typeset expressions, but never clone a page of links,
  // duplicate its IDs or fetch a deferred illustration just to skim past it.
  openingLines(start: number, end: number) {
    const fragment = document.createDocumentFragment()
    end = Math.min(end, start + 512)
    let caption = ''
    for (let i = this.runAt(start); i < this.runs.length; i++) {
      const run = this.runs[i]
      if (run.start >= end) break
      if (run.node instanceof Text) continue
      fragment.append(this.text.slice(start, run.start))
      if (run.node instanceof MathMLElement) fragment.append(run.node.cloneNode(true))
      else if (run.node instanceof HTMLImageElement)
        caption ||= (run.node.alt || run.node.ariaLabel || 'Illustration').slice(0, 512)
      start = run.end
    }
    fragment.append(this.text.slice(start, end))
    for (const element of fragment.querySelectorAll('[id],[href],[tabindex]')) {
      element.removeAttribute('id')
      element.removeAttribute('href')
      element.removeAttribute('tabindex')
    }
    if (!fragment.textContent?.trim() && !fragment.childElementCount)
      fragment.replaceChildren(caption || 'No text on this page')
    return fragment
  }
  private locate(key: number, end = false): DomPoint {
    const target = end ? key - 1 : key
    let low = this.runAt(target)
    if (end && low > 0 && (!this.runs[low] || this.runs[low].start > target)) low--
    const run = this.runs[clamp(low, 0, this.runs.length - 1)]
    if (!run) return { node: this.root, offset: 0 }
    const { node, start } = run
    if (node instanceof Text) return { node, offset: clamp(key - start, 0, node.length) }
    const parent = node.parentNode!
    return {
      node: parent,
      offset: Array.prototype.indexOf.call(parent.childNodes, node) + (end ? 1 : 0),
    }
  }
  range(span: TextSpan) {
    const from = this.locate(span.start),
      to = this.locate(span.end, true)
    const range = document.createRange()
    range.setStart(from.node, from.offset)
    range.setEnd(to.node, to.offset)
    return range
  }
  rect(offset: number) {
    const index = this.visibleChar(offset)
    const point = this.locate(index)
    const owner = point.node instanceof Element ? point.node : point.node.parentElement
    // A horizontally scrolled cell can have a screen x coordinate on the
    // next page. Locate the enclosing viewport, independent of scrollLeft.
    const pan = owner?.closest('[data-pan]')
    if (pan) return pan.getBoundingClientRect()
    const range = document.createRange()
    range.setStart(point.node, point.offset)
    if (point.node instanceof Text) {
      range.setEnd(point.node, Math.min(point.node.length, point.offset + 1))
    } else if (point.node.childNodes[point.offset]) {
      range.setEnd(point.node, point.offset + 1)
    }
    return range.getClientRects()[0] ?? range.getBoundingClientRect()
  }
  visibleChar(index: number) {
    let at = clamp(index, 0, Math.max(this.text.length - 1, 0))
    while (at < this.text.length - 1 && /[\s\u200b\u2060\u00ad]/.test(this.text[at])) at++
    if (at === this.text.length - 1) while (at > 0 && /\s/.test(this.text[at])) at--
    return at
  }
}

// Normalize typography without losing the original UTF-16 offsets needed by
// Range, annotations and citations. Only changed runs need an entry in the map.
function searchable(text: string, joinHyphens: boolean) {
  type Edit = { start: number; end: number; from: number; to: number }
  const edits: Edit[] = []
  let delta = 0
  const transform = joinHyphens
    ? /(?<=\p{L})[-‐\u00ad][ \t]*\r?\n[ \t]*(?=\p{Ll})|[\u200b\u2060\u00ad]+|[\ufb00-\ufb06]|\p{L}\p{M}+/gu
    : /[\u200b\u2060\u00ad]+|[\ufb00-\ufb06]|\p{L}\p{M}+/gu
  const value = text
    .replace(transform, (s: string, i: number) => {
      const replacement = /[\n\u200b\u2060\u00ad]/.test(s) ? '' : s.normalize('NFKC')
      if (s !== replacement) {
        const start = i + delta
        edits.push({ start, end: start + replacement.length, from: i, to: i + s.length })
        delta += replacement.length - s.length
      }
      return replacement
    })
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐‑]/g, '-')
  function offset(pos: number, end = false) {
    const low = lowerBound(0, edits.length, (i) =>
      end ? edits[i].start < pos : edits[i].start <= pos,
    )
    const last = edits[low - 1]
    if (!last) return pos
    if (pos < last.end) return end ? last.to : last.from
    return pos - last.end + last.to
  }
  return { value, offset }
}

export function* findInText(text: string, query: string) {
  const needle = clean(query)
  if (!needle || needle.length > 512) return
  const normalized = searchable(needle, false).value
  if (!normalized) return
  const folded = searchable(text, !normalized.includes('-'))
  const escaped = normalized
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .split(' ')
    .join('\\s+')
  const pattern = new RegExp(escaped, 'giu')
  for (const item of folded.value.matchAll(pattern)) {
    const start = folded.offset(item.index!),
      end = folded.offset(item.index! + item[0].length, true)
    // Measure the excerpt before collapsing whitespace. Its last word
    // can move to another page even if the match itself stays put.
    const suffix = text.slice(end, end + 88).replace(/[\s\ufffc]+$/u, '')
    yield {
      span: { start, end },
      endOffset: end + suffix.length,
      before: text
        .slice(Math.max(start - 58, 0), start)
        .replace(/[\s\ufffc]+/g, ' ')
        .trimStart(),
      match: text.slice(start, end),
      after: suffix.replace(/[\s\ufffc]+/g, ' '),
    } satisfies Omit<Hit, 'page' | 'offset'>
  }
}

/** A note needs a stable, unambiguous anchor. A failed match must never
 * silently become a page note or select the wrong repeated heading. */
export function noteMatch(text: string, quote: string, occurrence?: number) {
  const matches = findInText(text, quote)
  let hit = matches.next()
  for (let i = 1; i < (occurrence ?? 1) && !hit.done; i++) hit = matches.next()
  if (hit.done)
    throw new Error(
      'That text was not found on this page. Check the exact heading or use the reader’s selection.',
    )
  if (!occurrence && !matches.next().done)
    throw new Error('That text occurs more than once. Specify occurrence or use a longer quote.')
  return hit.value
}

export function addHighlight(name: string, ranges: Range[]) {
  if (!('highlights' in CSS)) return
  if (!ranges.length) {
    CSS.highlights.delete(name)
    return
  }
  const highlight = new Highlight()
  for (const range of ranges) highlight.add(range)
  CSS.highlights.set(name, highlight)
}
