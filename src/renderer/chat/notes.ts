import type {
  BookLookup,
  Citation,
  Mark,
  NoteLookup,
  ToolResult,
  WritingTool,
} from '../../shared/model'
import { sameNote } from '../../shared/tablet'
import { markClip } from '../reader/marks'
import type { BookPages } from '../reader/viewer'
import { accessiblePage } from './context'

export function notePage(mark: Mark, bookId: string, port: BookPages, last: number) {
  if (mark.bookId !== bookId || mark.type === 'bookmark' || (!mark.note && !mark.canvas)) return
  if (mark.citations?.some((location) => port.pageFor(location) > last)) return
  return accessiblePage(mark, port, last)
}

// A number belongs to one question. Listing assigns a stable ID, but only
// a note supplied in the prompt or inspected with read_note has a snapshot.
export type TurnNote = {
  id: string
  original?: Mark
  nextOffset?: number
  description?: string
  attached?: boolean
  ambiguous?: boolean
}
export type NoteAccess = {
  bookId: string
  marks: Mark[]
  notes: TurnNote[]
  port: BookPages
  last: number
}

type NoteEdit = Extract<WritingTool, { name: 'add_note' }>

export function noteText(
  previous: string,
  { text, append, find }: Pick<NoteEdit, 'text' | 'append' | 'find'>,
) {
  if (append) return previous ? previous + '\n\n' + append : append
  if (!find) return text ?? previous
  const start = previous.indexOf(find)
  if (text === undefined || start < 0 || start !== previous.lastIndexOf(find))
    throw new Error('Use find with an excerpt that matches the note exactly once.')
  return previous.slice(0, start) + text + previous.slice(start + find.length)
}

export function noteForUpdate(
  ctx: NoteAccess,
  tool: Pick<NoteEdit, 'note' | 'canvas' | 'text' | 'find'>,
) {
  if (tool.note === undefined) return
  const target = ctx.notes[tool.note - 1]
  const original = target?.original
  if (!original) throw new Error('Use read_note on a result from list_notes first.')
  if (target.ambiguous)
    throw new Error(
      'Several notes matched. If the request is unclear, ask the reader which to edit. Otherwise narrow list_notes by page or query.',
    )
  const mark = ctx.marks.find((m) => m.id === original.id)
  if (!mark || !notePage(mark, ctx.bookId, ctx.port, ctx.last))
    throw new Error('This note is no longer available.')
  if (!sameNote(mark, original) || (tool.canvas && mark.canvas?.key !== original.canvas?.key))
    throw new Error('The note changed. Use read_note again before editing it.')
  const changesItem = tool.canvas?.some(
    (edit) => edit.item !== undefined || edit.type === 'transform',
  )
  if (((tool.text !== undefined && !tool.find) || changesItem) && target.nextOffset !== undefined)
    throw new Error(
      'Read the rest with read_note at offset ' +
        target.nextOffset +
        ' before replacing text or existing canvas items.',
    )
  return mark
}

type Lookup = NoteAccess & {
  images: boolean
  record: (entry: BookLookup) => void
}

// Keep numbers stable across filtered lists, even if a tablet reorders the marks.
export async function consultNotes(tool: NoteLookup, ctx: Lookup): Promise<ToolResult> {
  const { bookId, marks, port, last, images } = ctx
  const { offset } = tool
  if (tool.name === 'read_note') {
    const target = ctx.notes[tool.note - 1]
    const mark = marks.find((m) => m.id === target?.id)
    const page = mark && notePage(mark, bookId, port, last)
    if (!mark || !page) return { text: 'Choose a current note from list_notes.', error: true }
    // The stored preview describes only the first 12,000 characters. Recover
    // the remaining item numbers from the editable vectors for this read.
    let description: string | undefined
    if (mark.canvas?.description.length === 12000) {
      const { describeCanvas, readCanvas } = await import('../canvas/document')
      description = target.original === mark ? target.description : undefined
      description ??= describeCanvas(await readCanvas(mark))
    }
    const clip = markClip(
      description && mark.canvas ? { ...mark, canvas: { ...mark.canvas, description } } : mark,
      page,
    )
    if (offset > clip.text.length) return { text: 'Invalid note offset.', error: true }
    const image = images && !offset ? clip.image : undefined
    const end = offset + 24000
    // A summary or a skipped chunk must never authorize replacing unseen Markdown.
    if (!offset || (target.original === mark && offset === target.nextOffset)) {
      target.original = mark
      target.description = description
      target.nextOffset = end < clip.text.length ? end : undefined
    }
    const more = end < clip.text.length ? ' · nextOffset ' + end : ''
    const hint = clip.image && !images ? ' · Image requires an image-capable model' : ''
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
    const index = ctx.notes.findIndex((n) => n.id === mark.id)
    const number = index < 0 ? ctx.notes.push({ id: mark.id }) : index + 1
    notes.push({ number, ...summary })
    if (!locations.has(page)) locations.set(page, { page, offset: mark.offset })
  }
  // Reading is not a selection. A filtered search can resolve a broad one,
  // but a single result on the last page of a list is still ambiguous.
  for (const { number } of notes) {
    const target = ctx.notes[number - 1]
    target.ambiguous =
      !target.attached && (notes.length > 1 || offset > 0 || nextOffset !== undefined)
  }
  ctx.record({ kind: 'search', query: tool.query, locations: [...locations.values()] })
  return { text: JSON.stringify({ notes, nextOffset }) }
}
