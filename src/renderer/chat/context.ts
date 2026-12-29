import type {
  BookLookup,
  BookTool,
  ChatOptions,
  Citation,
  Clip,
  Mark,
  Message,
  Model,
  SourceEnd,
  ToolResult,
} from '../../shared/model'
import {
  clean,
  extendsPastLimit,
  isBookClip,
  replySource,
  sourceEnd,
  sourcePastLimit,
} from '../../shared/model'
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

export function contentsFor(reading: ReadingState, last: number) {
  const labels = labelMap(reading.pageLabels, last)
  const chapters = reading.chapters.filter((c) => c.page <= last)
  const outline = chapters
    .map(
      ({ page, label, depth }) =>
        '  '.repeat(Math.min(4, Math.max(0, depth ?? 0))) + page + ' · ' + clean(label),
    )
    .join('\n')
  return {
    text: [labels, outline].filter(Boolean).join('\n'),
    source: sourceEnd(labels ? [...chapters, { page: last }] : chapters),
  }
}

// A deliberately quoted reply is not a book anchor. Its sources still
// matter if the quote is copied into a note or included in later history.
export function withReplySource(clip: Clip, messages: Message[]): Clip {
  const { reply } = clip
  if (!reply || clip.endPage || clip.endOffset) return clip
  const i = messages.findIndex((m) => m.id === reply.id && m.role === 'assistant')
  if (i < 0) return clip
  const question = messages[i - 1]
  return {
    ...clip,
    ...replySource(question?.role === 'user' ? question.clips : undefined, messages[i]),
  }
}

// A pinned page can become several pages after a change of type size. A
// PDF selection can also span two pages. Check its far end as well as its start.
export function withinLimit(clip: Clip, port: BookPages, last: number) {
  return !isBookClip(clip) || accessiblePage(clip, port, last) !== undefined
}

export function accessiblePage(
  clip: Clip | Mark | Citation,
  port: BookPages,
  last: number,
  preventSpoilers = true,
) {
  const page = port.pageFor(clip)
  if (!Number.isSafeInteger(page) || page < 1 || page > last) return
  if (
    extendsPastLimit(
      clip,
      last,
      () => port.locationFor(last + 1).offset,
      (loc) => port.pageFor(loc) > last,
      preventSpoilers,
    )
  )
    return
  return page
}

export function priorTurns(
  messages: Message[],
  port: BookPages,
  last: number,
  currentEdit?: string,
  preventSpoilers = true,
) {
  const history: (Pick<Message, 'role' | 'text'> & { saved?: string[] })[] = []
  const sources: SourceEnd[] = []
  // Undo can remove a page mentioned in this conversation. With Full access
  // and spoilers allowed, retain the reply without granting a live page lookup.
  const hidden = (loc: Citation) => accessiblePage(loc, port, last) === undefined
  const boundary = () => port.locationFor(last + 1).offset
  let skipAnswer = false
  for (const message of messages.slice(-20)) {
    if (message.interrupted) continue
    if (message.role === 'user') {
      skipAnswer = preventSpoilers && !!message.readAt && port.pageFor(message.readAt) > last
      if (skipAnswer) continue
    } else if (
      preventSpoilers &&
      (skipAnswer ||
        message.citations?.some(hidden) ||
        (message.contextSource && sourcePastLimit(message.contextSource, last, boundary)) ||
        message.lookups?.some((entry) => entry.locations.some(hidden)))
    )
      continue
    const shared: Clip[] = []
    const refs = message.clips?.flatMap((ref) => {
      const clip = withReplySource(ref, messages)
      if (
        preventSpoilers &&
        (!withinLimit(clip, port, last) || (clip.reply && sourcePastLimit(clip, last, boundary)))
      ) {
        skipAnswer = true
        return []
      }
      if (clip.kind === 'file')
        return ['[Attachment: ' + clip.label + '] ' + clip.text.slice(0, 1200)]
      shared.push(clip)
      if (clip.kind === 'reply') return ['[Quoted Codex reply] ' + clip.text.slice(0, 1200)]
      return ['[p. ' + port.pageFor(clip) + '] ' + (clip.text || clip.label).slice(0, 1200)]
    })
    const saved: string[] = []
    if (message.role === 'assistant') {
      if (message.revisionId) saved.push('Separate revision saved to the shelf')
      if (message.bookEditId)
        saved.push(
          message.bookEditId === currentEdit
            ? 'Open book updated in place'
            : 'An earlier in-place edit was saved and has since been replaced or undone',
        )
      if (message.noteIds?.length) saved.push('Note saved in Rillo')
    }
    sources.push(replySource(shared, message))
    history.push({
      ...(saved.length ? { saved } : {}),
      role: message.role,
      text: [
        message.text,
        ...(message.visuals?.map((visual) => '[Visual: ' + visual.title + ']') ?? []),
        ...(refs ?? []),
      ]
        .join('\n')
        .slice(0, 4000),
    })
  }
  // A clarification can use the solution from an earlier question. Carry
  // only the ranges of the messages and excerpts actually sent this turn.
  return { history: history.slice(-18), source: sourceEnd(sources.slice(-18)) }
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
  // Keep the first navigation target and the farthest excerpt seen there.
  const remember = (location: Citation) => {
    const { page, endOffset } = location
    const existing = anchors.get(page)
    if (!existing || location.boxes) anchors.set(page, location)
    else if (endOffset !== undefined)
      anchors.set(page, {
        ...existing,
        endOffset: Math.max(existing.endOffset ?? existing.span?.end ?? 0, endOffset),
      })
    return location
  }
  const pageLocation = ({ page, offset, endOffset }: Clip) => remember({ page, offset, endOffset })
  const describe = (c: Clip) =>
    '[p. ' +
    c.page +
    '] ' +
    (c.chapter ? c.chapter + '\n' : '') +
    (c.text || 'No text layer on this page.')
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
        const location: Citation = locations.get(hit.page) ?? {
          page: hit.page,
          offset: hit.offset,
          span: hit.span,
          query: tool.query,
        }
        if (hit.offset !== undefined)
          location.endOffset = Math.max(location.endOffset ?? 0, hit.endOffset ?? hit.span.end)
        locations.set(hit.page, location)
        return '[p. ' + hit.page + '] ' + clean(hit.before + hit.match + hit.after)
      })
    for (const location of locations.values()) remember(location)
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
      const location = remember({ ...port.locationFor(tool.page), boxes, endOffset })
      ctx.record?.({ kind: 'visual', locations: [location] })
      return {
        text: '[p. ' + tool.page + '] Area preview. Coordinates refer to the full page.',
        image,
      }
    }
    const clip = await port.getPage(tool.page, true)
    signal.throwIfAborted()
    const location = pageLocation(clip)
    ctx.record?.({
      kind: clip.image ? 'visual' : 'text',
      locations: [location],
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
