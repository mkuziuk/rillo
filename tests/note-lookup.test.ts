import { describe, expect, it, vi } from 'vitest'
import { noteLookup } from '../src/main/codex'
import { consultNotes, noteForUpdate } from '../src/renderer/chat/notes'
import type { BookPages } from '../src/renderer/reader/viewer'
import type { Mark, NoteLookup } from '../src/shared/model'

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
  pageFor: ({ page, offset }) => (offset === undefined ? page : Math.floor(offset / 100) + 1),
  locationFor: (page) => ({ page, offset: (page - 1) * 100 }),
  getPage: vi.fn(),
  getArea: vi.fn(),
  search: vi.fn(),
} satisfies BookPages

function access(marks: Mark[], ids: string[] = []) {
  const record = vi.fn()
  const notes = ids.map((id) => ({ id, original: marks.find((m) => m.id === id) }))
  const ctx = { bookId: 'book', port, marks, last: 2, notes, images: true, record }
  const lookup = (name: NoteLookup['name'], args: Record<string, unknown>) =>
    consultNotes(noteLookup(name, args, 'grant', ctx.last)!, ctx)
  return {
    ctx,
    list: (args = {}) => JSON.parse(lookup('list_notes', args).text),
    read: (note: number, offset = 0) => lookup('read_note', { note, offset }),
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
    expect(list({ query: 'a'.repeat(257) })).toBeUndefined()
    expect(read({})).toBeUndefined()
    expect(list({ query: '  work ', page: 2 })).toEqual({
      name: 'list_notes',
      page: 2,
      query: 'work',
      offset: 0,
      accessId: 'grant',
    })
  })

  it('checks the book and both ends of a note in the question’s layout on list and read', () => {
    const marks = [
      mark('other', { bookId: 'other' }),
      mark('later', { page: 3 }),
      mark('reflowed', { offset: 200 }),
      mark('span', { offset: 180, span: { start: 180, end: 201 } }),
      mark('box', { boxes: [{ page: 3, x: 0, y: 0, w: 1, h: 1 }] }),
      mark('saved-answer', { citations: [{ page: 3 }] }),
      mark('bookmark', { type: 'bookmark' }),
      mark('highlight', { type: 'highlight', quote: 'heading', note: '' }),
      mark('visible', { page: 8, offset: 190, span: { start: 190, end: 200 } }),
    ]
    const { ctx, list, read } = access(marks)
    expect(list().notes).toMatchObject([{ number: 1, page: 2, text: 'Solution visible' }])
    expect(ctx.record).toHaveBeenCalledWith(
      expect.objectContaining({ locations: [{ page: 2, offset: 190 }] }),
    )
    expect(read(1).text).toContain('Solution visible')
    expect(read(2).error).toBe(true)
    ctx.marks = [mark('visible', { page: 3, canvas })]
    expect(read(1)).toMatchObject({ error: true })
    ctx.marks = [mark('visible', { bookId: 'other', canvas })]
    expect(read(1).error).toBe(true)
    ctx.marks = []
    expect(read(1).error).toBe(true)
  })

  it('resolves edits only to supplied or inspected notes, even if a tablet reorders them', () => {
    const saved = mark('previous')
    const drawing = mark('drawing', { canvas })
    const { ctx, list, read, update } = access([drawing, mark('other'), saved], [saved.id])
    expect(update(1)).toBe(saved)
    expect(list().notes.map((n: { number: number }) => n.number)).toEqual([2, 3, 1])
    expect(() => update(2)).toThrow('read_note')
    expect(read(2, 999).error).toBe(true)
    expect(() => update(2)).toThrow('read_note')
    read(2)
    ctx.marks.reverse()
    expect(update(2, true)).toBe(drawing)
    expect(() => update(3)).toThrow('read_note')
    expect(() => update(4)).toThrow('read_note')
    ctx.marks = [{ ...drawing, canvas: { ...canvas, key: 'new-ink' } }]
    expect(() => update(2, true)).toThrow('changed')
    expect(update(2)?.canvas?.key).toBe('new-ink')
    read(2)
    expect(update(2, true)).toBe(ctx.marks[0])
    ctx.marks = [{ ...drawing, note: 'New text' }]
    expect(() => update(2)).toThrow('changed')
    for (const changes of [{ page: 3 }, { bookId: 'other' }, { citations: [{ page: 3 }] }]) {
      ctx.marks = [{ ...drawing, ...changes }]
      expect(() => update(2)).toThrow('no longer available')
    }
    ctx.marks = []
    expect(() => update(2)).toThrow('no longer available')
  })

  it('paginates beyond the prompt, keeps saved numbers and never uses a mark ID as a handle', () => {
    const marks = Array.from({ length: 42 }, (_, i) =>
      mark('local-' + i, { page: (i % 2) + 1, note: 'Step ' + i }),
    )
    const { ctx, list, read } = access(marks, [marks[41].id])
    const first = list({ page: 2 })
    expect(first.notes).toHaveLength(20)
    expect(first.nextOffset).toBe(20)
    expect(JSON.stringify(first)).not.toContain('local-')
    const last = list({ page: 2, offset: first.nextOffset })
    expect(last.nextOffset).toBeUndefined()
    expect(last.notes).toMatchObject([{ number: 1, text: 'Step 41' }])
    ctx.marks.reverse()
    expect(list({ query: 'step 17' }).notes).toMatchObject([{ number: 10, page: 2 }])
    expect(read(10).text).toContain('Step 17')
    expect(read(1).text).toContain('Step 41')
  })

  it('finds text beyond the summary and continues long Markdown within the tool response limit', () => {
    const note = 'a'.repeat(24500) + 'ОТВЕТ $E=mc^2$'
    const { ctx, list, read } = access([mark('one', { note })])
    const { notes } = list({ query: 'ответ' })
    expect(notes).toHaveLength(1)
    expect(notes[0].text).not.toContain('ОТВЕТ')
    const first = read(notes[0].number)
    expect(first.text.length).toBeLessThan(26000)
    const offset = Number(first.text.match(/nextOffset (\d+)/)?.[1])
    const replace = () => noteForUpdate(ctx, { note: 1, text: 'Replacement' })
    read(1, offset + 1)
    expect(replace).toThrow('offset 24000')
    expect(noteForUpdate(ctx, { note: 1 })?.note).toBe(note)
    expect(read(1, offset).text).toContain('ОТВЕТ $E=mc^2$')
    expect(replace()?.note).toBe(note)
    expect(read(1, 50000).error).toBe(true)
  })

  it('keeps escaped summaries intact across result pages', () => {
    const note = '\u0001'.repeat(240)
    const { list } = access(Array.from({ length: 20 }, (_, i) => mark(String(i), { note })))
    const first = list()
    expect(JSON.stringify(first).length).toBeLessThan(26000)
    expect(first.nextOffset).toBe(first.notes.length)
    expect(list({ offset: first.nextOffset }).notes.length + first.notes.length).toBe(20)
  })

  it('shares the saved preview only on read and gives text-only models a description', () => {
    const { ctx, list, read } = access([
      mark('not-shared', { note: '', quote: 'Exercise 2.1', canvas }),
    ])
    const found = list({ query: 'exercise' })
    expect(found.notes).toMatchObject([{ canvas: 'Drawing', quote: 'Exercise 2.1' }])
    expect(JSON.stringify(found)).not.toMatch(/local-revision|not-shared|base64|#1 pen/)
    expect(read(1)).toMatchObject({
      image: canvas.preview,
      text: expect.stringContaining('#1 pen'),
    })
    ctx.images = false
    const text = read(1)
    expect(text.image).toBeUndefined()
    expect(text.text).toContain('image-capable model')
    expect(text.text).toContain('violet')
  })
})
