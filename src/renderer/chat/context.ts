import type {
  BookLookup,
  BookTool,
  ChatOptions,
  Citation,
  Clip,
  Mark,
  Model,
  ToolResult,
} from '../../shared/model'
import { clean, isBookClip, maxPromptContents, maxToolText } from '../../shared/model'
import { labelMap, labelRange } from '../../shared/pageLabels'
import type { ReadingState, BookPages } from '../reader/viewer'

export const maxClips = 8

export function resolveOptions(models: Model[], preferred: ChatOptions) {
  const match = models.find((m) => m.id === preferred.model)
  const model = match ?? models.find((m) => m.default) ?? models[0]
  if (!model) return
  const effort = model.efforts.includes(preferred.effort) ? preferred.effort : model.defaultEffort
  // A new or unavailable model must never silently select a paid speed tier.
  const tier =
    model.speeds.find((s) => s.id === (match ? preferred.speed : 'default')) ?? model.speeds[0]
  return { model, tier, options: { model: model.id, effort, speed: tier.id } }
}

export function clipAt(clip: Clip, page: number): Clip {
  if (!isBookClip(clip) || page === clip.page) return clip
  const label =
    clip.kind === 'page' ? 'Page ' + page : clip.label.replace(/p\.\s*\d+/, 'p. ' + page)
  return { ...clip, page, label }
}

export function pageRange(value: string, pages: number, available: number, labels?: string[]) {
  if (labels) {
    const result = labelRange(value, labels, pages)
    if (!result.first || !result.last) return { problem: result.problem || 'Enter a page label.' }
    if (result.last < result.first) return { problem: 'Enter the labels in reading order.' }
    return pageNumbers(result.first, result.last, pages, available)
  }
  const pair = value.trim().match(/^(\d+)\s*(?:[-–—]\s*(\d+))?$/)
  if (!pair) return { problem: 'Enter a page or range, such as 3–5.' }
  const first = Number(pair[1]),
    last = Number(pair[2] || first)
  return pageNumbers(first, last, pages, available)
}
function pageNumbers(first: number, last: number, pages: number, available: number) {
  if (first <= 0 || last > pages || last < first)
    return { problem: 'Choose pages between 1 and ' + pages + '.' }
  if (last - first + 1 > available)
    return {
      problem: available
        ? 'You can add ' + available + ' more ' + (available === 1 ? 'page.' : 'pages.')
        : 'Remove a reference to add another.',
    }
  return { numbers: Array.from({ length: last - first + 1 }, (_, i) => first + i) }
}

export function contentsFor(reading: ReadingState, last: number, port: BookPages) {
  // Codex sees the first part automatically. The rest can only influence
  // a reply if it asks for the longer outline through book_contents.
  const prompt: Citation[] = []
  const extra: Citation[] = []
  const boundary = port.locationFor(last + 1).offset
  let text = labelMap(reading.pageLabels, last, (page) => prompt.push({ page }))
  for (const { page, offset, depth, label } of reading.chapters) {
    if (page < 1 || page > last) continue
    if (boundary !== undefined && offset !== undefined && offset >= boundary) continue
    const start = text.length + (text ? 1 : 0)
    if (start >= maxToolText) break
    const sources = start < maxPromptContents ? prompt : extra
    sources.push({ page, offset })
    const indent = '  '.repeat(Math.min(4, Math.max(0, depth ?? 0)))
    text += (text ? '\n' : '') + indent + page + ' · ' + clean(label)
  }
  return {
    text: text.slice(0, maxToolText),
    prompt: sourceLimits(prompt),
    extra: sourceLimits(extra),
  }
}

function sourceEnd(loc: Citation) {
  return Math.max((loc.offset ?? -1) + 1, loc.endOffset ?? 0, loc.span?.end ?? 0)
}

// The accessible part of the book is a prefix. A follow-up can depend on
// many previous turns, but it needs only the furthest fixed page and the
// furthest reflowable character. Never copy text, queries or images here.
export function sourceLimits(locations: Citation[]) {
  let page = 0
  let flow: Citation | undefined
  for (const loc of locations) {
    for (const box of loc.boxes ?? []) page = Math.max(page, box.page ?? loc.page)
    if (loc.offset === undefined) page = Math.max(page, loc.page)
    const endOffset = sourceEnd(loc)
    if (endOffset > (flow?.endOffset ?? 0)) flow = { page: loc.page, offset: loc.offset, endOffset }
  }
  const limits: Citation[] = page ? [{ page }] : []
  if (flow) limits.push(flow)
  return limits
}

export function clipSources(clip: Clip): Citation[] {
  return isBookClip(clip) ? [clip, ...(clip.sources ?? [])] : (clip.sources ?? [])
}

// Navigation can clamp a deleted fixed page to the last page. For access
// checks keep the original number, and remap only text with a stable offset.
export function accessiblePage(clip: Clip | Mark | Citation, port: BookPages, last: number) {
  const valid = (n: number) => Number.isSafeInteger(n) && n >= 1 && n <= last
  if (clip.boxes?.some((box) => !valid(box.page ?? clip.page))) return
  const end = sourceEnd(clip)
  if (end) {
    const boundary = port.locationFor(last + 1).offset
    if (boundary !== undefined && end > boundary) return
  }
  const page = clip.offset === undefined ? clip.page : port.pageFor(clip)
  if (valid(page)) return page
}

export function withinLimit(clip: Clip, port: BookPages, last: number) {
  return clipSources(clip).every((loc) => accessiblePage(loc, port, last) !== undefined)
}

// Bind only bracketed page references. The page prefix distinguishes a
// reference from years, note numbers, formulas and ordinary numeric lists.
const citationPattern =
  /\[(?:pp?|pages?)\.?\s*(\d{1,7}(?:\s*(?:[,;–—-]|and)\s*(?:(?:pp?|pages?)\.?\s*)?\d{1,7}){0,14})\s*\](?!\()/gi

export function* pageReferences(text: string) {
  for (const match of text.matchAll(citationPattern)) {
    const parts = match[1].split(/(\d+)/)
    const pages: { page: number; separator: string }[] = []
    for (let i = 1; i < parts.length; i += 2) {
      const separator = i === 1 ? '' : /[–—-]/.test(parts[i - 1]) ? '–' : ', '
      pages.push({ page: Number(parts[i]), separator })
    }
    yield { index: match.index, end: match.index + match[0].length, pages }
  }
}

/** Keep text offsets, so an old citation can survive a layout or font change. */
export function citationsFor(
  text: string,
  limit: number,
  anchors: Map<number, Citation>,
  port?: Pick<BookPages, 'locationFor'>,
) {
  const citations: Citation[] = []
  const seen = new Set<number>()
  for (const group of pageReferences(text)) {
    for (const { page } of group.pages) {
      if (page < 1 || page > limit || seen.has(page)) continue
      seen.add(page)
      const location = anchors.get(page) ?? port?.locationFor(page) ?? { page }
      citations.push({ ...location, page })
      if (seen.size >= 100) return citations
    }
  }
  return citations
}

type BookAccess = {
  port: BookPages
  last: number
  contents: string
  signal: AbortSignal
  images: boolean
  anchors: Map<number, Citation>
  record?: (entry: BookLookup) => void
}

export async function consultBook(tool: BookTool, ctx: BookAccess): Promise<ToolResult> {
  const { port, last, signal, anchors } = ctx
  signal.throwIfAborted()
  const check = (page: number) => Number.isSafeInteger(page) && page >= 1 && page <= last
  const outOfBounds = { text: 'This page is outside the accessible range.', error: true }
  const describe = (c: Clip) => {
    if (!anchors.has(c.page)) anchors.set(c.page, pageLocation(c))
    return (
      '[p. ' +
      c.page +
      '] ' +
      (c.chapter ? c.chapter + '\n' : '') +
      (c.text || 'No text layer on this page.')
    )
  }
  if (tool.name === 'book_contents') {
    ctx.record?.({ kind: 'contents', locations: [] })
    return { text: ctx.contents || 'This book has no table of contents.' }
  }
  if (tool.name === 'search_book') {
    const matches = await port.search(tool.query, { limit: 28, lastPage: last, signal })
    signal.throwIfAborted()
    const locations = new Map<number, Citation>()
    const lines = matches
      .filter((hit) => check(hit.page))
      .map((hit) => {
        const location: Citation = {
          page: hit.page,
          offset: hit.offset,
          span: hit.span,
          query: tool.query,
          endOffset: hit.offset === undefined ? undefined : hit.endOffset,
        }
        if (!anchors.has(hit.page)) anchors.set(hit.page, location)
        // Keep one jump to the first match, but cover every excerpt on this page.
        const first = locations.get(hit.page)
        if (!first) locations.set(hit.page, location)
        else if (location.endOffset !== undefined)
          first.endOffset = Math.max(first.endOffset ?? 0, location.endOffset)
        return '[p. ' + hit.page + '] ' + clean(hit.before + hit.match + hit.after)
      })
    ctx.record?.({ kind: 'search', query: tool.query, locations: [...locations.values()] })
    return {
      text:
        lines.join('\n') || 'No matches in the searchable text. Scans may need a visual lookup.',
    }
  }
  if (tool.name === 'view_page') {
    if (!ctx.images || !check(tool.page)) return outOfBounds
    if (tool.area) {
      const { image, boxes, endOffset } = await port.getArea(tool.page, tool.area)
      signal.throwIfAborted()
      const location = { ...port.locationFor(tool.page), boxes, endOffset }
      anchors.set(tool.page, location)
      ctx.record?.({ kind: 'visual', locations: [location] })
      return {
        text: '[p. ' + tool.page + '] Area preview. Coordinates refer to the full page.',
        image,
      }
    }
    const clip = await port.getPage(tool.page, true)
    signal.throwIfAborted()
    ctx.record?.({
      kind: clip.image ? 'visual' : 'text',
      locations: [pageLocation(clip)],
    })
    return {
      text: describe(clip) + (clip.image ? '' : '\nThis page has no illustrations.'),
      image: clip.image,
    }
  }
  const end = tool.last ?? tool.first
  if (!check(tool.first) || !check(end) || end < tool.first || end - tool.first > 4)
    return outOfBounds
  const result: string[] = []
  const locations: Citation[] = []
  for (let page = tool.first; page <= end; page++) {
    const clip = await port.getPage(page)
    signal.throwIfAborted()
    locations.push(pageLocation(clip))
    result.push(describe(clip).slice(0, Math.floor(25500 / (end - tool.first + 1))))
  }
  ctx.record?.({ kind: 'text', locations })
  return { text: result.join('\n\n') }
}

function pageLocation({ page, offset, endOffset }: Clip): Citation {
  return { page, offset, endOffset }
}
