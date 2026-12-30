import { randomUUID } from 'node:crypto'
import { copyFile, lstat, mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { canvasEdits, validCrop } from '../shared/canvas'
import { sourceEnd } from '../shared/bookContext'
import { markSources } from '../shared/noteSources'
import {
  highlightColors,
  isBookClip,
  isSelectedText,
  noteMatch,
  type Ask,
  type Box,
  type FullAccess,
  type Citation,
  type NoteCall,
  type WritingTool,
  type HighlightColor,
} from '../shared/model'
import type { Storage } from './storage'

/** One confirmed chat in one book. A renderer-provided flag never grants access.
 * The CLI gets a disposable working copy only on a request to edit the book.
 * The shelf identity, annotations and chats stay together across edits. */
export class WritingSession {
  readonly grant: FullAccess
  private draft?: Promise<string>
  private turn?: string
  private sourceEdit?: string
  private fromRevision = false
  private abort = new AbortController()

  constructor(
    private storage: Storage,
    private bookId: string,
    chatId: string,
    private directory: string,
  ) {
    this.grant = { full: true, id: randomUUID(), chatId }
  }

  matches(ask: Ask) {
    return (
      !this.abort.signal.aborted &&
      this.bookId === ask.bookId &&
      ask.fullAccess?.full === true &&
      this.grant.id === ask.fullAccess.id &&
      this.grant.chatId === ask.fullAccess.chatId &&
      this.storage.chats(this.bookId).some((chat) => chat.id === this.grant.chatId)
    )
  }

  // Check only rows saved during this turn. Use the current revision, including
  // any strokes or labels beyond the compact summary sent to the reader.
  checkNoteChanges(ids: Set<string>, target: string, filter: NonNullable<NoteCall['filter']>) {
    const { last, pages, boundary, start, end, after = boundary } = filter
    const later = (source: Citation) =>
      (source.wholeBook && last < pages) ||
      (source.offset !== undefined && after !== undefined
        ? source.offset >= after
        : source.page > last) ||
      (boundary !== undefined && sourceEnd(source) > boundary)
    for (const id of ids) {
      if (id === target) continue
      const mark = this.storage.mark(this.bookId, id)
      if (!mark || later(mark) || markSources(mark).some(later)) continue
      let page = mark.page
      if (mark.offset !== undefined && start !== undefined && end !== undefined && filter.page) {
        if (mark.offset < start || mark.offset >= end) continue
        page = filter.page
      }
      let match = noteMatch(mark, filter, page)
      if (match === 'expand' && mark.canvas)
        match = noteMatch(mark, filter, page, this.storage.canvas(this.bookId, id, mark.canvas.key))
      if (match)
        throw new Error('Notes changed. Run list_notes and read_note again before editing.')
    }
  }

  private async copy(previous: Promise<string> | undefined, fromRevision: boolean) {
    if (previous) {
      await previous.catch(() => {})
      await rm(this.directory, { recursive: true, force: true, maxRetries: 3 })
    }
    this.abort.signal.throwIfAborted()
    const book = this.storage.book(this.bookId)
    let source = book
    if (fromRevision) {
      const saved = this.storage
        .history(this.grant.chatId)
        .findLast((m) => m.role === 'assistant' && m.bookId === book.id && m.revisionId)
      if (!saved?.revisionId) throw new Error('No saved separate revision in this chat.')
      source = this.storage.book(saved.revisionId)
      if (source.extension !== book.extension)
        throw new Error('The saved revision is in a different format.')
    }
    this.sourceEdit = book.editId
    const file = join(this.directory, 'Revision.' + book.extension)
    await mkdir(this.directory, { mode: 0o700 })
    await copyFile(this.storage.file(source.id, 'original'), file)
    return file
  }

  async prepare(turn = '', fromRevision = false) {
    this.abort.signal.throwIfAborted()
    // A follow-up must start with the actual current book. In particular a
    // rejected draft or a previous Save a Copy must never silently become it.
    if (this.turn !== turn || !this.draft) {
      this.turn = turn
      this.fromRevision = fromRevision
      this.draft = this.copy(this.draft, fromRevision)
    } else if (this.fromRevision !== fromRevision) {
      throw new Error('An edit with a different source is already in progress.')
    }
    const draft = this.draft
    try {
      const file = await draft
      this.abort.signal.throwIfAborted()
      return file
    } catch (e) {
      // Allow another prepare call after a missing or deleted saved revision.
      if (this.draft === draft) this.turn = undefined
      throw e
    }
  }

  async stage(inPlace = false, turn = ''): Promise<WritingTool> {
    if (!this.draft || this.turn !== turn) throw new Error('Prepare an editable copy first.')
    const file = await this.draft
    const data = await lstat(file)
    if (!data.isFile() || data.nlink !== 1 || !data.size)
      throw new Error('Expected an edited, regular book file.')
    const signal = this.abort.signal
    signal.throwIfAborted()
    if (this.storage.book(this.bookId).editId !== this.sourceEdit)
      throw new Error('The open book has changed. Prepare a fresh edit.')
    const result = await this.storage.stageRevision(this.bookId, file, signal, inPlace)
    if (!result.info)
      throw new Error(
        result.error ??
          (result.duplicate?.id === this.bookId
            ? 'The copy is unchanged.'
            : 'This edition is already in the library or being imported.'),
      )
    if (signal.aborted) {
      await this.storage.abandon(result.info.id)
      signal.throwIfAborted()
    }
    return {
      name: inPlace ? 'save_book_in_place' : 'save_book_revision',
      accessId: this.grant.id,
      info: result.info,
    }
  }

  commit(id: string) {
    this.abort.signal.throwIfAborted()
    const result = this.storage.commitBookEdit(this.bookId, id)
    this.sourceEdit = id
    return result
  }

  abandon(id: string) {
    return this.storage.abandon(id)
  }

  async revoke() {
    this.abort.abort()
    // An interrupted copy may still hold the file open on Windows. The
    // normal startup cleanup of Imports also removes abandoned drafts.
    if (!this.draft) return
    await this.draft.catch(() => {})
    await rm(this.directory, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
  }
}

// The model measures edges on the complete view_page image. Only the reader
// knows how to map that rectangle back to the source page.
export function pageArea(value: unknown): Box | undefined {
  if (!validCrop(value)) return
  const { left, top, right, bottom } = value
  return { x: left, y: top, w: right - left, h: bottom - top }
}

export function noteRequest(
  args: Record<string, unknown>,
  ask: Ask,
  limit: number,
  update = false,
): WritingTool {
  const valid = (value: unknown): value is number =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
  // The reader resolves this turn’s number against the same list used by read_note.
  const note = update && valid(args.note) ? args.note : undefined
  if (update && !note) throw new Error('Choose one note by number. If unclear, ask the reader.')
  if (!update && args.note !== undefined)
    throw new Error('Use update_note to edit an existing note.')
  const { text, append, find, quote, occurrence, color } = args
  const requestedPage = args.page === undefined ? ask.current.page : args.page
  if (append !== undefined && (!update || text !== undefined))
    throw new Error('Use append only in update_note, without text.')
  if (
    find !== undefined &&
    (!update ||
      typeof text !== 'string' ||
      typeof find !== 'string' ||
      !find.trim() ||
      find.length > 30000)
  )
    throw new Error(
      'Use find with replacement text and a unique excerpt of up to 30,000 characters.',
    )
  const content = append === undefined ? text : append
  if (
    !ask.fullAccess ||
    (((!update && args.canvas === undefined) || content !== undefined) &&
      (typeof content !== 'string' || (!content.trim() && !find) || content.length > 30000))
  )
    throw new Error('Use an accessible page and a canvas or note of 1 to 30,000 characters.')
  const canvas =
    args.canvas === undefined
      ? undefined
      : canvasEdits(
          args.canvas,
          update,
          ask.clips.map((c) => !!c.image),
        )
  if (color !== undefined && !highlightColors.some((c) => c === color))
    throw new Error('Choose a supported highlight color.')
  if (quote !== undefined && (typeof quote !== 'string' || !quote.trim() || quote.length > 512))
    throw new Error('Use a quote of 1 to 512 characters.')
  if (occurrence !== undefined && (!valid(occurrence) || !quote))
    throw new Error('Specify a positive occurrence with a quote.')
  const area = pageArea(args.area)
  if (args.area !== undefined) {
    if (!area)
      throw new Error('Use left < right and top < bottom, all between 0 and 1 on the page image.')
    if (args.reference !== undefined || quote !== undefined)
      throw new Error('Use only one anchor per note. Omit reference and quote for a page area.')
    if (!ask.allowBookSearch)
      throw new Error(
        'Page lookups are off. Enable Search the open book or use a selected area reference.',
      )
  }
  let reference = args.reference
  const noAnchor =
    reference === undefined && quote === undefined && !area && args.page === undefined
  if (noAnchor && !update) {
    const selections = ask.clips.flatMap((clip, i) =>
      isBookClip(clip) && clip.kind !== 'page' ? [i + 1] : [],
    )
    if (selections.length === 1) reference = selections[0]
    else if (selections.length > 1)
      throw new Error('Choose which selection to annotate by reference number.')
  }
  const clip = valid(reference) ? ask.clips[reference - 1] : undefined
  if (
    reference !== undefined &&
    (!clip ||
      !isBookClip(clip) ||
      quote !== undefined ||
      (args.page !== undefined && args.page !== clip.page))
  )
    throw new Error(
      'Choose one book reference, or supply a page and quote. External attachments cannot anchor a book note.',
    )
  const keepAnchor = update && noAnchor
  if (keepAnchor && content === undefined && color === undefined && !canvas)
    throw new Error('Specify a new anchor, note text, canvas or color.')
  const page = clip?.page ?? requestedPage
  if (!valid(page) || (page > limit && !(clip && isSelectedText(clip))))
    throw new Error('Choose an accessible page.')
  if (quote && !ask.allowBookSearch)
    throw new Error('Page lookups are off. Attach the selected text and use its reference number.')
  return {
    name: 'add_note',
    accessId: ask.fullAccess.id,
    page,
    ...(typeof text === 'string' && { text }),
    ...(typeof append === 'string' && { append }),
    ...(typeof find === 'string' && { find }),
    ...(note && { note }),
    ...(canvas && { canvas }),
    ...(keepAnchor && { keepAnchor: true }),
    ...(valid(reference) && { reference }),
    // History clips use media URLs. Keep the same resolved bytes as storage
    // and the paired tablet so subsequent edits share a single snapshot.
    ...(clip?.image && clip.kind !== 'page' && !clip.markId && { referenceImage: clip.image }),
    ...(typeof quote === 'string' && { quote }),
    ...(area && { area }),
    ...(valid(occurrence) && { occurrence }),
    ...(color !== undefined && { color: color as HighlightColor }),
  }
}
