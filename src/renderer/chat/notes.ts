import type {
  BookLookup,
  Citation,
  Mark,
  NoteFilter,
  NoteLookup,
  ToolResult,
  WritingTool,
} from '../../shared/model'
import { noteMatch } from '../../shared/model'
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
  unreadText?: boolean
  details?: ReturnType<typeof import('../canvas/document').describeCanvas>
  inspected?: Set<number>
  selection?:
    'chosen' | 'ambiguous' | { hit: Mark; byCanvas: boolean; known: Set<Mark>; filter: NoteFilter }
}
export type NoteAccess = {
  bookId: string
  marks: Mark[]
  notes: TurnNote[]
  port: BookPages
  last: number
}

type NoteEdit = Extract<WritingTool, { name: 'add_note' }>

// Keep offered note numbers stable even across separate searches and
// restarts. Canvas object numbers (#1, #2, …) never select a note.
const labels = (text: string) =>
  new Set(text.toLowerCase().match(/(?<![\p{L}\p{N}_])@note\d+(?![\p{L}\p{N}_])/gu))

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
  if (other || !choices?.[label]) throw new Error('Choose a note number from the previous reply.')
  return choices[label]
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
  return next
}

export function noteForUpdate(
  ctx: NoteAccess,
  tool: Pick<NoteEdit, 'note' | 'canvas' | 'text' | 'find'>,
) {
  if (tool.note === undefined) return
  const target = ctx.notes[tool.note - 1]
  const original = target?.original
  if (!original) throw new Error('Use read_note on a result from list_notes first.')
  const found = target.selection
  if (found === 'ambiguous')
    throw new Error(
      'Several notes matched. If unclear, ask the reader to choose using @note labels. Otherwise narrow list_notes by page, query or exact text.',
    )
  const mark = ctx.marks.find((m) => m.id === original.id)
  if (!mark || !notePage(mark, ctx.bookId, ctx.port, ctx.last))
    throw new Error('This note is no longer available.')
  if (!sameNote(mark, original) || (tool.canvas && mark.canvas?.key !== original.canvas?.key))
    throw new Error('The note changed. Use read_note again before editing it.')
  // An edit to a different note can make the original search ambiguous.
  // A new stroke on a note identified by its text need not block an append.
  if (
    found &&
    found !== 'chosen' &&
    (!sameNote(mark, found.hit) ||
      (found.byCanvas && mark.canvas?.key !== found.hit.canvas?.key) ||
      ctx.marks.some((m) => {
        if (m.id === mark.id || found.known.has(m)) return false
        const page = notePage(m, ctx.bookId, ctx.port, ctx.last)
        return page && noteMatch(m, found.filter, page)
      }))
  )
    throw new Error('Notes changed. Run list_notes and read_note again before editing.')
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

type Lookup = NoteAccess & {
  images: boolean
  record: (entry: BookLookup) => void
}

async function canvasDetails(mark: Mark, target?: TurnNote) {
  if (target?.original === mark && target.details) return target.details
  const { describeCanvas, readCanvas } = await import('../canvas/document')
  return describeCanvas(await readCanvas(mark))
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
    const header = '[p. ' + page + '] Note ' + tool.note + ' · highlight ' + mark.color
    // A dense canvas may span more pages than the turn's entire lookup budget.
    if (tool.item !== undefined) {
      if (!mark.canvas || target.original !== mark)
        return { text: 'Read the current canvas note first.', error: true }
      const item = (await canvasDetails(mark, target)).parts[tool.item - 1]
      if (!item || target.original !== mark)
        return { text: 'Choose a current canvas item.', error: true }
      target.inspected ??= new Set()
      target.inspected.add(tool.item)
      ctx.record({ kind: 'text', locations: [{ page, offset: mark.offset }] })
      return { text: header + '\n' + item }
    }
    const details =
      mark.canvas?.description.length === 12000 ? await canvasDetails(mark, target) : undefined
    const clip = markClip(
      details && mark.canvas
        ? { ...mark, canvas: { ...mark.canvas, description: details.description } }
        : mark,
      page,
    )
    if (offset > clip.text.length) return { text: 'Invalid note offset.', error: true }
    const image = images && !offset ? clip.image : undefined
    const end = offset + 24000
    // A summary or a skipped chunk must never authorize replacing unseen Markdown.
    if (!offset || (target.original === mark && offset === target.nextOffset)) {
      if (target.original !== mark) target.inspected = undefined
      target.original = mark
      target.details = details
      target.unreadText =
        end <
        clip.text.length - (details?.description.length ?? mark.canvas?.description.length ?? 0)
      target.nextOffset = end < clip.text.length ? end : undefined
    }
    const more = end < clip.text.length ? ' · nextOffset ' + end : ''
    const count = more && details ? ' · ' + details.parts.length + ' canvas items' : ''
    const hint = clip.image && !images ? ' · Image requires an image-capable model' : ''
    ctx.record({
      kind: image ? 'visual' : 'text',
      locations: [{ page, offset: mark.offset }],
    })
    return {
      text: header + hint + more + count + '\n' + clip.text.slice(offset, end),
      image,
    }
  }

  const { page: requested, query, exact, color } = tool
  const filter = { page: requested, query: query?.toLowerCase(), exact, color }
  const notes = []
  let hit: Mark | undefined
  let byCanvas = false
  const locations = new Map<number, Citation>()
  let matched = 0
  let length = 0
  let nextOffset: number | undefined
  for (const mark of marks) {
    const page = notePage(mark, bookId, port, last)
    if (!page) continue
    const match = noteMatch(mark, filter, page)
    if (!match) continue
    // Two drawings can have the same default label. Let a page-specific
    // search match visible object details without loading every canvas.
    let matchingItems: number[] | undefined
    if (match.expand && filter.query) {
      const needle = filter.query
      const matches = (text: string) => text.toLowerCase().includes(needle)
      const full = await canvasDetails(
        mark,
        ctx.notes.find((n) => n.id === mark.id),
      )
      if (
        match.byCanvas &&
        !matches(mark.canvas!.label) &&
        !matches(full.label) &&
        !(filter.page && matches(full.description))
      )
        continue
      matchingItems = []
      for (const [i, part] of full.parts.entries()) {
        if (matches(part)) matchingItems.push(i + 1)
        if (matchingItems.length === 10) break
      }
    }
    if (matched++ < offset) continue
    const summary = {
      page,
      color: mark.color,
      chapter: mark.chapter.slice(0, 100),
      quote: (mark.question || mark.quote).slice(0, 160),
      text: mark.note.slice(0, 240),
      canvas: mark.canvas?.label.slice(0, 120),
      matchingItems: matchingItems?.length ? matchingItems : undefined,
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
    hit = mark
    byCanvas = match.byCanvas
    notes.push({ number, ...summary })
    if (!locations.has(page)) locations.set(page, { page, offset: mark.offset })
  }
  // A new search supersedes the last one, including prior chat handles on
  // unreturned pages. A reader's explicit choice survives a broad lookup.
  const unique = !offset && notes.length === 1 && nextOffset === undefined
  for (const target of ctx.notes) {
    if (target.selection === 'chosen') continue
    target.selection =
      unique && hit?.id === target.id
        ? { hit, byCanvas, known: new Set(marks), filter }
        : 'ambiguous'
  }
  ctx.record({ kind: 'search', query: tool.query, locations: [...locations.values()] })
  return { text: JSON.stringify({ notes, nextOffset }) }
}
