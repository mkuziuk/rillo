import type {
  Ask,
  BookLookup,
  Citation,
  Clip,
  Mark,
  Message,
  NoteCall,
  NoteFilter,
  NoteLookup,
  ToolResult,
  WritingTool,
} from '../../shared/model'
import { noteMatch } from '../../shared/model'
import { markClip } from '../reader/marks'
import type { BookPages } from '../reader/viewer'
import { accessiblePage } from './context'

// The same numbers identify savedNotes, list_notes results and inspected notes
// for one question. A summary alone does not grant permission to replace it.
type TurnNote = {
  id: string
  original?: Mark
  nextOffset?: number
  unreadText?: boolean
  inspected?: Set<number>
}
export type NoteAccess = {
  bookId: string
  port: BookPages
  last: number
  marks: Mark[]
  notes: TurnNote[]
  clips: Clip[]
  choice?: string
  selected?: string
  match?: { mark: Mark; filter: NoteFilter }
  search?: { marks: Mark[]; filter: NoteFilter; next?: number }
  images: boolean
  record: (entry: BookLookup) => void
}

export function notePage(mark: Mark, { bookId, port, last }: NoteAccess) {
  if (mark.bookId !== bookId || mark.type === 'bookmark' || (!mark.note && !mark.canvas)) return
  if (mark.citations?.some((c) => !accessiblePage(c, port, last))) return
  return accessiblePage(mark, port, last)
}

type NoteEdit = Extract<WritingTool, { name: 'add_note' }>

// Keep offered note numbers stable even across separate searches and
// restarts. Bracketed citations and canvas item numbers never select a note.
const labels = (text: string) =>
  new Set(
    text
      .replace(/\[[^[\]]*\]/g, ' ')
      .toLowerCase()
      .match(/(?<![\p{L}\p{N}_])@note\d+(?![\p{L}\p{N}_])/gu),
  )

export function noteChoices(text: string, notes?: TurnNote[]) {
  if (!notes?.length) return
  const choices: Record<string, string> = {}
  for (const label of labels(text)) {
    const target = notes[Number(label.slice(5)) - 1]
    if (target) choices[label] = target.id
  }
  return Object.keys(choices).length ? choices : undefined
}

export function chosenNote(question: string, choices?: Record<string, string>) {
  const [label, other] = labels(question)
  if (!label) return
  // A longer request can exclude the very note it names.
  const reply = /^(?:use\s+)?@note\d+(?:,?\s+please)?[.!]?$/i.test(question.trim())
  if (!choices && !reply) return
  if (other || !choices?.[label]) throw new Error('Choose a note number from the previous reply.')
  if (!reply)
    throw new Error('Reply with just the note label, or describe the note without a label.')
  return choices[label]
}

// A highlight without a note is an anchor. A missing pin must never turn
// the remaining one into an implicit choice.
function attachedNotes(ctx: NoteAccess) {
  const ids = new Set<string>()
  for (const { markId, text } of ctx.clips) {
    if (!markId) continue
    const mark = ctx.marks.find((m) => m.id === markId && m.bookId === ctx.bookId)
    if (!mark || !accessiblePage(mark, ctx.port, ctx.last)) return
    if (mark.note || mark.canvas) {
      if (!notePage(mark, ctx)) return
      ids.add(markId)
    } else if (text !== mark.quote) return
  }
  return ids
}

export function savedNotes(ctx: NoteAccess, context: Message[], question: string) {
  const previous = context.at(-1)
  const choice = chosenNote(
    question,
    previous?.role === 'assistant' ? previous.noteChoices : undefined,
  )
  ctx.choice = choice
  const attached = attachedNotes(ctx)
  ctx.selected = choice ?? (attached?.size === 1 ? [...attached][0] : undefined)
  const ids = choice ? new Set([choice]) : new Set(attached)
  if (!choice)
    for (const entry of context.slice().reverse()) {
      for (const id of entry.noteIds ?? []) ids.add(id)
    }
  const notes: NonNullable<Ask['notes']> = []
  for (const id of ids) {
    const mark = ctx.marks.find((m) => m.id === id)
    const page = mark && notePage(mark, ctx)
    if (!mark || !page) continue
    const note = mark.note.slice(0, 900)
    const canvas = mark.canvas?.description.slice(0, 3200)
    const unreadText = note !== mark.note
    const nextOffset = unreadText || canvas !== mark.canvas?.description ? 0 : undefined
    ctx.notes.push({ id: mark.id, original: mark, unreadText, nextOffset })
    notes.push({
      page,
      quote: mark.quote,
      note,
      canvas,
      selected: mark.id === ctx.selected || undefined,
    })
    if (notes.length === 12) break
  }
  if (choice && !notes.length) throw new Error('The chosen note is no longer available.')
  // A chat can know about only one of several notes in this book.
  const only = ctx.notes.length === 1 && ctx.notes[0].original
  if (only && !ctx.marks.some((m) => m !== only && notePage(m, ctx)))
    ctx.match = { mark: only, filter: {} }
  return notes
}

export function noteText(
  previous: string,
  { text, append, find }: Pick<NoteEdit, 'text' | 'append' | 'find'>,
) {
  let next = text ?? previous
  if (append) next = previous ? previous + '\n\n' + append : append
  if (find) {
    const start = previous.indexOf(find)
    if (text === undefined || start < 0 || start !== previous.lastIndexOf(find))
      throw new Error('Use find with an excerpt that matches the note exactly once.')
    next = previous.slice(0, start) + text + previous.slice(start + find.length)
  }
  // Match the live editor, including corrections to longer saved answers.
  if (next.length > Math.max(30000, previous.length))
    throw new Error('Keep the note within 30,000 characters or shorten the existing text.')
  return next.trim() ? next : ''
}

export function noteForUpdate(
  ctx: NoteAccess,
  tool: Pick<NoteEdit, 'note' | 'canvas' | 'text' | 'find'>,
) {
  const target = tool.note ? ctx.notes[tool.note - 1] : undefined
  if (ctx.choice && (!target || target.id !== ctx.choice))
    throw new Error('Use update_note on the reader’s selected note.')
  if (tool.note === undefined) return
  if (!target?.original) throw new Error('Use read_note on a result from list_notes first.')
  const mark = target.original
  if (!ctx.choice && !attachedNotes(ctx))
    throw new Error(
      'An attached note is unavailable. Ask the reader to remove it or choose a note.',
    )
  if (ctx.selected !== mark.id && ctx.match?.mark.id !== mark.id)
    throw new Error(
      'Several notes may match. Narrow list_notes or ask the reader to choose using @note labels.',
    )
  if (
    !ctx.marks.includes(mark) ||
    (ctx.selected !== mark.id && ctx.match?.mark !== mark) ||
    !notePage(mark, ctx)
  )
    throw new Error('The note changed. Run list_notes and read_note again before editing.')
  if (target.nextOffset !== undefined) {
    const unseen = (n: number) => !target.inspected?.has(n)
    if (tool.text !== undefined && !tool.find && target.unreadText)
      throw new Error(
        'Read the rest of the text with read_note at offset ' + target.nextOffset + '.',
      )
    if (
      tool.canvas?.some((edit) =>
        edit.type === 'transform' ? edit.targets.some(unseen) : edit.item && unseen(edit.item),
      )
    )
      throw new Error(
        'Use read_note with the item number or continue at offset ' +
          target.nextOffset +
          ' before changing existing items.',
      )
  }
  return mark
}

// Only an inferred target needs a second check for competing saves. The
// main process uses this question's page boundaries, even after reflow.
export function noteCall(id: string, ctx: NoteAccess, mark?: Mark): NoteCall {
  if (!mark || mark.id === ctx.selected || !ctx.match) return { id }
  const { filter } = ctx.match
  const { port, last } = ctx
  return {
    id,
    canvasKey: mark.canvas?.key,
    filter: {
      ...filter,
      last,
      start: filter.page && port.locationFor(filter.page).offset,
      end: filter.page && port.locationFor(filter.page + 1).offset,
      boundary: port.locationFor(last + 1).offset,
    },
  }
}

export async function consultNotes(tool: NoteLookup, ctx: NoteAccess): Promise<ToolResult> {
  const { marks, images } = ctx
  const { offset } = tool
  if (tool.name === 'read_note') {
    const target = ctx.notes[tool.note - 1]
    const mark = marks.find((m) => m.id === target?.id)
    const page = mark && notePage(mark, ctx)
    if (!mark || !page) return { text: 'Choose a current note from list_notes.', error: true }
    if (tool.clipping && (!images || !mark.image))
      return {
        text: 'Choose a note with an original clipping and an image-capable model.',
        error: true,
      }
    const header = `[p. ${page}] Note ${tool.note} · highlight ${mark.color}`
    // The database keeps a short description. Read the original vectors
    // on demand when a large drawing or a specific object is requested.
    let details
    if (mark.canvas && (tool.item || mark.canvas.description.length === 12000)) {
      const { describeCanvas, readCanvas } = await import('../canvas/document')
      details = describeCanvas(await readCanvas(mark))
    }
    const location = { page, offset: mark.offset }
    if (tool.item) {
      const item = details?.parts[tool.item - 1]
      if (!item || target.original !== mark)
        return { text: 'Read the current note and choose a canvas item.', error: true }
      target.inspected ??= new Set()
      target.inspected.add(tool.item)
      ctx.record({ kind: 'text', locations: [location] })
      return { text: header + '\n' + item }
    }
    const clip = markClip(
      details && mark.canvas
        ? { ...mark, canvas: { ...mark.canvas, description: details.description } }
        : mark,
      page,
    )
    if (offset > clip.text.length) return { text: 'Invalid note offset.', error: true }
    const image = tool.clipping ? mark.image : images && !offset ? clip.image : undefined
    const end = offset + 24000
    // Advance only through consecutive chunks. Reading the original clipping
    // at offset zero must not reset progress on an unchanged note.
    if (offset === (target.original === mark ? target.nextOffset : 0)) {
      if (target.original !== mark) target.inspected = undefined
      target.original = mark
      target.unreadText =
        end <
        clip.text.length - (details?.description.length ?? mark.canvas?.description.length ?? 0)
      target.nextOffset = end < clip.text.length ? end : undefined
    }
    const more = end < clip.text.length ? ' · nextOffset ' + end : ''
    const count = more && details ? ' · ' + details.parts.length + ' canvas items' : ''
    const hint =
      clip.image && !images
        ? ' · Image requires an image-capable model'
        : image && mark.image && mark.canvas && !tool.clipping
          ? ' · use clipping=true for the original image'
          : ''
    ctx.record({
      kind: image ? 'visual' : 'text',
      locations: [location],
    })
    return {
      text: header + hint + more + count + '\n' + clip.text.slice(offset, end),
      image,
    }
  }

  const { page: requested, query, exact, color } = tool
  const filter = { page: requested, query: query?.toLowerCase(), exact, color }
  const previous = ctx.search
  const search = (ctx.search = { marks, filter })
  ctx.match = undefined
  // A tablet save moves a note to the front of a new marks array. Reusing the
  // old offset there could silently skip the note the reader asked for.
  if (
    offset &&
    (previous?.marks !== marks ||
      previous.next !== offset ||
      JSON.stringify(previous.filter) !== JSON.stringify(filter))
  )
    throw new Error('Notes or filters changed. Restart list_notes without an offset.')
  const results = []
  const locations = new Map<number, Citation>()
  let matched = 0
  let length = 0
  let nextOffset: number | undefined
  for (const mark of marks) {
    const page = notePage(mark, ctx)
    if (!page) continue
    let match = noteMatch(mark, filter, page)
    if (match === 'expand') {
      const { readCanvas } = await import('../canvas/document')
      match = noteMatch(mark, filter, page, await readCanvas(mark))
      if (ctx.search !== search) throw new Error('Use the newer search results.')
    }
    if (!match || match === 'expand') continue
    if (matched++ < offset) continue
    const summary = {
      page,
      color: mark.color,
      chapter: mark.chapter.slice(0, 100),
      quote: (mark.question || mark.quote).slice(0, 160),
      text: mark.note.slice(0, 240),
      canvas: mark.canvas?.label.slice(0, 120),
      clipping: mark.image ? true : undefined,
    }
    // Escaped strings must still fit in the CLI's 26,000-character response.
    length += JSON.stringify(summary).length
    if (results.length === 20 || length > 24000) {
      nextOffset = offset + results.length
      break
    }
    results.push({ mark, summary })
    if (!locations.has(page)) locations.set(page, { page, offset: mark.offset })
  }
  // Publish only a completed list. A failed search must not leave a
  // guessable number or make a prior chat note look like the only match.
  if (!offset && results.length === 1 && !nextOffset) ctx.match = { mark: results[0].mark, filter }
  const notes = results.map(({ mark, summary }) => {
    const index = ctx.notes.findIndex((n) => n.id === mark.id)
    const number = index < 0 ? ctx.notes.push({ id: mark.id }) : index + 1
    return { number, ...summary }
  })
  ctx.record({ kind: 'search', query: tool.query, locations: [...locations.values()] })
  ctx.search.next = nextOffset
  return { text: JSON.stringify({ notes, nextOffset }) }
}
