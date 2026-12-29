import { describe, expect, it, vi } from 'vitest'
import { noteLookup } from '../src/main/codex'
import {
  chosenNote,
  consultNotes,
  noteChoices,
  noteForUpdate,
  noteText,
} from '../src/renderer/chat/notes'
import { SharedNote, tabletNote } from '../src/renderer/reader/tabletSession'
import { consultBook, priorTurns, withinLimit } from '../src/renderer/chat/context'
import {
  editedTextSource,
  markClip,
  markFromClip,
  sameReference,
} from '../src/renderer/reader/marks'
import { findInText } from '../src/renderer/reader/text'
import * as canvasDocument from '../src/renderer/canvas/document'
import * as geometry from '../src/renderer/canvas/geometry'
import type { BookPages } from '../src/renderer/reader/viewer'
import type { Mark, NoteLookup } from '../src/shared/model'
import { pictureSource, sourceEnd } from '../src/shared/model'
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
    list: async (args = {}) => JSON.parse((await lookup('list_notes', args)).text),
    read: (note: number, offset = 0, item?: number) => lookup('read_note', { note, offset, item }),
    update: (note: number, canvas = false) =>
      noteForUpdate(ctx, { note, canvas: canvas ? [] : undefined }),
  }
}

describe('Full access note lookups', () => {
  it('restores the original source only after removing the later text', () => {
    const saved = mark('answer', { answerId: 'original', answerSource: { endPage: 2 } })
    const append = (m: Mark, page: number) => {
      const note = noteText(m.note, { append: 'Proof ' + page })
      return { ...m, note, textSource: editedTextSource(m, note, { endPage: page }) }
    }
    const first = append(saved, 3)
    const both = append(first, 4)
    expect(editedTextSource(both, first.note + '\n\n')).toEqual(first.textSource)
    expect(editedTextSource(both, first.note + '\n\nProof')).toMatchObject({ endPage: 4 })
    expect(editedTextSource(both, saved.note)).toBeUndefined()
    expect(editedTextSource(both, 'Changed')).toEqual({ endPage: 4 })
    expect(sourceEnd([{ ...saved, textSource: editedTextSource(first, saved.note) }])).toEqual({
      endPage: 2,
    })
  })

  it('respects the editor limit and can correct a unique passage in an oversized note', () => {
    const before = 'a'.repeat(29996)
    expect(noteText(before, { append: 'ab' })).toHaveLength(30000)
    expect(() => noteText(before, { append: 'x=2' })).toThrow('30,000')
    const note = before + '\n\n$x=2$'
    expect(noteText(note, { find: '$x=2$', text: '$x=4$' })).toBe(before + '\n\n$x=4$')
    expect(noteText('Draft\n', { find: 'Draft', text: '' })).toBe('')
    expect(noteText('  Draft\n', { find: 'Draft', text: 'Proof' })).toBe('  Proof\n')
    expect(() => noteText(note, { find: '2', text: '42' })).toThrow('30,000')
    for (const find of ['missing', 'aa'])
      expect(() => noteText(note, { find, text: 'x' })).toThrow('exactly once')
  })

  it('rejects a stale tablet handoff after moving a clipping on the same page', async () => {
    const old = mark('saved', { quote: 'First heading' })
    const moved = { ...old, quote: 'Second heading' }
    const current = new SharedNote(
      'tablet',
      tabletNote(moved, 1, true, moved),
      [],
      () => ({ marks: [moved], pageFor: () => 1, reflect: vi.fn() }),
      vi.fn(),
      vi.fn(),
    )
    const draft = tabletNote({ ...old, note: 'Changed' }, 1, true, old, true)
    await expect(current.revise(draft.mark, null, draft.original)).rejects.toThrow('changed')
    expect(current.mark).toEqual(moved)
  })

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
      markFromClip(
        'book',
        { ...markClip(mark('passage'), 1), offset: 0, endOffset: 201 },
        'blue',
        'Excerpt',
      ),
      mark('box', { boxes: [{ page: 3, x: 0, y: 0, w: 1, h: 1 }] }),
      mark('saved-answer', { citations: [{ page: 3 }] }),
      mark('bookmark', { type: 'bookmark' }),
      mark('highlight', { type: 'highlight', quote: 'heading', note: '' }),
      mark('visible', { page: 8, offset: 190, span: { start: 190, end: 200 } }),
    ]
    const { ctx, list, read } = access(marks)
    expect((await list()).notes).toMatchObject([{ number: 1, page: 2, text: 'Solution visible' }])
    expect(ctx.record).toHaveBeenCalledWith(
      expect.objectContaining({ locations: [expect.objectContaining({ page: 2, offset: 190 })] }),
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

  it('keeps answer citations on the original drawing through replacement and Undo', async () => {
    const answer = mark('answer', {
      answerId: 'original',
      canvas,
      answerSource: { endPage: 5 },
      citations: [{ page: 5 }],
    })
    const later = markClip({ ...answer, answerCanvasKey: null }, 1)
    expect(withinLimit(later, port, 1)).toBe(false)
    expect(pictureSource(later).endPage).toBe(1)
    expect(pictureSource(markClip(answer, 1)).endPage).toBe(5)
    const original = {
      ...answer,
      answerCanvasKey: canvas.key,
      canvas: {
        ...canvas,
        items: [{ type: 'pen', color: 'ink', points: [1, 2, 3, 4], size: 2 }] as CanvasItem[],
      },
    }
    const [pen] = await canvasDocument.readCanvas(original)
    expect(pen.source).toEqual({ endPage: 5 })
    const changed = { ...original, canvas: { ...canvas, key: 'new' } }
    expect(pictureSource(markClip(changed, 1))).toEqual({ endPage: 1 })
    const undo = { ...changed, canvas: { ...changed.canvas, source: pen.source } }
    expect(pictureSource(markClip(undo, 1))).toEqual({ endPage: 5 })
  })

  it('checks both ends of a saved citation before sharing, reading or editing its note', async () => {
    for (const citation of [
      { page: 1, boxes: [{ page: 3, x: 0, y: 0, w: 1, h: 1 }] },
      { page: 1, offset: 10, span: { start: 10, end: 201 } },
      { page: 1, offset: 10, endOffset: 201 },
    ]) {
      const saved = mark('answer', { citations: [citation] })
      const { ctx, list, read, update } = access([saved], [saved.id])
      expect(withinLimit(markClip(saved, 1), port, 2)).toBe(false)
      const crop = { ...markClip(saved, 1), markId: undefined, kind: 'area' as const }
      const copy = markFromClip('book', crop, 'blue', 'Detail')
      expect(withinLimit(markClip(copy, 1), port, 2)).toBe(false)
      const annotated = {
        ...copy,
        answerSource: { endPage: 4 },
        textSource: { endPage: 6 },
        canvas: { ...canvas, source: { endPage: 5 } },
      }
      expect(pictureSource(annotated)).toEqual(sourceEnd([crop]))
      expect(sourceEnd([markClip(annotated, 1)]).endPage).toBe(6)
      expect(pictureSource(markClip(annotated, 1)).endPage).toBe(5)
      const drawing = mark('mixed', { canvas: { ...canvas, source: sourceEnd([crop]) } })
      expect(withinLimit(markClip(drawing, 1), port, 2)).toBe(false)
      expect((await access([drawing]).list()).notes).toEqual([])
      const reply = { ...saved, role: 'assistant' as const, chatId: 'c', text: 'Proof', time: 1 }
      expect(priorTurns([reply], port, 2).history).toEqual([])
      expect(() => update(1)).toThrow('no longer available')
      expect((await list()).notes).toEqual([])
      expect((await read(1)).error).toBe(true)
      ctx.last = 3
      expect((await list()).notes).toHaveLength(1)
      expect((await read(1)).text).toContain('Solution answer')
      expect(update(1)).toBe(saved)
    }
  })

  it('checks every result on a page when sharing a previous reply after tightening the limit', async () => {
    const saved = mark('answer', {
      canvas: { ...canvas, items: [{ type: 'pen', points: [1, 2, 3, 4], color: 'ink', size: 2 }] },
      citations: [{ page: 1, boxes: [{ page: 3, x: 0, y: 0, w: 1, h: 1 }] }],
    })
    const { ctx, list, read } = access([mark('plain'), saved])
    ctx.last = 3
    await list()
    await read(2)
    await read(2, 0, 1)
    const { calls } = ctx.record.mock
    expect(calls).toHaveLength(3)
    for (const [lookup] of calls) {
      expect(lookup.locations).toHaveLength(1)
      const reply = {
        ...mark('m'),
        role: 'assistant' as const,
        chatId: 'c',
        text: 'Proof',
        time: 1,
      }
      const history = [
        { ...reply, lookups: [lookup] },
        { ...reply, contextSource: sourceEnd(lookup.locations) },
      ]
      expect(priorTurns(history, port, 2).history).toEqual([])
      // Undo shortened the book. The note and both replies still start on
      // page one, even though their material came from the longer edition.
      const restored = priorTurns(history, port, 2, undefined, false)
      expect(restored.history).toHaveLength(2)
      expect(restored.source).toEqual({ endPage: 3 })
      const previous = {
        ...reply,
        citations: [{ page: 3 }],
        lookups: [{ ...lookup, locations: [{ page: 3 }] }],
      }
      expect(priorTurns([previous], port, 2).history).toHaveLength(0)
      expect(priorTurns([previous], port, 2, undefined, false).history).toHaveLength(1)
      const shared = priorTurns(history, port, 3)
      expect(shared.history).toHaveLength(2)
      expect(shared.source).toEqual({ endPage: 3 })
      const summary = mark('summary', { answerSource: sourceEnd(lookup.locations) })
      expect(withinLimit(markClip(summary, 1), port, 2)).toBe(false)
    }
  })

  it('keeps the farthest source when saving a cited answer before reflow', async () => {
    const text = 'car ' + 'x'.repeat(160) + ' car ' + 'z'.repeat(32)
    for (const tool of [
      { name: 'read_pages', first: 1 },
      { name: 'view_page', page: 1 },
      { name: 'view_page', page: 1, area: { x: 0, y: 0.8, w: 1, h: 0.2 } },
      { name: 'search_book', query: 'car' },
    ] as const) {
      const anchors = new Map([[1, { page: 1, offset: 0 }]])
      const record = vi.fn()
      const clip = { ...markClip(mark('wide'), 1), offset: 0, endOffset: text.length }
      await consultBook(tool, {
        port: {
          ...port,
          getPage: async () => clip,
          getArea: async () => ({ image: 'preview', endOffset: text.length }),
          search: async (query) =>
            Array.from(findInText(text, query), (hit) => ({
              ...hit,
              page: 1,
              offset: hit.span.start,
            })),
        },
        anchors,
        record,
        last: 3,
        images: true,
        contents: '',
        signal: new AbortController().signal,
      })
      expect(anchors.get(1)).toMatchObject({ offset: 0, endOffset: text.length })
      const summary = mark('summary', {
        answerSource: sourceEnd(record.mock.calls[0][0].locations),
      })
      expect((await access([summary]).list()).notes).toEqual([])
    }
  })

  it('binds choices from separate searches without treating stroke numbers as note choices', async () => {
    const { ctx, list } = access([mark('energy', { canvas }), mark('coast', { page: 2, canvas })])
    await list({ page: 1 })
    await list({ page: 2 })
    expect(noteChoices('Move stroke #1 or #2?', ctx.notes)).toBeUndefined()
    expect(noteChoices('Your note cites [@note1].', ctx.notes)).toBeUndefined()
    const choices = noteChoices('Choose @note1 or @note2.', ctx.notes)
    expect(chosenNote('Please change [@note1] to [@note2].', choices)).toBeUndefined()
    expect(choices).toEqual({ '@note1': 'energy', '@note2': 'coast' })
    expect(chosenNote('Use @note2, please.', choices)).toBe('coast')
    expect(chosenNote('@note1.', choices)).toBe('energy')
    expect(chosenNote('reader@note2.org', choices)).toBeUndefined()
    expect(chosenNote('Add the citation [@note1] to my only note.')).toBeUndefined()
    expect(() => chosenNote('@note1')).toThrow('Choose a note')
    for (const reply of ['@note3 please', '@note2 or @note1?'])
      expect(() => chosenNote(reply, choices)).toThrow('Choose a note')
    for (const reply of ['Leave @note1 alone. Use the blue one.', 'Не трогай @note2', '@note2?'])
      expect(() => chosenNote(reply, choices)).toThrow('Reply with just the note label')
  })

  it('does not treat reading two identical notes as choosing one', async () => {
    const twins = ['a', 'b'].map((id) => mark(id, { note: 'Lecture 3' }))
    expect(sameReference(markClip(twins[0], 1), markClip(twins[1], 1))).toBe(false)
    const { ctx, list, read, update } = access(twins)
    await list({ page: 1, query: 'Lecture 3' })
    for (const n of [1, 2]) expect((await read(n)).text).toContain('Lecture 3')
    for (const n of [1, 2]) expect(() => update(n)).toThrow('ask the reader')
    const attachments = twins.map((m) => markClip(m, 1))
    ctx.marks = [twins[1]]
    await list()
    await read(2)
    expect(() => noteForUpdate({ ...ctx, attachments }, { note: 2 })).toThrow('unavailable')
    expect(update(2)).toBe(twins[1])
  })

  it('publishes no new numbers or implicit choices from failed or superseded searches', async () => {
    const first = mark('a', { note: 'Lecture 3', color: 'blue' })
    const second = { ...first, id: 'b', color: 'rose' as const }
    const dense = mark('dense', { note: '', canvas: { ...canvas, description: 'x'.repeat(12000) } })
    const marks = [first, second, dense]
    using vectors = vi
      .spyOn(canvasDocument, 'readCanvas')
      .mockRejectedValue(new Error('Canvas changed'))
    const fresh = access(marks)
    const search = { page: 1, query: 'Lecture 3' }
    await expect(fresh.list(search)).rejects.toThrow('Canvas changed')
    expect((await fresh.read(1)).error).toBe(true)
    expect(() => fresh.update(1)).toThrow('read_note')

    const { list, read, update } = access(marks, [first.id])
    await expect(list(search)).rejects.toThrow('Canvas changed')
    await read(1)
    expect(() => update(1)).toThrow('ask the reader')
    vectors.mockResolvedValue([])
    const earlier = list({ ...search, color: 'blue' })
    expect((await list()).notes).toHaveLength(3)
    await expect(earlier).rejects.toThrow('newer search')
    expect(() => update(1)).toThrow('ask the reader')
    await list({ ...search, color: 'blue' })
    expect(update(1)).toBe(first)
  })

  it('distinguishes identical notes by highlight color independently of ink', async () => {
    const first = mark('a', { note: 'Lecture 3', color: 'rose', canvas })
    const second = { ...first, id: 'b', color: 'blue' as const }
    const { ctx, list, read, update } = access([first, second])
    expect((await list()).notes).toMatchObject([{ color: 'rose' }, { color: 'blue' }])
    expect((await read(2)).text).toContain('highlight blue')
    await list({ color: 'blue' })
    expect(update(2)).toBe(second)
    ctx.marks = [first, { ...second, canvas: { ...canvas, key: 'other' } }]
    expect(() => update(2)).toThrow('list_notes')
  })

  it('keeps Drawing in searches for both compact and dense handwritten notes', async () => {
    const items: CanvasItem[] = Array.from({ length: 500 }, (_, i) => ({
      type: 'pen',
      points: [50, i, 80, i + 1],
      size: 3.2,
      color: 'ink',
    }))
    const { list, read, update } = access([
      mark('small', { note: '', canvas }),
      mark('large', { note: '', canvas: { ...canvas, description: 'x'.repeat(12000), items } }),
    ])
    const { notes } = await list({ page: 1, query: 'Drawing' })
    expect(notes).toHaveLength(2)
    await read(1)
    expect(() => update(1)).toThrow('ask the reader')
  })

  it('distinguishes a complete note from a prefix and rechecks the match before saving', async () => {
    const first = mark('a', { note: 'Lecture 3' })
    const { ctx, list, read, update } = access([first, mark('b', { note: 'Lecture 30' })])
    await list({ query: 'Lecture 3' })
    await read(1)
    expect(() => update(1)).toThrow('ask the reader')
    await list({ page: 1, query: 'Lecture 3', exact: true })
    ctx.marks = [first, { ...ctx.marks[1], canvas }, { ...first, id: 'another page', page: 2 }]
    expect(update(1)).toBe(first)
    ctx.marks = [...ctx.marks, { ...first, id: 'later' }]
    expect(() => update(1)).toThrow('list_notes')
  })

  it('can distinguish two untitled drawings on the same page by their ink', async () => {
    const first = mark('first', { note: '', canvas })
    const second = mark('second', {
      note: '',
      canvas: { ...canvas, key: 'other', description: canvas.description.replace('violet', 'ink') },
    })
    const { ctx, list, read, update } = access([first, second])
    await list({ page: 1 })
    for (const n of [1, 2]) await read(n)
    expect(() => update(1)).toThrow('ask the reader')
    expect((await list({ page: 1, query: 'violet' })).notes).toMatchObject([{ number: 1 }])
    expect(update(1, true)).toBe(first)
    expect(() => update(2, true)).toThrow('ask the reader')
    ctx.marks = [{ ...first, canvas: second.canvas }, second]
    expect(() => update(1)).toThrow('list_notes')
    await read(1)
    expect(() => update(1)).toThrow('list_notes')
  })

  it('requires a new inspection when a repeated page lookup sees new ink', async () => {
    const drawing = mark('a', { note: '', canvas })
    const { ctx, list, read, update } = access([drawing])
    await list({ page: 1 })
    await read(1)
    ctx.marks = [{ ...drawing, canvas: { ...canvas, key: 'rose', description: 'rose pen' } }]
    await list({ page: 1 })
    expect(() => update(1)).toThrow('changed')
    await read(1)
    expect(update(1)).toBe(ctx.marks[0])
  })

  it('checks late strokes before treating a changed dense canvas as a second match', async () => {
    const items: CanvasItem[] = Array.from({ length: 500 }, (_, i) => ({
      type: 'pen',
      points: [50, i, 80, i + 1],
      size: 3.2,
      color: 'ink',
    }))
    const first = mark('first', { note: 'Lecture 3 in blue' })
    const dense = (key: string) =>
      mark('second', {
        note: '',
        canvas: { ...canvas, key, description: 'x'.repeat(12000), items: [...items] },
      })
    const { ctx, list, read, update } = access([first, dense('before')])
    await list({ page: 1, query: 'blue' })
    await read(1)
    items.push({ type: 'pen', points: [1, 1, 2, 2], size: 3.2, color: 'rose' })
    ctx.marks = [first, dense('unrelated')]
    expect(update(1)).toBe(first)
    items.push({ type: 'pen', points: [2, 2, 3, 3], size: 3.2, color: 'blue' })
    ctx.marks = [first, dense('matching')]
    expect(() => update(1)).toThrow('list_notes')
    expect((await list({ page: 1, query: 'blue' })).notes[1].matchingItems).toEqual([502])
    await read(2)
    const box = (await read(2, 0, 502)).text.split('\n').at(-1)
    expect(box).toContain('#502 pen')
    expect((await list({ page: 1, query: box })).notes).toMatchObject([{ number: 2 }])
  })

  it('finds a measured label even beyond the description cutoff, including during a save', async () => {
    using _bounds = vi
      .spyOn(geometry, 'boxFor')
      .mockReturnValue({ x: 10, y: 15, width: 74, height: 20 })
    const label = {
      type: 'text',
      x: 10,
      y: 15,
      size: 15,
      color: 'rose',
      text: 'Lecture 3',
    } as const
    const query = 'text [10,15,74,20] rose size 15 Lecture 3'
    const first = mark('a', { canvas: { ...canvas, description: '#1 ' + query } })
    const items = [...Array(400).fill({ ...label, text: 'Draft' }), label]
    const second = mark('b', { canvas: { ...canvas, description: 'x'.repeat(12000), items } })
    const { ctx, list, read, update } = access([first])
    await list({ page: 1, query })
    expect((await read(1)).text).toContain(query)
    ctx.marks.push(second)
    expect(() => update(1)).toThrow('list_notes')
    expect((await list({ page: 1, query })).notes).toMatchObject([
      { number: 1 },
      { matchingItems: [401] },
    ])
    await read(2)
    expect((await read(2, 0, 401)).text).toContain(query)
    expect(() => update(1)).toThrow('ask the reader')
  })

  it('resolves edits only to supplied or inspected notes, even if a tablet reorders them', async () => {
    const saved = mark('previous')
    const drawing = mark('drawing', { canvas })
    const { ctx, list, read, update } = access([drawing, mark('other'), saved], [saved.id])
    expect(update(1)).toBe(saved)
    expect((await list()).notes.map((n: { number: number }) => n.number)).toEqual([2, 3, 1])
    expect(() => update(2)).toThrow('read_note')
    expect((await read(2, 999)).error).toBe(true)
    expect(() => update(2)).toThrow('read_note')
    await read(2)
    expect(() => update(2)).toThrow('ask the reader')
    await list({ query: 'Solution drawing' })
    ctx.marks.reverse()
    expect(update(2, true)).toBe(drawing)
    expect(() => update(3)).toThrow('read_note')
    expect(() => update(4)).toThrow('read_note')
    ctx.marks = [{ ...drawing, canvas: { ...canvas, key: 'new-ink' } }]
    expect(() => update(2, true)).toThrow('changed')
    expect(update(2)?.canvas?.key).toBe('new-ink')
    await read(2)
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

  it('restarts pagination if a saved stroke moves the last drawing to the front', async () => {
    const marks = Array.from({ length: 21 }, (_, i) => mark(String(i), { canvas }))
    const { ctx, list } = access(marks)
    const { nextOffset: offset } = await list()
    await expect(list({ offset, page: 1 })).rejects.toThrow('Restart list_notes')
    await list()
    const changed = { ...marks[20], canvas: { ...canvas, key: 'new-ink' } }
    ctx.marks = [changed, ...marks.slice(0, 20)]
    await expect(list({ offset })).rejects.toThrow('Restart list_notes')
    const first = await list()
    expect(first.notes[0]).toMatchObject({ number: 21, text: changed.note })
    expect((await list({ offset: first.nextOffset })).notes).toMatchObject([{ number: 20 }])
    expect(ctx.notes).toHaveLength(21)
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

  it('checks truncated labels and inspects a specific object without paging through 270 text boxes', async () => {
    using _bounds = vi
      .spyOn(geometry, 'boxFor')
      .mockReturnValue({ x: 1, y: 1, width: 30, height: 20 })
    const text = 'x'.repeat(2000)
    const label = { type: 'text', x: 1, y: 1, size: 12, color: 'blue', text } as const
    const items = [...Array(270).fill(label), { ...label, text: 'Lecture 3' }]
    const dense = mark('dense', {
      note: '',
      canvas: { ...canvas, label: text, description: text.repeat(6), items },
    })
    const { ctx, list, read, update } = access([mark('one', { note: 'Lecture 3' }), dense])
    const { notes } = await list({ query: 'Lecture 3' })
    expect(notes).toHaveLength(2)
    expect(notes[1].matchingItems).toEqual([271])
    expect((await read(2)).text).toContain('nextOffset')
    expect(() => update(2)).toThrow('ask the reader')
    await list({ query: 'xxxx' })
    const move = (item: number) =>
      noteForUpdate(ctx, { note: 2, canvas: [{ type: 'move', item, x: 3, y: 4 }] })
    expect(() => move(271)).toThrow('item number')
    expect((await read(2, 0, notes[1].matchingItems[0])).text).toContain('Lecture 3')
    expect(move(271)).toBe(dense)
    expect(() => move(270)).toThrow('item number')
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
    const edit = () => noteForUpdate(ctx, { note: 1, canvas: [{ type: 'remove', item: 701 }] })
    expect(edit).toThrow('offset 24000')
    expect((await read(1, 24000)).text).toContain('#701 arrow')
    expect(edit()).toBe(ctx.marks[0])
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
