import type { Book, Clip, Mark, Message, NoteCall, WritingTool } from '../../shared/model'
import { isBookClip, replySource, sourceEnd } from '../../shared/model'
import { sameClipping } from '../../shared/tablet'
import { markClip, markFromClip } from '../reader/marks'
import { chapterAt, type ReadingState } from '../reader/viewer'
import type { AppState } from '../state'
import { accessiblePage } from './context'
import { noteForUpdate, noteText, type NoteAccess } from './notes'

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
  turn: Pick<Message, 'contextSource' | 'lookups'> & { clips: Clip[] },
  signal: AbortSignal,
) {
  const {
    opened,
    library: { settings },
  } = app
  if (!opened || opened.id !== access.bookId) throw new Error('The book has closed.')
  const { marks, port } = access
  const { clips } = turn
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
      const ref = clips[tool.reference - 1]
      if (!ref || !isBookClip(ref)) throw new Error('This book reference is unavailable.')
      const attached = tool.referenceImage ? { ...ref, image: tool.referenceImage } : ref
      if (attached.kind !== 'page') {
        clip = attached
        if (attached.markId) {
          const source = marks.find((m) => m.id === attached.markId && m.bookId === opened.id)
          if (!source) throw new Error('This selection has been removed.')
          // A click can fall on the second page of a multi-page highlight.
          const page = accessiblePage(source, port, access.last)
          // “View clipping” shares the underlying image without the canvas preview.
          const current =
            source.image && source.image === attached.image
              ? { ...source, canvas: undefined }
              : source
          if (
            !page ||
            (page !== attached.page && !source.boxes?.some((box) => box.page === attached.page)) ||
            source.offset !== attached.offset ||
            !sameClipping(markClip(current, attached.page), attached)
          )
            throw new Error(
              'This reference has changed or is no longer available. Select it again.',
            )
          // Use only the clipping as the new anchor. The source note's
          // Markdown, canvas and answer citations stay with that note.
          clip = {
            ...attached,
            page,
            endPage: source.endPage,
            endOffset: source.endOffset,
            citations: undefined,
            kind: source.image ? 'image' : 'text',
            text: source.quote,
            image: source.image,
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
      clip = { ...pageClip, kind: 'area', ...(await port.getArea(tool.page, tool.area)) }
    }
    const anchored = markFromClip(opened.id, clip, color, text)
    mark = previous
      ? { ...previous, ...anchored, id: previous.id, created: previous.created }
      : anchored
  }
  // A note can move before its sources. Keep them with the generated text
  // and artwork even when the current anchor covers the whole range.
  const sources = replySource(clips, turn)
  const added = sources.endOffset || (sources.endPage ?? 0) > 1 ? sources : undefined
  if (!text) delete mark.textSource
  else if (added && text !== previous?.note && (tool.text || tool.append))
    mark.textSource = sourceEnd([mark.textSource ?? {}, added])
  const movingClip = !tool.keepAnchor && previous?.image && previous.canvas
  if (tool.canvas || movingClip) {
    const { applyCanvas, pictureFrom, readCanvas } = await import('../canvas/document')
    const initial = previous ? await readCanvas(previous) : []
    signal.throwIfAborted()
    // Older versions didn't track the source of a clipping drawn on the
    // canvas. Compare the saved picture with the clipping in canvas format
    // so an unrelated file doesn't inherit the old page on a move.
    let items = initial
    if (movingClip && initial.some((i) => i.type === 'image' && !i.source)) {
      const picture = await pictureFrom(previous, { x: 0, y: 0 })
      for (const [index, item] of initial.entries()) {
        if (item.type !== 'image' || item.source) continue
        if (item.src !== picture.src && item.src !== previous.image) continue
        if (items === initial) items = initial.slice()
        items[index] = { ...item, source: picture.source }
      }
    }
    if (tool.canvas || items !== initial)
      mark.canvas = await applyCanvas(tool.canvas ?? [], items, clips, added)
  }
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
  if (!(await put(mark, previous?.canvas?.key ?? null, previous)))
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
