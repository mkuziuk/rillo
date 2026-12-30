import type { Book, Citation, Clip, Mark, NoteCall, WritingTool } from '../../shared/model'
import { isBookClip } from '../../shared/model'
import { anchorSources, markSources } from '../../shared/noteSources'
import { sourceLimits } from '../../shared/bookContext'
import { markFromClip } from '../reader/marks'
import { editTextSources, originalTextSources, preserveOrigins } from '../reader/noteEdits'
import { chapterAt, type ReadingState } from '../reader/viewer'
import type { AppState } from '../state'
import { noteCall, noteForUpdate, noteText, type NoteAccess } from './notes'
import { accessiblePage } from './context'

export type PutNote = (
  mark: Mark,
  expectedCanvas?: string | null,
  original?: Mark,
  call?: NoteCall,
) => Promise<boolean>

// Reuse the normal note editor's store and the regular, sandboxed import path.
// Tool output alone cannot claim an edit in the conversation.
export async function saveNote(
  tool: Extract<WritingTool, { name: 'add_note' }>,
  app: AppState,
  access: NoteAccess,
  chapters: ReadingState['chapters'],
  put: PutNote,
  callId: string,
  signal: AbortSignal,
  inputs: Citation[],
) {
  const {
    opened,
    library: { settings },
  } = app
  if (!opened || opened.id !== access.bookId) throw new Error('The book has closed.')
  const { marks, port, clips, last } = access
  const previous = noteForUpdate(access, tool)
  const text = noteText(previous?.note ?? '', tool)
  const color = tool.color ?? previous?.color ?? settings.highlightColor
  let mark: Mark
  if (tool.keepAnchor && previous) mark = { ...previous, note: text, color }
  else {
    const location = port.locationFor(tool.page)
    const pageClip: Clip = {
      ...location,
      kind: 'page',
      label: '',
      text: '',
      chapter: chapterAt(chapters, location),
    }
    let clip = pageClip
    if (tool.reference) {
      const attached = clips[tool.reference - 1]
      if (!attached || !isBookClip(attached)) throw new Error('This book reference is unavailable.')
      if (attached.kind !== 'page') {
        clip = tool.referenceImage ? { ...attached, image: tool.referenceImage } : attached
        if (attached.markId) {
          const source = marks.find((m) => m.id === attached.markId && m.bookId === opened.id)
          if (!source) throw new Error('This selection has been removed.')
          const page = port.pageFor(source)
          // A PDF highlight can be opened from any sheet it crosses.
          if (
            (page !== attached.page && !source.boxes?.some((box) => box.page === attached.page)) ||
            source.offset !== attached.offset ||
            markSources(source).some((range) => !accessiblePage(range, port, last))
          )
            throw new Error('This selection has changed. Reattach the current note.')
          clip = {
            ...attached,
            page,
            kind: source.image ? 'image' : 'text',
            text: source.quote,
            image: source.image,
            boxes: source.boxes,
            span: source.span,
            endOffset: source.endOffset,
            sources: source.sources,
          }
        } else if (
          attached.query &&
          !attached.boxes &&
          attached.offset === undefined &&
          port.noteAnchor
        ) {
          clip = await port.noteAnchor(tool.page, attached.query, undefined, signal)
        }
      }
    } else if (tool.quote) {
      if (!port.noteAnchor) throw new Error('Select this text in the reader to attach a note.')
      clip = await port.noteAnchor(tool.page, tool.quote, tool.occurrence, signal)
    } else if (tool.area) {
      clip = {
        ...pageClip,
        kind: 'area',
        endOffset: port.locationFor(tool.page + 1).offset,
        ...(await port.getArea(tool.page, tool.area)),
      }
    }
    const anchored = markFromClip(opened.id, clip, color, text)
    mark = previous
      ? { ...previous, ...anchored, id: previous.id, created: previous.created }
      : anchored
  }
  // Only newly generated content depends on the context of this turn.
  // Recoloring, moving, cropping or deleting does not rewrite other items.
  const sources = sourceLimits([...anchorSources(mark), ...inputs])
  if (text !== (previous?.note ?? '')) {
    // An exact excerpt identifies which copy survived even if two pages
    // contributed identical text. A whole-note diff could pick the wrong one.
    const start = previous && tool.find ? previous.note.indexOf(tool.find) : undefined
    mark.textSources = editTextSources(
      previous?.note ?? '',
      previous ? originalTextSources(previous) : [],
      text,
      sources,
      start !== undefined && tool.find ? { start, end: start + tool.find.length } : undefined,
    )
  }
  if (tool.canvas) {
    const { applyCanvas, readCanvas } = await import('../canvas/document')
    const initial = previous ? await readCanvas(previous) : []
    signal.throwIfAborted()
    mark.canvas = await applyCanvas(tool.canvas, initial, clips, sources, access.visuals ?? [])
  }
  if (previous) mark = preserveOrigins(previous, mark)
  if (!text.trim() && !mark.canvas) throw new Error('Provide the note text or a drawing.')
  if (mark.canvas && !mark.image) mark.type = 'note'
  signal.throwIfAborted()
  // Rendering a canvas or locating an anchor can take time. Don't publish
  // a stale copy, or let two concurrent writes use the same read.
  if (previous && tool.note) {
    if (noteForUpdate(access, tool) !== previous)
      throw new Error('The note changed. Use read_note again before editing it.')
    access.notes[tool.note - 1].original = undefined
  }
  if (
    !(await put(mark, previous?.canvas?.key ?? null, previous, noteCall(callId, access, previous)))
  )
    throw new Error('Rillo could not save the note.')
  return mark
}

type PreparedBook = Exclude<WritingTool, { name: 'add_note' }>

export async function saveInPlace(
  tool: PreparedBook,
  callId: string,
  app: AppState,
  signal: AbortSignal,
) {
  if (!app.opened) throw new Error('The book has closed.')
  // Open the staged bytes with the actual reader before changing the catalog.
  // A converted or password-protected file must be readable without a prompt.
  const { openSource } = await import('../books')
  const source = await openSource({ ...app.opened, ...tool.info }, async () => null, signal)
  source.dispose()
  signal.throwIfAborted()
  const library = await window.rillo.commitBookEdit(callId)
  app.replace(library)
}

export async function saveRevision(
  tool: PreparedBook,
  app: AppState,
  signal: AbortSignal,
): Promise<Book> {
  const { info } = tool
  const source = app.opened
  try {
    if (!source) throw new Error('The book has closed.')
    const { readMetadata } = await import('../books')
    const metadata = await readMetadata(info, signal)
    signal.throwIfAborted()
    const [result] = await window.rillo.finishImports(
      [
        {
          id: info.id,
          metadata: {
            ...metadata,
            title: source.title.slice(0, 575) + ' — Revised',
            author: source.author,
          },
        },
      ],
      source.folder,
    )
    if ('error' in result) throw new Error(result.error)
    app.replace(await window.rillo.library())
    return result.book
  } catch (e) {
    await window.rillo.abandon(info.id)
    throw e
  }
}
