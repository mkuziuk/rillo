import type { BookLookup, Citation, Mark, NoteLookup, ToolResult } from '../../shared/model'
import { markSources } from '../../shared/noteSources'
import { markClip } from '../reader/marks'
import type { BookPages } from '../reader/viewer'
import { accessiblePage } from './context'

export function notePage(mark: Mark, bookId: string, port: BookPages, last: number) {
  if (mark.bookId !== bookId || mark.type === 'bookmark' || (!mark.note && !mark.canvas)) return
  if (markSources(mark).some((source) => !accessiblePage(source, port, last))) return
  return accessiblePage(mark, port, last)
}

type NoteAccess = {
  bookId: string
  marks: Mark[]
  ids: string[]
  port: BookPages
  last: number
  images: boolean
  record: (entry: BookLookup) => void
  shared?: (mark: Mark) => void
}

// Keep numbers stable across filtered lists, even if a tablet reorders the marks.
// Only the initial savedNotes are editable. Additional IDs stay in this turn.
export function consultNotes(tool: NoteLookup, ctx: NoteAccess): ToolResult {
  const { bookId, marks, ids, port, last, images } = ctx
  const { offset } = tool
  if (tool.name === 'read_note') {
    const mark = marks.find((m) => m.id === ids[tool.note - 1])
    const page = mark && notePage(mark, bookId, port, last)
    if (!mark || !page) return { text: 'Choose a current note from list_notes.', error: true }
    const clip = markClip(mark, page)
    if (offset > clip.text.length) return { text: 'Invalid note offset.', error: true }
    const image = images && !offset ? clip.image : undefined
    const end = offset + 24000
    const more = end < clip.text.length ? ' · nextOffset ' + end : ''
    const hint = clip.image && !images ? ' · Image requires an image-capable model' : ''
    ctx.shared?.(mark)
    ctx.record({
      kind: image ? 'visual' : 'text',
      locations: [{ page, offset: mark.offset }],
    })
    return {
      text:
        '[p. ' + page + '] Note ' + tool.note + hint + more + '\n' + clip.text.slice(offset, end),
      image,
    }
  }

  const query = tool.query?.toLowerCase()
  const notes = []
  const locations = new Map<number, Citation>()
  let matches = 0
  let length = 0
  let nextOffset: number | undefined
  for (const mark of marks) {
    if (
      query &&
      ![mark.chapter, mark.quote, mark.question, mark.note, mark.canvas?.label].some((text) =>
        text?.toLowerCase().includes(query),
      )
    )
      continue
    const page = notePage(mark, bookId, port, last)
    if (!page || (tool.page !== undefined && tool.page !== page)) continue
    if (matches++ < offset) continue
    const summary = {
      page,
      chapter: mark.chapter.slice(0, 100),
      quote: (mark.question || mark.quote).slice(0, 160),
      text: mark.note.slice(0, 240),
      canvas: mark.canvas?.label.slice(0, 120),
      clipping: mark.image ? true : undefined,
    }
    // Escaped strings must still fit in the CLI's 26,000-character response.
    length += JSON.stringify(summary).length
    if (notes.length === 20 || length > 24000) {
      nextOffset = offset + notes.length
      break
    }
    const index = ids.indexOf(mark.id)
    const number = index < 0 ? ids.push(mark.id) : index + 1
    notes.push({ number, ...summary })
    ctx.shared?.(mark)
    if (!locations.has(page)) locations.set(page, { page, offset: mark.offset })
  }
  ctx.record({ kind: 'search', query: tool.query, locations: [...locations.values()] })
  return { text: JSON.stringify({ notes, nextOffset }) }
}
