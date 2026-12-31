import { describe, expect, it, vi } from 'vitest'
import { noteLookup } from '../src/main/codex'
import { WritingSession } from '../src/main/writing'
import type { Storage } from '../src/main/storage'
import {
  chosenNote,
  consultNotes,
  noteChoices,
  noteCall,
  noteForUpdate,
  noteText,
  savedNotes,
} from '../src/renderer/chat/notes'
import type { BookPages } from '../src/renderer/reader/viewer'
import { markClip } from '../src/renderer/reader/marks'
import type { Clip, Mark, NoteLookup } from '../src/shared/model'
import type { CanvasItem } from '../src/shared/canvas'

const mark = (id: string, changes: Partial<Mark> = {}): Mark => ({
  id,
  bookId: 'book',
  type: 'note',
  page: 1,
  color: 'blue',
  chapter: 'Energy',
  quote: '',
  note: 'Solution ' + id,
  created: 1,
  ...changes,
})
const canvas = {
  key: 'local-revision',
  label: 'Drawing',
  description: '#1 pen [60,50,40,25] violet',
  preview: 'data:image/webp;base64,QQ==',
}
const port = {
  bookEnd: { page: 3, offset: 299 },
  pageFor: ({ page, offset }) => (offset === undefined ? page : Math.floor(offset / 100) + 1),
  locationFor: (page) => ({ page, offset: (page - 1) * 100 }),
  getPage: vi.fn(),
  getArea: vi.fn(),
  search: vi.fn(),
} satisfies BookPages

function access(marks: Mark[], ids: string[] = []) {
  const record = vi.fn()
  const shared = vi.fn()
  const notes = ids.map((id) => ({ id, original: marks.find((m) => m.id === id) }))
  const ctx = {
    bookId: 'book',
    port,
    marks,
    last: 2,
    notes,
    clips: [] as Clip[],
    images: true,
    record,
    shared,
  }
  const lookup = (name: NoteLookup['name'], args: Record<string, unknown>) =>
    consultNotes(noteLookup(name, args, 'grant', ctx.last)!, ctx)
  return {
    ctx,
    list: async (args = {}) => JSON.parse((await lookup('list_notes', args)).text),
    read: (note: number, offset = 0, item?: number) => lookup('read_note', { note, offset, item }),
    update: (note: number, canvas = false) =>
      noteForUpdate(ctx, { note, canvas: canvas ? [] : undefined }),
  }
}

describe('Full access note lookups', () => {
  it('rejects invalid numbers, page limits, filters and continuation offsets', () => {
    const list = (args: object) => noteLookup('list_notes', { ...args }, 'grant', 2)
    const read = (args: object) => noteLookup('read_note', { ...args }, 'grant', 2)
    for (const n of [null, '1', 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      expect(list({ page: n })).toBeUndefined()
      expect(read({ note: n })).toBeUndefined()
      if (n !== 0) {
        expect(list({ offset: n })).toBeUndefined()
        expect(read({ note: 1, offset: n })).toBeUndefined()
      }
    }
    expect(list({ page: 3 })).toBeUndefined()
    expect(list({ query: 32 })).toBeUndefined()
    expect(list({ color: 'ink' })).toBeUndefined()
    expect(list({ exact: true })).toBeUndefined()
    expect(list({ query: 'Work', exact: 'yes' })).toBeUndefined()
    expect(list({ query: 'a'.repeat(257) })).toBeUndefined()
    expect(read({})).toBeUndefined()
    expect(read({ note: 1, item: 0 })).toBeUndefined()
    expect(read({ note: 1, item: 2, offset: 24000 })).toBeUndefined()
    expect(read({ note: 1, clipping: 'yes' })).toBeUndefined()
    expect(read({ note: 1, clipping: true, item: 1 })).toBeUndefined()
    expect(read({ note: 1, clipping: true, offset: 1 })).toBeUndefined()
    expect(list({ query: '  work ', page: 2 })).toEqual({
      name: 'list_notes',
      page: 2,
      query: 'work',
      offset: 0,
      accessId: 'grant',
    })
  })

  it('checks the book and both ends of a note in the question’s layout on list and read', async () => {
    const marks = [
      mark('other', { bookId: 'other' }),
      mark('later', { page: 3 }),
      mark('reflowed', { offset: 200 }),
      mark('span', { offset: 180, span: { start: 180, end: 201 } }),
      mark('cited-box', { citations: [{ page: 1, boxes: [{ page: 3, x: 0, y: 0, w: 1, h: 1 }] }] }),
      mark('box', { boxes: [{ page: 3, x: 0, y: 0, w: 1, h: 1 }] }),
      mark('saved-answer', { citations: [{ page: 3 }] }),
      mark('bookmark', { type: 'bookmark' }),
      mark('highlight', { type: 'highlight', quote: 'heading', note: '' }),
      mark('visible', { page: 8, offset: 190, span: { start: 190, end: 200 } }),
    ]
    const { ctx, list, read } = access(marks)
    expect((await list()).notes).toMatchObject([{ number: 1, page: 2, text: 'Solution visible' }])
    expect(ctx.record).toHaveBeenCalledWith(
      expect.objectContaining({ locations: [{ page: 2, offset: 190 }] }),
    )
    expect((await read(1)).text).toContain('Solution visible')
    expect((await read(2)).error).toBe(true)
    ctx.marks = [mark('visible', { page: 3, canvas })]
    expect(await read(1)).toMatchObject({ error: true })
    ctx.marks = [mark('visible', { bookId: 'other', canvas })]
    expect((await read(1)).error).toBe(true)
    ctx.marks = []
    expect((await read(1)).error).toBe(true)
  })

  it('offers the first edit only on the bare anchor attached to this question', async () => {
    const highlight = mark('selected', {
      type: 'highlight',
      quote: 'My passage',
      note: '',
      boxes: [1, 2].map((page) => ({ page, x: 0, y: 0, w: 1, h: 0.1 })),
    })
    const clipping = mark('clip', { type: 'clip', image: 'diagram', note: '' })
    for (const target of [highlight, clipping]) {
      const { ctx, list, read, update } = access([highlight, clipping])
      ctx.clips = [markClip(target, target === highlight ? 2 : 1)]
      const notes = savedNotes(ctx, [{ noteIds: ['selected', 'clip'] }])
      expect(notes).toMatchObject([{ selected: true, page: 1, quote: target.quote, note: '' }])
      expect(update(1, true)).toBe(target)
      expect((await list()).notes).toEqual([])
      expect((await read(1)).error).toBeFalsy()
      ctx.clips = []
      expect(() => update(1, true)).toThrow('changed')
    }
  })

  it('rejects a stale or spoiler-limited highlight even if it is attached', () => {
    const highlight = mark('selected', { type: 'highlight', quote: 'My passage', note: '' })
    for (const current of [
      { ...highlight, quote: 'Different words' },
      { ...highlight, page: 2 },
      { ...highlight, sources: [{ page: 3 }] },
      { ...highlight, bookId: 'other' },
    ]) {
      const { ctx } = access([current])
      ctx.clips = [markClip(highlight, 1)]
      expect(savedNotes(ctx, [])).toEqual([])
    }
  })

  it('requires a current read and a unique match or an explicit choice', async () => {
    const twin = mark('b', { note: 'Same' })
    const { ctx, list, read, update } = access([mark('a', { note: 'Same' }), twin])
    await list()
    expect(() => update(2)).toThrow('read_note')
    await read(2)
    expect(() => update(2)).toThrow('ask the reader')
    const choices = noteChoices('Use @note1 or @note2?', ctx.notes, [twin.id])
    expect(chosenNote('Use @note2, please.', choices)).toBe(twin.id)
    expect(() => chosenNote('Leave @note1 alone', choices)).toThrow()
    expect(chosenNote('Add [@note2]', choices)).toBeUndefined()
    ctx.marks = [twin]
    await list()
    expect(update(2)).toBe(twin)
    ctx.marks = [{ ...twin, note: 'New wording' }]
    expect(() => update(2)).toThrow('changed')
    await read(2)
    expect(() => update(2)).toThrow('changed')
  })

  it('checks for a new competitor after preparing savedNotes', () => {
    const { ctx, update } = access([mark('first')])
    savedNotes(ctx, [{ noteIds: ['first'] }])
    ctx.marks = [mark('second'), ...ctx.marks]
    expect(() => update(1)).toThrow('ask the reader')
  })

  it('only considers visible competing saves and rechecks every source before writing', async () => {
    const target = mark('target')
    const { ctx, list } = access([target])
    await list()
    const filter = noteCall('call', ctx, target).filter!
    const markById = vi.fn()
    const session = new WritingSession({ mark: markById } as unknown as Storage, 'book', 'chat', '')
    const check = () => session.checkNoteChanges(new Set(['other']), target.id, filter)
    for (const source of [
      { page: 1, wholeBook: true as const },
      { page: 1, offset: 5, endOffset: 201 },
    ]) {
      markById.mockReturnValue(
        mark('other', {
          textSources: [{ start: 0, end: 5, sources: [source] }],
        }),
      )
      expect(check).not.toThrow()
    }
    // A surviving, visible edit supersedes an old citation to a later page.
    markById.mockReturnValue(
      mark('other', {
        citations: [{ page: 3 }],
        textSources: [{ start: 0, end: 5, sources: [{ page: 1 }] }],
      }),
    )
    expect(check).toThrow('Notes changed')
  })

  it('requires a unique excerpt and respects the editor limit', () => {
    const edit = { find: 'x', text: 'y' }
    expect(noteText('x + 1', edit)).toBe('y + 1')
    expect(() => noteText('x + x', edit)).toThrow()
    expect(() => noteText('x'.repeat(30000), { append: '!' })).toThrow()
  })

  it('paginates beyond the prompt, keeps saved numbers and never uses a mark ID as a handle', async () => {
    const marks = Array.from({ length: 42 }, (_, i) =>
      mark('local-' + i, { page: (i % 2) + 1, note: 'Step ' + i }),
    )
    const { ctx, list, read, update } = access(marks, [marks[41].id])
    const first = await list({ page: 2 })
    expect(first.notes).toHaveLength(20)
    expect(first.nextOffset).toBe(20)
    await read(1)
    expect(() => update(1)).toThrow('ask the reader')
    expect(JSON.stringify(first)).not.toContain('local-')
    const last = await list({ page: 2, offset: first.nextOffset })
    expect(last.nextOffset).toBeUndefined()
    expect(last.notes).toMatchObject([{ number: 1, text: 'Step 41' }])
    ctx.marks.reverse()
    expect((await list({ query: 'step 17' })).notes).toMatchObject([{ number: 10, page: 2 }])
    expect((await read(10)).text).toContain('Step 17')
    expect((await read(1)).text).toContain('Step 41')
  })

  it('only carries the sources of returned notes into later conversation', async () => {
    const hidden = mark('later', {
      textSources: [{ start: 0, end: 10, sources: [{ page: 1, offset: 45, endOffset: 201 }] }],
    })
    const visible = Array.from({ length: 22 }, (_, i) => mark('visible' + i))
    const { ctx, list, read } = access([hidden, ...visible], [hidden.id])
    expect((await list()).notes).toHaveLength(20)
    expect(ctx.shared.mock.calls.map(([note]) => note.id)).toEqual(
      visible.slice(0, 20).map((m) => m.id),
    )
    ctx.shared.mockClear()
    expect((await read(1)).error).toBe(true)
    expect((await read(2, 900)).error).toBe(true)
    expect(ctx.shared).not.toHaveBeenCalled()
    expect((await read(2)).text).toContain(visible[0].note)
    expect(ctx.shared).toHaveBeenCalledExactlyOnceWith(visible[0])
    ctx.last = 3
    const result = await read(1)
    expect(result.text).toContain(hidden.note)
    expect(result.text).not.toContain('endOffset')
    expect(ctx.shared).toHaveBeenLastCalledWith(hidden)
  })

  it('finds text beyond the summary and continues long Markdown within the tool response limit', async () => {
    const note = 'a'.repeat(24500) + 'ОТВЕТ $E=mc^2$'
    const { ctx, list, read } = access([mark('one', { note, canvas, image: 'original' })])
    const { notes } = await list({ query: 'ответ' })
    expect(notes).toHaveLength(1)
    expect(notes[0].text).not.toContain('ОТВЕТ')
    const first = await read(notes[0].number)
    expect(first.text.length).toBeLessThan(26000)
    const offset = Number(first.text.match(/nextOffset (\d+)/)?.[1])
    const replace = () => noteForUpdate(ctx, { note: 1, text: 'Replacement' })
    await read(1, offset + 1)
    expect(replace).toThrow('offset 24000')
    expect(noteForUpdate(ctx, { note: 1 })?.note).toBe(note)
    expect((await read(1, offset)).text).toContain('ОТВЕТ $E=mc^2$')
    const clipping = noteLookup('read_note', { note: 1, clipping: true }, 'grant', ctx.last)!
    expect((await consultNotes(clipping, ctx)).image).toBe('original')
    expect(replace()?.note).toBe(note)
    ctx.marks = [{ ...ctx.marks[0], note: note + '!' }]
    await list()
    await consultNotes(clipping, ctx)
    expect(replace).toThrow('offset 24000')
    expect((await read(1, 50000)).error).toBe(true)
  })

  it('keeps escaped summaries intact across result pages', async () => {
    const note = '\u0001'.repeat(240)
    const { list } = access(Array.from({ length: 20 }, (_, i) => mark(String(i), { note })))
    const first = await list()
    expect(JSON.stringify(first).length).toBeLessThan(26000)
    expect(first.nextOffset).toBe(first.notes.length)
    expect((await list({ offset: first.nextOffset })).notes.length + first.notes.length).toBe(20)
  })

  it('reads past the saved canvas summary before changing a late item', async () => {
    const items: CanvasItem[] = Array.from({ length: 700 }, (_, i) => ({
      type: 'pen',
      points: [50, i, 80, i + 1],
      size: 3.2,
      color: 'ink',
    }))
    items.push({ type: 'arrow', points: [1, 1, 7, 9], size: 3, color: 'ink' })
    const { ctx, list, read } = access([
      mark('ink', {
        canvas: { ...canvas, description: 'x'.repeat(12000), items },
      }),
    ])
    await list()
    const first = await read(1)
    expect(first.text).toContain('nextOffset 24000')
    const edit = (item: number) =>
      noteForUpdate(ctx, { note: 1, canvas: [{ type: 'remove', item }] })
    expect(edit(30)).toBe(ctx.marks[0])
    expect(() => edit(701)).toThrow('offset 24000')
    expect((await read(1, 24000)).text).toContain('#701 arrow')
    expect(edit(701)).toBe(ctx.marks[0])
  })

  it('shares the saved preview only on read and gives text-only models a description', async () => {
    const { ctx, list, read } = access([
      mark('not-shared', { note: '', quote: 'Exercise 2.1', canvas }),
    ])
    const found = await list({ query: 'exercise' })
    expect(found.notes).toMatchObject([{ canvas: 'Drawing', quote: 'Exercise 2.1' }])
    expect(JSON.stringify(found)).not.toMatch(/local-revision|not-shared|base64|#1 pen/)
    expect(await read(1)).toMatchObject({
      image: canvas.preview,
      text: expect.stringContaining('#1 pen'),
    })
    ctx.images = false
    const text = await read(1)
    expect(text.image).toBeUndefined()
    expect(text.text).toContain('image-capable model')
    expect(text.text).toContain('violet')
  })
})
