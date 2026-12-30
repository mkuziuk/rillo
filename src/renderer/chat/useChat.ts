import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  Ask,
  BookLookup,
  Chat,
  ChatEvent,
  ChatVisual,
  Citation,
  Clip,
  CodexStatus,
  FullAccess,
  Mark,
  Message,
  ReferenceFolder,
  ReferenceSource,
} from '../../shared/model'
import { clean, errorMessage, isBookClip } from '../../shared/model'
import { markSources } from '../../shared/noteSources'
import { clipSources, sourceLimits } from '../../shared/bookContext'
import { useApp } from '../state'
import { useDraft } from './useDraft'
import { useCurrent } from '../components/UI'
import { useUpdates } from '../components/UpdateCenter'
import type { BookPages, ReadingState, ViewPort } from '../reader/viewer'
import { bookPageLimits } from '../reader/viewer'
import { saveInPlace, saveNote, saveRevision, type PutNote } from './writing'
import { chosenNote, consultNotes, noteChoices, savedNotes, type NoteAccess } from './notes'
import { consultReference } from './reference'
import { streamBlocks } from './stream'
import { visualLayout } from './ChatVisual'
import {
  canAttach,
  citationsFor,
  clipAt,
  consultBook,
  contentsFor,
  maxClips,
  resolveOptions,
  withinLimit,
} from './context'
import { priorTurns, replySources } from './history'

type ActiveTurn = {
  id: string
  sourceEditId?: string
  chatId: string
  model: string
  images: boolean
  anchors: Map<number, Citation>
  clips: Clip[]
  lookups: BookLookup[]
  fullId?: string
  notes?: NoteAccess
  revisionId?: string
  bookEditId?: string
  noteIds?: string[]
  folderId?: string
  referenceSources: ReferenceSource[]
  limit: number
  outline?: ReturnType<typeof contentsFor>
  sources: Citation[]
  controller: AbortController
  port: BookPages
  chapters: ReadingState['chapters']
  sharing: boolean
  sent: boolean
  answer: string
  visuals?: ChatVisual[]
  shown: string
  stream: (text: string) => void
}
type Working = { status: string; answer: string; visuals?: ChatVisual[] }
type Access = ReferenceFolder | FullAccess
const revokeAccess = (grant: Access) =>
  'full' in grant
    ? window.rillo.disableFullAccess(grant.id)
    : window.rillo.disconnectReferenceFolder(grant.id)

function turnSources(turn: ActiveTurn, citations: Citation[] = []) {
  return sourceLimits([
    ...turn.sources,
    ...turn.lookups.flatMap((entry) => entry.locations),
    ...citations,
  ])
}

function replyMessage(
  turn: ActiveTurn,
  bookId: string,
  answer: string,
  interrupted: boolean,
  detached = false,
): Message | undefined {
  const text =
    answer ||
    (turn.bookEditId
      ? 'Book updated in place.'
      : turn.noteIds?.length
        ? 'Note saved in Rillo.'
        : '')
  if (!text && !turn.visuals?.length) return
  // The reader can already be detached at teardown. Keep the anchors and
  // ranges collected before that, including lookups the answer didn't cite.
  const citations = citationsFor(text, turn.limit, turn.anchors, detached ? undefined : turn.port)
  return {
    role: 'assistant',
    id: turn.id,
    chatId: turn.chatId,
    bookId,
    text,
    visuals: turn.visuals,
    time: Date.now(),
    model: turn.model,
    sourceEditId: turn.sourceEditId,
    revisionId: turn.revisionId,
    bookEditId: turn.bookEditId,
    noteIds: turn.noteIds,
    noteChoices: interrupted ? undefined : noteChoices(text, turn.notes?.notes, turn.noteIds),
    lookups: turn.lookups.length ? turn.lookups : undefined,
    referenceSources: turn.referenceSources.length ? turn.referenceSources : undefined,
    interrupted,
    citations,
    sources: turnSources(turn, citations),
  }
}

export function useChat(
  bookId: string,
  reading: ReadingState,
  port: ViewPort,
  resetDraft: () => void,
  putNote: PutNote,
  marks: Mark[],
) {
  const app = useApp()
  const writing = useCurrent({ app, putNote, marks })
  const { update } = app
  const draft = useDraft(bookId)
  const { flush, restore } = draft
  const selected = useRef(app.opened?.chatId)
  const {
    library: { settings },
    error,
    alert,
  } = app
  const [service, setService] = useState<CodexStatus>()
  const selection = resolveOptions(service?.models ?? [], draft.options ?? settings.chat)
  const [chats, setChats] = useState<Chat[]>([])
  const [chat, setChat] = useState<Chat>()
  const pending = useCurrent({ chat, value: draft.value })
  const [grant, setGrant] = useState<Access>()
  const folder = grant && !('full' in grant) ? grant : undefined
  const fullAccess = grant && 'full' in grant ? grant : undefined
  const [messages, setMessages] = useState<Message[]>([])
  const [opening, setOpening] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [loadAttempt, setLoadAttempt] = useState(0)
  // An unread draft may still be the only copy of an unsent first question.
  // Keep the composer and chat switching locked until it has been restored.
  const switching = opening !== 'ready'
  const [working, setWorking] = useState<Working>()
  const [problem, setProblem] = useState('')
  const active = useRef<ActiveTurn | undefined>(undefined)
  const liveReply = useRef('')
  // Resolve on copy or save, so old answers inherit their question and
  // streaming answers include any lookups already made by the live turn.
  const sourcesForReply = useCallback(
    (id: string) => {
      const turn = active.current
      if (turn?.id === id) return turnSources(turn)
      return (
        replySources(messages, port.bookEnd, writing.current.marks, reading.editId).replies.get(
          id,
        ) ?? [port.bookEnd]
      )
    },
    [messages, port, reading.editId, writing],
  )
  const updating = useUpdates().state?.codex.phase === 'installing'
  const connected = !updating && !!(service?.connected && selection)
  const openVersion = useRef(0)
  const page = reading.position.page
  const { preventSpoilers, toPage, limit } = bookPageLimits(app.opened, reading)

  async function requestAccess(full: boolean, remember = false) {
    const id = selected.current
    if (!id || switching || active.current || fullAccess) return
    const version = openVersion.current
    try {
      const chosen = full
        ? await window.rillo.enableFullAccess(bookId, id)
        : await window.rillo.chooseReferenceFolder(bookId, id, remember)
      if (!chosen) return
      if (version !== openVersion.current || active.current) {
        await revokeAccess(chosen)
        return
      }
      setGrant(chosen)
    } catch (e) {
      error(e)
    }
  }
  function disconnectAccess() {
    if (active.current) stop()
    if (grant) void window.rillo.forgetChatAccess(bookId, grant.chatId).catch(error)
    setGrant(undefined)
  }
  useEffect(() => {
    if (!grant) return
    return () => {
      void revokeAccess(grant).catch(error)
    }
  }, [grant, error])

  const [attempt, retryConnection] = useState(0)
  function connect() {
    setService(undefined)
    retryConnection((n) => n + 1)
  }

  // Changing Full access replaces the CLI process. A pending model lookup
  // belongs to the old process and must not leave the new chat disconnected.
  // A completed catalog is still usable. The main process rechecks the
  // chosen model in the new CLI before sending any question.
  useEffect(() => {
    if (switching || connected) return
    setService(undefined)
    if (updating) return
    let live = true
    window.rillo
      .models()
      .then((status) => {
        if (live) setService(status)
      })
      .catch((e) => {
        if (live) setService({ models: [], connected: false, problem: errorMessage(e) })
      })
    return () => {
      live = false
    }
  }, [switching, connected, updating, fullAccess?.id, attempt])

  const changeChat = useCallback(
    async (next?: Chat, id: string = next?.id ?? crypto.randomUUID()) => {
      if (active.current) return
      flush()
      const version = ++openVersion.current
      liveReply.current = ''
      setGrant(undefined)
      setOpening('loading')
      try {
        if (selected.current !== id) {
          // A first question can have a draft before there are any messages.
          // Keep it reachable if the reader explicitly switches conversations.
          if (selected.current && !pending.current.chat && pending.current.value.trim()) {
            const unsent = {
              id: selected.current,
              bookId,
              title: clean(pending.current.value).slice(0, 100),
              updated: Date.now(),
            }
            await window.rillo.saveChat(unsent)
            if (version !== openVersion.current) return
            setChats((old) => [unsent, ...old.filter((c) => c.id !== unsent.id)])
          }
          await update({ type: 'edit', ids: [bookId], changes: { chatId: id } })
          if (version !== openVersion.current) return
        }
        selected.current = id
        const history = next ? await window.rillo.history(next.id) : []
        if (version !== openVersion.current) return
        const state = await window.rillo.openChatState(bookId, id)
        if (version !== openVersion.current) {
          if (state.grant) void revokeAccess(state.grant).catch(error)
          return
        }
        restore(id, state.draft)
        setGrant(state.grant)
        if (state.warning) error(new Error(state.warning))
        setChat(next)
        setMessages(history)
        const last = history.at(-1)
        setProblem(last?.role === 'user' || last?.interrupted ? 'Reply stopped.' : '')
        setOpening('ready')
      } catch (e) {
        if (version !== openVersion.current) return
        setOpening('failed')
        error(e)
      }
    },
    [error, bookId, update, flush, restore, pending],
  )

  useEffect(() => {
    let live = true
    window.rillo
      .chats(bookId)
      .then((list) => {
        if (!live) return
        setChats(list)
        const id = selected.current
        const next = id ? list.find((c) => c.id === id) : list.at(0)
        void changeChat(next, id)
      })
      .catch((e) => {
        if (live) {
          error(e)
          setOpening('failed')
        }
      })
    return () => {
      live = false
      openVersion.current++
    }
  }, [bookId, changeChat, error, loadAttempt])

  async function renameChat(target: Chat, title: string) {
    const value = clean(title).slice(0, 100)
    if (!value || active.current) return
    const next = { ...target, title: value }
    try {
      await window.rillo.saveChat(next)
      setChats((list) => list.map((c) => (c.id === next.id ? next : c)))
      if (chat?.id === next.id) setChat(next)
    } catch (e) {
      error(e)
    }
  }

  async function removeChat(target: Chat) {
    if (active.current) return
    try {
      if (target.id === chat?.id) flush()
      await window.rillo.deleteChat(target.id)
      const list = chats.filter((c) => c.id !== target.id)
      setChats(list)
      if (target.id === chat?.id) {
        resetDraft()
        await changeChat(list.at(0))
      }
    } catch (e) {
      error(e)
    }
  }

  function complete(event: ChatEvent) {
    const turn = active.current
    if (!turn || turn.id !== event.id) return
    if (event.type === 'delta') {
      if (!turn.answer) setWorking({ answer: '', status: 'Answering…', visuals: turn.visuals })
      turn.answer = event.text
      turn.stream(event.text)
      return
    }
    if (event.type === 'status' || event.type === 'visual') {
      if (event.type === 'visual') turn.visuals = [...(turn.visuals ?? []), event.visual]
      setWorking({
        status: event.type === 'status' ? event.text : 'Answering…',
        answer: turn.shown,
        visuals: turn.visuals,
      })
      return
    }
    active.current = undefined
    turn.controller.abort()
    setWorking(undefined)
    if (event.type === 'error') setProblem(event.text)
    else if (event.type === 'stopped') setProblem('Reply stopped.')
    const text = event.type === 'result' ? event.text : turn.answer
    const result = replyMessage(turn, bookId, text, event.type !== 'result')
    if (!result) return
    setMessages((old) => [...old, result])
    void window.rillo.saveMessage(result).catch(error)
  }
  const receive = useCurrent(complete)
  useEffect(() => {
    const off = window.rillo.onChat((event) => receive.current(event))
    const detach = window.rillo.onTool(async (request) => {
      const turn = active.current
      if (!turn || request.requestId !== turn.id || request.bookId !== bookId) return
      const { port, limit, outline, controller, images, anchors } = turn
      try {
        const { tool } = request
        if ('accessId' in tool) {
          if (
            !turn.fullId ||
            !turn.notes ||
            tool.accessId !== turn.fullId ||
            writing.current.app.opened?.id !== bookId
          )
            return
          const { app, putNote } = writing.current
          if (tool.name === 'list_notes' || tool.name === 'read_note') {
            const result = await consultNotes(tool, turn.notes)
            window.rillo.answerTool(request.callId, result)
            return
          }
          let text: string
          let image: string | undefined
          if (tool.name === 'add_note') {
            const mark = await saveNote(
              tool,
              app,
              turn.notes,
              turn.chapters,
              putNote,
              request.callId,
              controller.signal,
              turnSources(turn),
            )
            turn.noteIds = [...new Set([...(turn.noteIds ?? []), mark.id])]
            const page = port.pageFor(mark)
            turn.sources.push(...markSources(mark))
            text =
              (tool.note ? 'Updated the same note' : 'Saved a note') +
              ' in Rillo on page ' +
              page +
              (mark.quote
                ? ' at “' + mark.quote.slice(0, 200) + '”.'
                : tool.area
                  ? ' on the requested page area.'
                  : mark.image
                    ? ' on the selected image.'
                    : '.')
            if (tool.canvas && mark.canvas) {
              text += ' Canvas saved. ' + mark.canvas.description.slice(0, 3200)
              if (images) image = mark.canvas.preview
            }
            app.alert('Note saved on page ' + page)
          } else if (tool.name === 'save_book_in_place') {
            await saveInPlace(tool, request.callId, app, controller.signal)
            turn.bookEditId = tool.info.id
            text =
              'Updated the open book in place in Rillo. Same title, notes and chat. No separate book was created. Undo is available in this chat.'
            app.alert('Book updated in place')
          } else {
            const revision = await saveRevision(tool, app, controller.signal)
            turn.revisionId = revision.id
            text =
              'Saved the revised edition “' +
              revision.title +
              '” on the shelf. The original is unchanged.'
            app.alert({
              message: 'Revised edition saved',
              action: 'Open revision',
              onAction: () => app.openBook(revision),
            })
          }
          if (active.current === turn) window.rillo.answerTool(request.callId, { text, image })
          return
        }
        if (tool.name === 'reference' || tool.name === 'attachment') {
          if (tool.name === 'reference' && tool.folderId !== turn.folderId) return
          let lookup
          if (tool.name === 'attachment') {
            const clip = turn.clips[tool.reference - 1]
            const doc = clip?.document
            if (clip?.kind !== 'file' || !doc) throw new Error('Choose an attached document.')
            const bytes =
              doc.bytes?.slice() ??
              (await window.rillo.chatDocument(bookId, turn.chatId, doc.hash!))
            controller.signal.throwIfAborted()
            lookup = {
              name: 'reference' as const,
              folderId: '',
              file: { name: clip.label, bytes },
              action: tool.action,
            }
          } else lookup = tool
          const result = await consultReference(lookup, controller.signal, (source) => {
            if (tool.name === 'attachment') source.attachment = tool.reference
            const previous = turn.referenceSources.find(
              (s) => s.name === source.name && s.attachment === source.attachment,
            )
            if (previous)
              previous.pages = [...new Set([...previous.pages, ...source.pages])].sort(
                (a, b) => a - b,
              )
            else turn.referenceSources.push(source)
          })
          if (active.current === turn) window.rillo.answerTool(request.callId, result)
          return
        }
        if (!turn.sharing) return
        const result = await consultBook(tool, {
          port,
          last: limit,
          contents: outline?.text ?? '',
          signal: controller.signal,
          images,
          anchors,
          record: (entry) => {
            if (entry.kind === 'contents' && outline) turn.sources.push(...outline.extra)
            turn.lookups.push(entry)
          },
        })
        if (active.current === turn) window.rillo.answerTool(request.callId, result)
      } catch (e) {
        if (active.current === turn)
          window.rillo.answerTool(request.callId, {
            text: 'Rillo could not complete this request. ' + errorMessage(e),
            error: true,
          })
      }
    })
    const leave = () => {
      const turn = active.current
      if (!turn) return
      active.current = undefined
      turn.controller.abort()
      if (turn.sent) void window.rillo.stop(turn.id).catch(() => {})
      const partial = replyMessage(turn, bookId, turn.answer, true, true)
      if (partial) void window.rillo.saveMessage(partial).catch(error)
    }
    window.addEventListener('beforeunload', leave)
    return () => {
      off()
      detach()
      window.removeEventListener('beforeunload', leave)
      leave()
    }
  }, [bookId, receive, error, writing])

  function stop() {
    const turn = active.current
    if (!turn) return
    if (turn.sent) {
      void window.rillo.stop(turn.id).catch(error)
      return
    }
    // During page capture there is no new message to retry. Keep the draft
    // and don't let Try again accidentally resubmit an earlier question.
    active.current = undefined
    turn.controller.abort()
    setWorking(undefined)
    setProblem('')
  }

  async function ask(
    input: string,
    attachments: Clip[],
    usePage: boolean,
    onSent: (id: string, references: Clip[]) => void,
    retry?: Message,
  ) {
    const question = input.trim()
    // Explicitly pasted words are part of the reader's question. Keep
    // their limits for subsequent automatic history and saved answers.
    const questionSources = retry
      ? retry.sources
      : input === draft.value && draft.textSources
        ? sourceLimits(draft.textSources.flatMap((range) => range.sources))
        : undefined
    if (switching || active.current || !question || !selection || !connected) return
    if (reading.editId !== app.opened?.editId)
      return alert({ message: 'Wait for the updated book to open, then try again.', error: true })
    const { model, options } = selection
    const layout = visualLayout()
    const now = Date.now()
    const next: Chat = chat
      ? { ...chat, ...(!messages.length && { title: clean(question).slice(0, 100) }), updated: now }
      : {
          id: selected.current!,
          bookId,
          title: clean(question).slice(0, 100),
          updated: now,
        }
    const controller = new AbortController()
    const pages = port.snapshot(controller.signal, limit)
    const turn: ActiveTurn = {
      id: crypto.randomUUID(),
      sourceEditId: reading.editId,
      chatId: next.id,
      controller,
      model: model.name,
      images: model.images,
      anchors: new Map(),
      clips: [],
      lookups: [],
      fullId: fullAccess?.id,
      folderId: folder?.id,
      referenceSources: [],
      limit,
      port: pages,
      chapters: reading.chapters,
      outline: settings.allowBookSearch ? contentsFor(reading, limit, pages) : undefined,
      sources: [],
      sharing: settings.allowBookSearch,
      sent: false,
      answer: '',
      shown: '',
      stream: streamBlocks(controller.signal, (answer) => {
        if (active.current !== turn) return
        turn.shown = answer
        setWorking({ answer, status: 'Answering…', visuals: turn.visuals })
      }),
    }
    setProblem('')
    setWorking({ answer: '', status: 'Preparing context…' })
    active.current = turn
    liveReply.current = turn.id
    try {
      const context = retry
        ? messages.slice(
            0,
            messages.findIndex((m) => m.id === retry.id),
          )
        : messages
      // Only a conversation with both permissions can discuss a page that
      // no longer exists. Live requests always use the current snapshot.
      const allowUnavailable = !!fullAccess && !preventSpoilers
      const previous = priorTurns(context, pages, limit, {
        currentEdit: reading.editId,
        allowUnavailable,
        marks,
      })
      const reply = context.at(-1)
      const choice = fullAccess
        ? chosenNote(question, reply?.role === 'assistant' ? reply.noteChoices : undefined)
        : undefined
      let references = attachments
      if (choice) {
        // A label alone is not an edit request. Only continue a question
        // and answer that Codex can still see under the current page limit.
        const request = context.at(-2)
        if (request?.role !== 'user' || request.sourceEditId !== reading.editId)
          throw new Error('The book changed. Select the passage and describe the edit again.')
        if (!reply || !previous.includes(request) || !previous.includes(reply))
          throw new Error(
            'The original question or selection is outside the current page limit. Open its page or describe the edit again.',
          )
        // A retry already has its saved references. Otherwise restore book
        // selections in order, retaining files only while still attached.
        if (!retry) {
          references = (request.clips ?? []).flatMap((clip, index) => {
            const kept = attachments.find(
              (c) => c.sentWith?.id === request.id && c.sentWith.index === index,
            )
            if (kept) return [kept]
            return isBookClip(clip) ? [clip] : []
          })
          references.push(...attachments.filter((clip) => clip.sentWith?.id !== request.id))
          if (references.length > maxClips)
            throw new Error('Too many references. Remove a pin or describe the edit again.')
        }
      }
      const clips = references.map(({ pinned, sentWith, ...clip }) => previous.resolveClip(clip))
      if (choice && clips.some((clip) => !withinLimit(clip, pages, limit)))
        throw new Error(
          'The original selection is outside the current page limit. Open its page or describe the edit again.',
        )
      if (!choice && usePage && !clips.length) {
        for (let n = page; n <= toPage; n++) {
          if (turn !== active.current) return
          clips.push(await pages.getPage(n))
        }
      }
      if (turn !== active.current) return
      if (clips.some((clip) => !canAttach(clip, pages, limit, allowUnavailable)))
        throw new Error(
          preventSpoilers
            ? 'Avoid spoilers is on. A reference extends past the current page. Remove it or open the later page.'
            : 'A reference is no longer available in this book. Remove it to continue.',
        )
      if (!model.images && clips.some((c) => c.image))
        throw new Error('Choose a model with image support for this reference.')
      for (const [i, clip] of clips.entries())
        if (isBookClip(clip)) clips[i] = clipAt(clip, pages.pageFor(clip))
      turn.clips = clips
      for (const clip of clips.filter(isBookClip))
        turn.anchors.set(clip.page, {
          page: clip.page,
          offset: clip.offset,
          endOffset: clip.endOffset,
          span: clip.span,
          boxes: clip.boxes,
          query: clip.query,
        })
      const readAt = { page, offset: reading.position.offset ?? pages.locationFor(page).offset }
      if (!turn.anchors.has(page)) turn.anchors.set(page, readAt)
      turn.sources = [
        readAt,
        ...(questionSources ?? []),
        ...clips.flatMap(clipSources),
        ...previous.sources,
        ...(turn.outline?.prompt ?? []),
      ]
      // Only include chosen or chat-saved notes up front. Full access can
      // look up other notes on demand without sending them on every question.
      let notes: Ask['notes']
      if (fullAccess) {
        turn.notes = {
          bookId,
          choice,
          port: pages,
          last: limit,
          clips,
          notes: [],
          images: turn.images,
          get visuals() {
            return [...previous.visuals, ...(turn.visuals ?? [])]
          },
          get marks() {
            return writing.current.marks
          },
          shared: (mark) => turn.sources.push(...markSources(mark)),
          record: (entry) => turn.lookups.push(entry),
        }
        notes = savedNotes(turn.notes, context)
      }
      const request: Ask = {
        notes,
        id: turn.id,
        bookId,
        editId: reading.editId,
        options,
        question,
        visualLayout: layout,
        clips,
        current: reading.position,
        lastVisible: toPage,
        history: previous.history,
        contents: turn.outline?.text ?? '',
        preventSpoilers,
        allowBookSearch: turn.sharing,
        folder: folder && { id: folder.id, chatId: next.id },
        fullAccess,
      }
      const user: Message = retry ?? {
        role: 'user',
        text: question,
        readAt,
        sourceEditId: turn.sourceEditId,
        sources: questionSources,
        clips,
        bookId,
        chatId: next.id,
        id: crypto.randomUUID(),
        time: now,
      }
      if (retry) await window.rillo.saveChat(next)
      const saved = retry ?? (await window.rillo.saveMessage(user, next))
      if (!retry && saved.clips) request.clips = saved.clips
      if (turn !== active.current) return
      if (!draft.options) draft.setOptions(options)
      setChat(next)
      setChats((old) => [next, ...old.filter((c) => c.id !== next.id)])
      if (!retry) setMessages((old) => [...old, saved])
      onSent(saved.id, references)
      setWorking({ answer: '', status: 'Thinking…' })
      turn.sent = true
      await window.rillo.ask(request)
    } catch (e) {
      if (turn !== active.current) return
      if (turn.sent) complete({ id: turn.id, type: 'error', text: errorMessage(e) })
      else {
        turn.controller.abort()
        active.current = undefined
        setWorking(undefined)
        alert({ message: errorMessage(e), error: true })
      }
    }
  }

  return {
    chats,
    chat,
    folder,
    draft,
    chooseFolder: (remember: boolean) => requestAccess(false, remember),
    disconnectFolder: disconnectAccess,
    fullAccess,
    enableFullAccess: () => requestAccess(true),
    disconnectFullAccess: disconnectAccess,
    messages,
    sourcesForReply,
    liveReply: liveReply.current,
    changeChat,
    removeChat,
    renameChat,
    switching,
    loadFailed: opening === 'failed',
    retryLoad: () => {
      setOpening('loading')
      setLoadAttempt((n) => n + 1)
    },
    working,
    problem,
    service,
    updating,
    connect,
    connected,
    selection,
    ask,
    stop,
    preventSpoilers,
    setPreventSpoilers: (preventSpoilers: boolean) =>
      void update({ type: 'edit', ids: [bookId], changes: { preventSpoilers } }),
    limit,
    toPage,
  }
}

export type ChatSession = ReturnType<typeof useChat>
