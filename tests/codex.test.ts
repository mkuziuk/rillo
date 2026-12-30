import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { WritingSession, noteRequest } from '../src/main/writing'
import type { Storage } from '../src/main/storage'
import { Codex } from '../src/main/codex'
import type { Ask, Book, ChatEvent, Mark } from '../src/shared/model'

vi.mock('node:child_process', () => ({ spawn: vi.fn() }))

const ask: Ask = {
  id: 'first',
  bookId: 'book',
  options: { model: 'one', effort: 'low', speed: 'default' },
  question: 'What is on this page?',
  clips: [],
  current: { page: 1, pages: 3, chapter: 'Example', fraction: 0 },
  history: [],
  allowBookSearch: true,
  preventSpoilers: false,
  contents: 'Example',
}
const book = { title: 'The coast', author: 'Eve' } as Book
const models = [
  {
    model: 'one',
    displayName: 'One',
    isDefault: true,
    defaultReasoningEffort: 'low',
    supportedReasoningEfforts: [{ reasoningEffort: 'low' }],
  },
]

function transport() {
  const stdin = new PassThrough()
  const stdout = new PassThrough()
  const stderr = new PassThrough()
  const hanging = new Set<string>()
  const methods: string[] = []
  const kill = vi.fn(() => true)
  const child = Object.assign(new EventEmitter(), {
    stdin,
    stdout,
    stderr,
    kill,
    exitCode: null,
    signalCode: null,
  }) as unknown as ChildProcessWithoutNullStreams
  let thread = 0
  stdin.on('data', (buffer) => {
    const { id, method } = JSON.parse(buffer.toString())
    methods.push(method)
    if (!id || hanging.has(method)) return
    const result =
      method === 'model/list'
        ? { data: models }
        : method === 'account/read'
          ? { account: {}, requiresOpenaiAuth: true }
          : method === 'thread/start'
            ? { thread: { id: 'thread-' + ++thread } }
            : method === 'turn/start'
              ? { turn: { id: 'turn-' + thread } }
              : {}
    stdout.write(JSON.stringify({ id, result }) + '\n')
  })
  const finish = (n: number, text: string) =>
    stdout.write(
      JSON.stringify({
        method: 'turn/completed',
        params: {
          threadId: 'thread-' + n,
          turn: { id: 'turn-' + n, status: 'completed', items: [{ type: 'agentMessage', text }] },
        },
      }) + '\n',
    )
  return { child, kill, hanging, methods, finish, stdout }
}

describe('Codex process recovery', () => {
  let cwd: string
  let codex: Codex
  let events: ChatEvent[]
  let calls: string[]
  let server: ReturnType<typeof transport>
  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), 'rillo-codex-'))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    vi.stubEnv('RILLO_CODEX', process.execPath)
    events = []
    calls = []
    server = transport()
    vi.mocked(spawn).mockReset().mockReturnValue(server.child)
    codex = new Codex(
      cwd,
      (event) => events.push(event),
      (request) => calls.push(request.callId),
      async () => ({ height: 200, warnings: [] }),
    )
  })
  afterEach(() => {
    codex.close()
    vi.useRealTimers()
    vi.unstubAllEnvs()
    rmSync(cwd, { force: true, recursive: true })
  })

  it('rejects a fabricated full-access flag before even launching the CLI', async () => {
    const fullAccess = { full: true as const, id: 'forged', chatId: 'chat' }
    await expect(codex.ask({ ...ask, fullAccess }, book)).rejects.toThrow('Full access is off')
    expect(spawn).not.toHaveBeenCalled()
  })

  it('rejects a page snapshot from an edit that has just been undone', async () => {
    await expect(codex.ask({ ...ask, editId: 'old' }, book)).rejects.toThrow('book changed')
    await expect(codex.ask(ask, { ...book, editId: 'new' })).rejects.toThrow('book changed')
    expect(spawn).not.toHaveBeenCalled()
  })

  it('checks book, chat and token, and never reuses a full-access CLI in a normal conversation', async () => {
    const storage = { chats: () => [{ id: 'chat' }] } as unknown as Storage
    const session = new WritingSession(storage, ask.bookId, 'chat', join(cwd, 'draft'))
    const fullAccess = codex.enableWriting(session)
    for (const invalid of [
      { bookId: 'other', fullAccess },
      { fullAccess: { ...fullAccess, chatId: 'other' } },
      { fullAccess: { ...fullAccess, id: 'replaced' } },
      { fullAccess, folder: { id: 'folder', chatId: 'chat' } },
    ])
      await expect(codex.ask({ ...ask, ...invalid }, book)).rejects.toThrow('Full access is off')
    expect(spawn).not.toHaveBeenCalled()
    await codex.ask({ ...ask, fullAccess }, book)
    expect(vi.mocked(spawn).mock.calls[0][1]).toContain('features.shell_tool=true')
    server.finish(1, 'OK')
    const replacement = transport()
    vi.mocked(spawn).mockReturnValue(replacement.child)
    await codex.ask({ ...ask, id: 'limited' }, book)
    expect(server.kill).toHaveBeenCalledOnce()
    expect(vi.mocked(spawn).mock.calls[1][1]).toContain('features.shell_tool=false')
    replacement.finish(1, 'Limited')
    await expect(codex.ask({ ...ask, fullAccess }, book)).rejects.toThrow('Full access is off')
  })

  it('requires the latest successful search at commit unless the reader chose the note', async () => {
    const storage = { chats: () => [{ id: 'chat' }] } as unknown as Storage
    const fullAccess = codex.enableWriting(
      new WritingSession(storage, ask.bookId, 'chat', join(cwd, 'draft')),
    )
    const note = { page: 1, quote: '', note: 'Lecture 3' }
    await codex.ask({ ...ask, fullAccess, notes: [note, { ...note, selected: true }] }, book)
    let sequence = 0
    const request = (tool: string, args: object) => {
      const params = { threadId: 'thread-1', tool, arguments: args }
      const index = calls.length
      server.stdout.write(
        JSON.stringify({ id: 500 + ++sequence, method: 'item/tool/call', params }) + '\n',
      )
      return calls[index]
    }
    const edit = (number = 1) => {
      const id = request('update_note', { note: number, append: 'Solved' })
      return () => codex.claimNote({ id }, { bookId: ask.bookId } as Mark)
    }
    const pending = edit()
    codex.answer(request('list_notes', { page: 1 }), { text: 'Two matches' })
    expect(pending).toThrow('list_notes')
    expect(request('list_notes', { query: 'x'.repeat(257), exact: true })).toBeUndefined()
    expect(edit()).toThrow('list_notes')
    expect(edit(2)).not.toThrow()
    const listing = request('list_notes', { query: 'Lecture' })
    const premature = edit()
    codex.answer(listing, { text: 'One match' })
    expect(premature).toThrow('list_notes')
    const current = edit()
    expect(current).not.toThrow()
    expect(current).toThrow('no longer active')

    while (sequence < 22) request('read_note', { note: 1 })
    const chosen = edit(2)
    const last = edit()
    expect(request('list_notes', {})).toBeUndefined()
    expect(last).toThrow('list_notes')
    expect(chosen).not.toThrow()
  })

  it('rejects a pending note write if an in-place book edit commits during a tablet gesture', async () => {
    const storage = {
      chats: () => [{ id: 'chat' }],
      commitBookEdit: vi.fn(),
    } as unknown as Storage
    const session = new WritingSession(storage, ask.bookId, 'chat', join(cwd, 'draft'))
    const fullAccess = codex.enableWriting(session)
    vi.spyOn(session, 'stage').mockResolvedValue({
      name: 'save_book_in_place',
      accessId: fullAccess.id,
      info: { id: 'shorter', name: 'Coast.pdf', format: 'pdf', extension: 'pdf', size: 100 },
    })
    const note = { page: 1, quote: '', note: 'Lecture 3', selected: true }
    await codex.ask({ ...ask, fullAccess, notes: [note] }, book)
    const request = (id: number, tool: string, args: object) => {
      const params = { threadId: 'thread-1', tool, arguments: args }
      server.stdout.write(JSON.stringify({ id, method: 'item/tool/call', params }) + '\n')
    }
    request(501, 'update_note', { note: 1, page: 3 })
    request(502, 'save_book_in_place', {})
    await vi.advanceTimersByTimeAsync(0)
    expect(calls).toHaveLength(2)
    codex.commitBookEdit(calls[1])
    expect(storage.commitBookEdit).toHaveBeenCalledWith(ask.bookId, 'shorter')
    const target = { bookId: ask.bookId, page: 3 } as Mark
    expect(() => codex.claimNote({ id: calls[0] }, target)).toThrow('book changed')
  })

  it.each(['revoke', 'close'])(
    'flushes a live shell interrupt on %s and isolates the next CLI',
    async (action) => {
      const storage = { chats: () => [{ id: 'chat' }] } as unknown as Storage
      const session = new WritingSession(storage, ask.bookId, 'chat', join(cwd, 'draft'))
      const fullAccess = codex.enableWriting(session)
      await codex.ask({ ...ask, fullAccess }, book)
      if (action === 'close') await codex.close()
      else await codex.disableWriting(fullAccess.id)
      expect(server.methods).toContain('turn/interrupt')
      expect(server.child.stdin.writableEnded).toBe(true)
      expect(server.kill).not.toHaveBeenCalled()
      expect(events).toEqual([{ type: 'stopped', id: 'first' }])
      await expect(codex.ask({ ...ask, fullAccess }, book)).rejects.toThrow('Full access is off')
      const replacement = transport()
      vi.mocked(spawn).mockReturnValue(replacement.child)
      await codex.ask({ ...ask, id: 'limited' }, book)
      expect(vi.mocked(spawn).mock.calls[1][1]).toContain('features.shell_tool=false')
      await vi.advanceTimersByTimeAsync(500)
      expect(server.kill).toHaveBeenCalledOnce()
      server.finish(1, 'Ignore this')
      await vi.advanceTimersByTimeAsync(1600)
      expect(server.kill).toHaveBeenLastCalledWith('SIGKILL')
      expect(replacement.kill).not.toHaveBeenCalled()
      replacement.finish(1, 'Limited')
      expect(events).toHaveLength(2)
      expect(events[1]).toMatchObject({ id: 'limited', type: 'result', text: 'Limited' })
    },
  )

  it('limits notes to valid pages and preserves Markdown formatting', () => {
    const signed = { ...ask, fullAccess: { full: true as const, id: 'access', chatId: 'chat' } }
    const text = '    code block  '
    expect(noteRequest({ text }, signed, 2)).toEqual({
      name: 'add_note',
      text,
      page: 1,
      accessId: 'access',
    })
    for (const args of [
      { text, page: 0 },
      { text, page: 1.5 },
      { text, page: 3 },
      { text: '  ' },
      { text: 'x'.repeat(30001) },
    ])
      expect(() => noteRequest(args, signed, 2)).toThrow()
    expect(() => noteRequest({ text }, ask, 2)).toThrow()
  })

  it('restarts a hung model catalog on reconnect, even if the original process exits late', async () => {
    server.hanging.add('model/list')
    const result = codex.models()
    await vi.advanceTimersByTimeAsync(30001)
    expect(await result).toMatchObject({
      connected: false,
      problem: expect.stringContaining('model/list'),
    })
    expect(server.kill).toHaveBeenCalledTimes(1)
    const replacement = transport()
    vi.mocked(spawn).mockReturnValue(replacement.child)
    expect(await codex.models(true)).toMatchObject({ connected: true })
    server.child.emit('exit', 1)
    expect((await codex.models()).connected).toBe(true)
    expect(spawn).toHaveBeenCalledTimes(2)
    expect(replacement.kill).not.toHaveBeenCalled()
  })

  it('cleans up a broken pipe and gets a fresh CLI on the next question', async () => {
    expect((await codex.models()).connected).toBe(true)
    await codex.ask(ask, book)
    server.child.stdin.emit('error', new Error('Broken pipe'))
    expect(events).toMatchObject([{ id: ask.id, type: 'error', text: 'Broken pipe' }])
    expect(server.kill).toHaveBeenCalledOnce()
    const next = transport()
    vi.mocked(spawn).mockReturnValue(next.child)
    await codex.ask({ ...ask, id: 'second' }, book)
    next.finish(1, 'A second answer')
    expect(events.at(-1)).toMatchObject({ id: 'second', type: 'result', text: 'A second answer' })
    expect(spawn).toHaveBeenCalledTimes(2)
  })

  it('ends a stalled turn start and surfaces a single actionable error', async () => {
    server.hanging.add('turn/start')
    const response = codex.ask(ask, book)
    await vi.advanceTimersByTimeAsync(30001)
    await response
    expect(events).toMatchObject([
      { id: 'first', type: 'error', text: expect.stringContaining('turn/start') },
    ])
    expect(server.kill).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(2001)
    expect(server.kill).toHaveBeenLastCalledWith('SIGKILL')
  })

  it('never lets late events or cleanup timeouts stop the next answer', async () => {
    server.hanging.add('thread/unsubscribe')
    server.hanging.add('turn/interrupt')
    await codex.ask(ask, book)
    codex.stop('first')
    await codex.ask({ ...ask, id: 'second' }, book)
    server.finish(1, 'Old answer')
    await vi.advanceTimersByTimeAsync(30001)
    expect(server.kill).not.toHaveBeenCalled()
    server.finish(2, 'New answer')
    expect(events).toEqual([
      { type: 'stopped', id: 'first' },
      { type: 'result', id: 'second', text: 'New answer' },
    ])
  })

  it('does not interrupt a completed turn when start and completion arrive together', async () => {
    server.child.stdin.on('data', (buffer) => {
      if (JSON.parse(buffer.toString()).method === 'turn/start') server.finish(1, 'Quick answer')
    })
    await codex.ask(ask, book)
    expect(events).toEqual([{ type: 'result', id: 'first', text: 'Quick answer' }])
    expect(server.methods).not.toContain('turn/interrupt')
    expect(server.methods.filter((method) => method === 'thread/unsubscribe')).toHaveLength(1)
  })

  it('interrupts exactly once if the reader stops before the CLI returns a turn ID', async () => {
    server.child.stdin.on('data', (buffer) => {
      if (JSON.parse(buffer.toString()).method === 'turn/start') codex.stop(ask.id)
    })
    await codex.ask(ask, book)
    expect(events).toEqual([{ type: 'stopped', id: 'first' }])
    expect(server.methods.filter((method) => method === 'turn/interrupt')).toHaveLength(1)
  })
})

describe('anchored Rillo notes', () => {
  const signed: Ask = {
    ...ask,
    fullAccess: { full: true, id: 'access', chatId: 'chat' },
    notes: [{ page: 1, quote: '', note: 'Keep me' }],
    clips: [
      {
        kind: 'text',
        selectedText: true,
        text: 'Heading',
        label: 'Selected heading',
        page: 3,
        span: { start: 10, end: 17 },
      },
    ],
  }
  it('creates and moves area notes independently of any attached selection', () => {
    const area = { left: 0, top: 0.25, right: 1, bottom: 0.875 }
    const anchor = { name: 'add_note', accessId: 'access', area: { x: 0, y: 0.25, w: 1, h: 0.625 } }
    const text = 'Compare **(2.8)** through **(2.10)** with $x^2$.'
    expect(noteRequest({ text, area }, signed, 2)).toEqual({ ...anchor, page: 1, text })
    expect(noteRequest({ note: 1, page: 2, area }, signed, 2, true)).toEqual({
      ...anchor,
      page: 2,
      note: 1,
    })
  })
  it('never falls back to another anchor for invalid, ambiguous or inaccessible page areas', () => {
    const area = { left: 0.2, top: 0.1, right: 0.8, bottom: 0.5 }
    const note = { text: 'Keep my equations', area }
    for (const invalid of [
      null,
      [],
      {},
      { ...area, page: 3 },
      { ...area, top: -0.1 },
      { ...area, right: 1.01 },
      { ...area, left: area.right },
      { ...area, bottom: 0 },
      { ...area, left: '0' },
      { ...area, bottom: NaN },
      { ...area, right: Infinity },
    ])
      expect(() => noteRequest({ ...note, area: invalid }, signed, 2)).toThrow()
    for (const extra of [
      { reference: 1 },
      { quote: 'Heading' },
      { occurrence: 1 },
      { page: 3 },
      { page: null },
    ]) {
      expect(() => noteRequest({ ...note, ...extra }, signed, 2)).toThrow()
      expect(() => noteRequest({ note: 1, area, ...extra }, signed, 2, true)).toThrow()
    }
    expect(() => noteRequest(note, ask, 2)).toThrow()
    expect(() => noteRequest(note, { ...signed, allowBookSearch: false }, 2)).toThrow('lookups')
  })
  it('anchors to the exact selected words after reflow without permitting other lookups', () => {
    expect(noteRequest({ text: 'New' }, signed, 2)).toMatchObject({ reference: 1, page: 3 })
    expect(noteRequest({ note: 1, reference: 1 }, signed, 2, true)).toEqual({
      name: 'add_note',
      accessId: 'access',
      reference: 1,
      page: 3,
      note: 1,
    })
    expect(() => noteRequest({ text: 'New', page: 3, quote: 'Heading' }, signed, 2)).toThrow()
    expect(() =>
      noteRequest({ text: 'New', quote: 'Heading' }, { ...signed, allowBookSearch: false }, 2),
    ).toThrow()
  })
  it('gates visual notes behind the same book, anchor, access and image reference checks as text', () => {
    const canvas = [{ type: 'text', x: 40, y: 20, text: 'Field' }]
    expect(noteRequest({ canvas }, signed, 2)).toMatchObject({
      name: 'add_note',
      page: 3,
      reference: 1,
      canvas,
    })
    expect(() => noteRequest({ canvas }, ask, 2)).toThrow()
    expect(() => noteRequest({ canvas, page: 4 }, signed, 2)).toThrow()
    expect(() => noteRequest({ canvas: [] }, signed, 2)).toThrow()
    expect(() =>
      noteRequest({ canvas: [{ type: 'image', reference: 1, x: 0, y: 0 }] }, signed, 2),
    ).toThrow()
    expect(noteRequest({ note: 1, canvas }, signed, 2, true)).toMatchObject({
      note: 1,
      keepAnchor: true,
      canvas,
    })
    expect(() => noteRequest({ note: -1, canvas }, signed, 2, true)).toThrow()
  })
  it('checks note numbers, target kinds, colors and disambiguation before a write', () => {
    for (const args of [
      { text: 'missing target' },
      { note: 0, text: 'bad' },
      { note: 1.5, reference: 1 },
      { note: 'one', text: 'bad' },
      { note: 1, append: ' ' },
      { note: 1, append: 'more', text: 'replacement' },
      { note: 1, find: 'wrong', append: 'more' },
      { note: 1, find: ' ', text: 'replacement' },
      { note: 1, find: 1, text: 'replacement' },
      { note: 1, canvas: [{ type: 'style', color: 'blue' }] },
      { note: 1, canvas: [{ type: 'style', item: 1, size: 0 }] },
      { note: 1, canvas: [{ type: 'style', item: 1, color: 'unknown' }] },
      { note: 1, canvas: [{ type: 'style', item: 1, color: 'blue', points: [1, 2] }] },
      { note: 1 },
      { note: 1, occurrence: 2 },
      { note: 1, color: 'orange' },
      { note: 1, reference: 0 },
      { note: 1, reference: 2 },
      { note: 1, reference: 1, quote: 'Both' },
    ]) {
      expect(() => noteRequest(args, signed, 3, true)).toThrow()
    }
    expect(() => noteRequest({ note: 1, append: 'more' }, ask, 3, true)).toThrow()
    expect(() => noteRequest({ append: 'more' }, signed, 3)).toThrow()
    expect(() => noteRequest({ find: 'old', text: 'new' }, signed, 3)).toThrow()
    expect(noteRequest({ note: 1, find: 'old', text: 'new' }, signed, 3, true)).toMatchObject({
      note: 1,
      find: 'old',
      text: 'new',
      keepAnchor: true,
    })
    expect(() =>
      noteRequest(
        { text: 'New', reference: 1 },
        { ...signed, clips: [{ kind: 'file', page: 0, label: 'Lecture.md', text: 'sample' }] },
        2,
      ),
    ).toThrow()
    expect(noteRequest({ note: 1, color: 'purple' }, signed, 2, true)).toMatchObject({
      keepAnchor: true,
      note: 1,
      color: 'purple',
    })
    expect(
      noteRequest({ note: 1, page: 1, quote: 'Heading', occurrence: 2 }, signed, 2, true),
    ).toMatchObject({ note: 1, quote: 'Heading', occurrence: 2 })
  })
})
