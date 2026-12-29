import type {
  BookLookup,
  Citation,
  Clip,
  Mark,
  NoteFilter,
  NoteLookup,
  ToolResult,
  WritingTool,
} from '../../shared/model'
import { noteMatch, sourceEnd } from '../../shared/model'
import { sameNote } from '../../shared/tablet'
import { markClip } from '../reader/marks'
import type { BookPages } from '../reader/viewer'
import { accessiblePage } from './context'

type NoteScope = { bookId: string; port: BookPages; last: number; preventSpoilers?: boolean }

export function notePage(mark: Mark, { bookId, port, last, preventSpoilers }: NoteScope) {
  if (mark.bookId !== bookId || mark.type === 'bookmark' || (!mark.note && !mark.canvas)) return
  return accessiblePage(mark, port, last, preventSpoilers)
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
export type NoteAccess = NoteScope & {
  marks: Mark[]
  notes: TurnNote[]
  attachments?: Clip[]
}

// Keep a missing pin from silently turning its twin into the only choice.
// Highlights without a note can serve as anchors without selecting a target.
export function attachedNotes(
  clips: Clip[],
  { marks, bookId, port, last, preventSpoilers }: NoteScope & { marks: Mark[] },
) {
  const ids = new Set<string>()
  for (const clip of clips) {
    if (!clip.markId) continue
    const mark = marks.find((m) => m.id === clip.markId && m.bookId === bookId)
    if (!mark || !accessiblePage(mark, port, last, preventSpoilers)) return
    if (mark.note || mark.canvas) ids.add(mark.id)
    else if (clip.text !== mark.quote) return
  }
  return ids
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
  if (tool.note === undefined) return
  if (ctx.attachments && !attachedNotes(ctx.attachments, ctx))
    throw new Error(
      'An attached note is unavailable. Ask the reader to remove it or choose a note.',
    )
  const target = ctx.notes[tool.note - 1]
  const original = target?.original
  if (!original) throw new Error('Use read_note on a result from list_notes first.')
  const found = target.selection
  if (found === 'ambiguous')
    throw new Error(
      'Several notes matched. If unclear, ask the reader to choose using @note labels. Otherwise narrow list_notes by page, query or exact text.',
    )
  const mark = ctx.marks.find((m) => m.id === original.id)
  if (!mark || !notePage(mark, ctx)) throw new Error('This note is no longer available.')
  if (!sameNote(mark, original) || (tool.canvas && mark.canvas?.key !== original.canvas?.key))
    throw new Error('The note changed. Use read_note again before editing it.')
  // An edit to a different note can make the original search ambiguous.
  // A new stroke on a note identified by its text need not block an append.
  if (
    found &&
    found !== 'chosen' &&
    (!sameNote(mark, found.hit) ||
      (found.byCanvas &&
        (mark.canvas?.key !== found.hit.canvas?.key ||
          mark.canvas?.key !== original.canvas?.key)) ||
      ctx.marks.some((m) => {
        if (m.id === mark.id || found.known.has(m)) return false
        const page = notePage(m, ctx)
        const match = page && noteMatch(m, found.filter, page)
        // The commit check can read vectors omitted from the live marks list.
        return match && match !== 'expand'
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

// Keep a single link per page, but check every range if the reader later
// narrows the spoiler limit. Never copy a note's text or image into history.
export function noteLocation(mark: Mark, page: number, samePage?: Citation): Citation {
  return {
    page,
    offset: samePage?.offset ?? mark.offset,
    ...sourceEnd(samePage ? [samePage, mark] : [mark]),
  }
}

async function canvasDetails(mark: Mark, target?: TurnNote) {
  if (target?.original === mark && target.details) return target.details
  const { describeCanvas, readCanvas } = await import('../canvas/document')
  return describeCanvas(await readCanvas(mark))
}

// Each question owns one list of handles. Reading a large canvas can let a
// newer search finish first, even before either has assigned a number.
type Search = { next?: { marks: Mark[]; filter: NoteFilter; offset: number } }
const latestSearch = new WeakMap<TurnNote[], Search>()

export async function consultNotes(tool: NoteLookup, ctx: Lookup): Promise<ToolResult> {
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
    const clipping = mark.image ? ' · canvas image reference 0 is the original clipping' : ''
    const header = `[p. ${page}] Note ${tool.note} · highlight ${mark.color}${clipping}`
    // A dense canvas may span more pages than the turn's entire lookup budget.
    if (tool.item !== undefined) {
      if (!mark.canvas || target.original !== mark)
        return { text: 'Read the current canvas note first.', error: true }
      const item = (await canvasDetails(mark, target)).parts[tool.item - 1]
      if (!item || target.original !== mark)
        return { text: 'Choose a current canvas item.', error: true }
      target.inspected ??= new Set()
      target.inspected.add(tool.item)
      ctx.record({ kind: 'text', locations: [noteLocation(mark, page)] })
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
    const image = tool.clipping ? mark.image : images && !offset ? clip.image : undefined
    const end = offset + 24000
    // Advance only through consecutive chunks. Reading the original clipping
    // at offset zero must not reset progress on an unchanged note.
    if (offset === (target.original === mark ? target.nextOffset : 0)) {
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
    const hint =
      clip.image && !images
        ? ' · Image requires an image-capable model'
        : image && mark.image && mark.canvas && !tool.clipping
          ? ' · use clipping=true for the original image'
          : ''
    ctx.record({
      kind: image ? 'visual' : 'text',
      locations: [noteLocation(mark, page)],
    })
    return {
      text: header + hint + more + count + '\n' + clip.text.slice(offset, end),
      image,
    }
  }

  const { page: requested, query, exact, color } = tool
  const filter = { page: requested, query: query?.toLowerCase(), exact, color }
  const next = latestSearch.get(ctx.notes)?.next
  const search: Search = {}
  latestSearch.set(ctx.notes, search)
  for (const target of ctx.notes) if (target.selection !== 'chosen') target.selection = 'ambiguous'
  // A tablet save moves a note to the front of a new marks array. Reusing the
  // old offset there could silently skip the note the reader asked for.
  if (
    offset &&
    (next?.marks !== marks ||
      next.offset !== offset ||
      JSON.stringify(next.filter) !== JSON.stringify(filter))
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
      if (latestSearch.get(ctx.notes) !== search) throw new Error('Use the newer search results.')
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
      matchingItems: match.matchingItems,
      clipping: mark.image ? true : undefined,
    }
    // Escaped strings must still fit in the CLI's 26,000-character response.
    length += JSON.stringify(summary).length
    if (results.length === 20 || length > 24000) {
      nextOffset = offset + results.length
      break
    }
    results.push({ hit: mark, byCanvas: match.byCanvas, summary })
    locations.set(page, noteLocation(mark, page, locations.get(page)))
  }
  // Publish only a completed list. A failed search must not leave a
  // guessable number or make a prior chat note look like the only match.
  const unique = !offset && results.length === 1 && nextOffset === undefined
  const notes = results.map(({ hit, byCanvas, summary }) => {
    let index = ctx.notes.findIndex((n) => n.id === hit.id)
    if (index < 0) index = ctx.notes.push({ id: hit.id, selection: 'ambiguous' }) - 1
    const target = ctx.notes[index]
    if (unique && target.selection !== 'chosen')
      target.selection = { hit, byCanvas, known: new Set(marks), filter }
    return { number: index + 1, ...summary }
  })
  ctx.record({ kind: 'search', query: tool.query, locations: [...locations.values()] })
  if (nextOffset) search.next = { marks, filter, offset: nextOffset }
  return { text: JSON.stringify({ notes, nextOffset }) }
}
