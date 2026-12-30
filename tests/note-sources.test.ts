import { describe, expect, it, vi } from 'vitest'
import type { AppState } from '../src/renderer/state'
import { withinLimit } from '../src/renderer/chat/context'
import { consultNotes, notePage } from '../src/renderer/chat/notes'
import { saveNote } from '../src/renderer/chat/writing'
import { restoreOrigins, sourced, canvasOrigins } from '../src/renderer/canvas/origins'
import { desktopSources, editLabel, sourceEdit } from '../src/renderer/canvas/sourceEdits'
import { markClip, markFromClip } from '../src/renderer/reader/marks'
import {
  editTextSources,
  originalTextSources,
  preserveOrigins,
} from '../src/renderer/reader/noteEdits'
import type { BookPages } from '../src/renderer/reader/viewer'
import { cropPicture, type CanvasItem, type Picture } from '../src/shared/canvas'
import { transformItems, translation } from '../src/shared/canvasTransform'
import { answerSources, markSources } from '../src/shared/noteSources'
import { clipSources, sourceLimits } from '../src/shared/bookContext'
import type { Citation, Clip, Mark, Message } from '../src/shared/model'
import { readEdits, TabletDrawing } from '../src/shared/tablet'

const port: BookPages = {
  bookEnd: { page: 10, offset: 999 },
  pageFor: ({ page, offset }) => (offset === undefined ? page : Math.floor(offset / 100) + 1),
  locationFor: (page) => ({ page, offset: (page - 1) * 100 }),
  getPage: vi.fn(),
  getArea: vi.fn(),
  search: vi.fn(),
}
const canvas = {
  key: 'old',
  preview: 'data:image/webp;base64,QQ==',
  label: 'Drawing',
  description: '#1 pen',
}
const ink: CanvasItem = { type: 'pen', color: 'green', size: 2, points: [5, 6, 12, 7] }
const picture: Picture = {
  type: 'image',
  src: canvas.preview,
  x: 10,
  y: 12,
  width: 200,
  height: 150,
}
const original: Mark = {
  id: 'one',
  bookId: 'book',
  type: 'note',
  color: 'blue',
  created: 3,
  chapter: '',
  page: 1,
  quote: '',
  note: 'Keep $a^2$.\n\nLast thought.',
  canvas,
}
const visible = (mark: Mark, last = 1) => notePage(mark, { bookId: 'book', port, last })
function access(mark: Mark, last: number, clips: Clip[] = []) {
  return {
    bookId: 'book',
    marks: [mark],
    notes: [{ id: mark.id, original: mark }],
    clips,
    port,
    last,
    images: true,
    record: vi.fn(),
    shared: vi.fn(),
  }
}
const early = [{ page: 1 }]
const late = [{ page: 5 }]

function write(previous: Mark, note: string, sources: Citation[]) {
  return {
    ...previous,
    note,
    textSources: editTextSources(previous.note, originalTextSources(previous), note, sources),
  }
}

describe('sources of reused note content', () => {
  it('keeps new Markdown separate from the old text through additions, edits and deletion', () => {
    const combined = write(original, original.note.replace('\n\n', '\n\nLater **proof**\n\n'), late)
    expect(visible(combined)).toBeUndefined()
    expect(visible(combined, 5)).toBe(1)
    const edited = write(
      combined,
      'New title\n' + combined.note.replace('proof', 'identity'),
      early,
    )
    expect(visible(edited)).toBeUndefined()
    const clean = write(edited, 'New title\n' + original.note, early)
    expect(visible(clean)).toBe(1)
    expect(clean.note).toContain(original.note)
    expect(clean.canvas).toBe(original.canvas)
    expect(visible(write(combined, original.note, late))).toBe(1)
    expect(visible(write(combined, '', early))).toBe(1)
  })

  it('distinguishes a pasted duplicate from the original by its editor position', () => {
    const text = 'Repeat'
    const run = { start: 0, end: text.length, sources: early }
    const both = editTextSources(text, [run], text + text, late, { start: 0, end: 0 })
    expect(both.map((row) => row.sources)).toEqual([late, early])
    expect(editTextSources(text + text, both, text, early, run)).toEqual([run])
    expect(editTextSources(text + text, both, text, early, both[1])).toEqual([
      { ...run, sources: late },
    ])
  })

  it('lets a replacement sentence share punctuation without inheriting the removed solution', () => {
    const mixed = write(original, original.note + '\n\nSolution: 7 days.', late)
    expect(visible(write(mixed, original.note + '\n\nSummary.', early))).toBe(1)
    expect(visible(write(mixed, original.note + '\n\nIt took 7 days.', early))).toBeUndefined()
    expect(
      visible(write(mixed, original.note + '\n\n**Solution:** 7 days.', early)),
    ).toBeUndefined()
  })

  it('uses the entire clipped range after reflow and ignores references to external files', () => {
    const mark = markFromClip(
      'book',
      {
        kind: 'text',
        label: 'Excerpt',
        page: 6,
        offset: 75,
        span: { start: 75, end: 96 },
        endOffset: 150,
        text: 'A later paragraph',
      },
      'blue',
      'A note',
    )
    expect(visible(mark)).toBeUndefined()
    expect(visible(mark, 2)).toBe(1)
    expect(withinLimit(markClip(mark, 1), port, 1)).toBe(false)
    expect(withinLimit(markClip({ ...mark, endOffset: 100 }, 1), port, 1)).toBe(true)
    expect(clipSources({ kind: 'file', page: 10, text: 'Not this book', label: 'Doc' })).toEqual([])
    expect(
      withinLimit({ kind: 'file', page: 1, text: '', label: 'Pasted.png', sources: late }, port, 1),
    ).toBe(false)
    expect(
      sourceLimits([
        { page: 5, offset: 45, endOffset: 220 },
        { page: 2, offset: 180 },
        { page: 1 },
      ]),
    ).toEqual([{ page: 1 }, { page: 5, offset: 45, endOffset: 220 }])
  })

  it('recovers the original sources of old notes, moved annotations and multi-page citations', () => {
    const boxes = [1, 5].map((page) => ({ page, x: 0, y: 0, w: 1, h: 1 }))
    const old = { ...original, boxes, image: canvas.preview }
    const moved = preserveOrigins(old, { ...original, page: 1 })
    expect(visible(moved)).toBeUndefined()
    expect(visible({ ...moved, canvas: undefined })).toBeUndefined()
    expect(visible({ ...moved, note: '', textSources: undefined })).toBeUndefined()
    expect(visible({ ...moved, note: '', textSources: undefined, canvas })).toBe(1)
    expect(visible({ ...original, citations: [{ page: 1, boxes }] })).toBeUndefined()
    expect(
      visible({ ...original, citations: [{ page: 9, offset: 23, span: { start: 23, end: 101 } }] }),
    ).toBeUndefined()
    expect(visible({ ...original, citations: [{ page: 9, offset: 23, endOffset: 100 }] })).toBe(1)
  })

  it('tracks answer lookups, the question, selected ranges and inherited sources separately from links', () => {
    const answer: Message = {
      id: 'reply',
      role: 'assistant',
      text: 'The result [p. 1]',
      time: 2,
      bookId: 'book',
      chatId: 'chat',
      citations: early,
      lookups: [{ kind: 'text', locations: [{ page: 2, offset: 113, endOffset: 301 }] }],
    }
    const question: Message = {
      ...answer,
      role: 'user',
      text: 'What follows?',
      id: 'ask',
      time: 1,
      readAt: { page: 1 },
      lookups: undefined,
      clips: [{ kind: 'reply', page: 0, text: 'A quote', label: 'Quote', sources: late }],
    }
    const saved = {
      ...original,
      note: answer.text,
      citations: early,
      question: question.text,
      ...answerSources(answer, question),
    }
    expect(visible(saved, 4)).toBeUndefined()
    expect(visible(saved, 5)).toBe(1)
    expect(saved.citations).toEqual(early)
    const separate = { ...saved, ...answerSources(answer) }
    expect(visible(separate, 3)).toBeUndefined()
    expect(visible(separate, 4)).toBe(1)
    expect(visible(write(separate, '', early))).toBe(1)
    const laterQuestion = {
      ...saved,
      ...answerSources(answer, { ...question, readAt: { page: 4 } }),
    }
    expect(visible(write(laterQuestion, '', early))).toBeUndefined()
    const inherited = { ...saved, ...answerSources({ ...answer, sources: [{ page: 7 }] }) }
    expect(visible(inherited, 5)).toBeUndefined()
  })

  it('keeps only page bounds when an attached image becomes part of a drawing', () => {
    const sources = clipSources({
      page: 5,
      kind: 'page',
      text: 'Private page text',
      label: 'Chapter',
      image: canvas.preview,
    })
    expect(canvasOrigins([sourced(picture, sources)], early)).toEqual([{ sources: late }])
  })

  it('keeps an independent copy of the exact drawing and its source when Markdown changes', () => {
    const items = [ink, sourced(picture, [{ page: 3 }])]
    const mixed = write(
      { ...original, canvas: { ...canvas, origins: canvasOrigins(items, early) } },
      original.note + ' solution',
      late,
    )
    const clip = markClip(mixed, 1)
    expect(clip.sources).toEqual(late)
    expect(clip.imageSources).toEqual([{ page: 3 }])
    const clean = write(mixed, original.note, early)
    expect(visible(clean, 2)).toBeUndefined()
    expect(visible(clean, 3)).toBe(1)
    expect(withinLimit(clip, port, 3)).toBe(false)
  })

  it('retains the right object after a crop, copy, group edit, persistence, renumbering and tablet Undo', () => {
    const crop = { left: 0.1, right: 0.9, top: 0.2, bottom: 1 }
    const cut = cropPicture(sourced(picture, late), crop)
    const moved = transformItems([ink, cut, { ...cut }], [1, 2], translation(23, 18))
    const mark = { ...original, canvas: { ...canvas, origins: canvasOrigins(moved, early) } }
    const plain = structuredClone(moved)
    expect(plain[1]).toEqual({ ...cropPicture(picture, crop), x: 53, y: 60 })
    const restored = restoreOrigins(structuredClone(mark), plain)
    const drawing = new TabletDrawing(restored, false)
    const save = () => ({
      ...mark,
      canvas: { ...canvas, origins: canvasOrigins(drawing.items, early) },
    })
    drawing.apply({ type: 'remove', id: -4, targets: [2] })
    expect(visible(save())).toBeUndefined()
    drawing.apply({ type: 'remove', id: -5, targets: [3] })
    expect(visible(save())).toBe(1)
    expect(plain[0]).toEqual(ink)
    drawing.apply(drawing.history(false)!)
    expect(visible(save())).toBeUndefined()
    drawing.apply(drawing.history(true)!)
    expect(visible(save())).toBe(1)
    const add = drawing.edit(drawing.scene, [...drawing.items, cut], false)
    expect(JSON.stringify(add)).not.toMatch(/page|offset|source|origin/i)
    expect(JSON.stringify(restored)).toBe(JSON.stringify(plain))
    expect(() => readEdits([{ ...add, id: -9, item: { ...cut, sources: late } }])).toThrow(
      'Invalid tablet',
    )
  })

  it('keeps only the surviving words when a pasted addition is deleted from a saved label', () => {
    const text = { type: 'text', text: 'Start', x: 1, y: 1, color: 'blue', size: 20 } as const
    const mixed = editLabel(sourced(text, early), { ...text, text: 'Start + proof' }, late)
    const origins = canvasOrigins([mixed], early)
    expect(origins?.[0].sources).toEqual(late)
    const [saved] = restoreOrigins(
      { ...original, canvas: { ...canvas, origins } },
      structuredClone([mixed]),
    )
    expect(canvasOrigins([editLabel(saved, text, late)], early)).toEqual([{ sources: early }])
    const copy = editLabel(saved, { ...text, text: 'proof' }, early)
    expect(canvasOrigins([copy], early)).toEqual([{ sources: late }])
    const desktop = desktopSources('book', early)
    desktop.copyText(saved, mixed.text, 0)
    const empty = { ...text, text: '' }
    const pasted = desktop.label(
      empty,
      { ...text, text: mixed.text },
      {
        text: mixed.text,
        selection: { start: 0, end: 0 },
      },
    )
    expect(canvasOrigins([pasted], early)).toEqual(origins)
    expect(canvasOrigins([desktop.label(pasted, text)], early)).toEqual([{ sources: early }])
  })

  it('captures reflowed tablet edits once, then restores their limits without sending them to the tablet', () => {
    const drawing = new TabletDrawing([sourced(ink, early)], true)
    const at = vi.fn(() => [{ page: 5, offset: 80, endOffset: 200 }])
    const edit = sourceEdit({ type: 'add', id: -2, item: picture }, drawing.scene, at)
    expect(JSON.stringify(edit)).not.toMatch(/sources|ranges|endOffset/)
    drawing.apply(edit)
    const saved = () => ({
      ...original,
      canvas: { ...canvas, origins: canvasOrigins(drawing.items, early) },
    })
    expect(visible(saved())).toBeUndefined()
    expect(visible(saved(), 2)).toBe(1)
    drawing.apply(sourceEdit(drawing.history(false)!, drawing.scene, at))
    expect(visible(saved())).toBe(1)
    drawing.apply(sourceEdit(drawing.history(true)!, drawing.scene, at))
    expect(visible(saved())).toBeUndefined()
    expect(at).toHaveBeenCalledTimes(1)
  })

  it('keeps pasted desktop label sources through concurrent tablet moves, Undo and Redo', () => {
    const label = sourced(
      { type: 'text', text: 'Start', x: 1, y: 1, color: 'blue', size: 20 } as const,
      early,
    )
    const drawing = new TabletDrawing([label], false)
    const base = drawing.scene
    const edit = drawing.edit(
      base,
      [sourced({ ...label, text: 'Start + later proof' }, late)],
      false,
    )
    drawing.apply(edit)
    drawing.apply(drawing.edit(base, [{ ...label, y: 19 }], true))
    expect(drawing.items[0]).toMatchObject({ text: 'Start + later proof', y: 19 })
    const sources = () => canvasOrigins(drawing.items, early)?.[0].sources
    expect(sources()).toEqual(late)
    drawing.apply(drawing.history(false)!)
    expect(sources()).toEqual(late)
    drawing.apply(drawing.history(false)!)
    expect(sources()).toEqual(early)
    drawing.apply(drawing.history(true)!)
    expect(sources()).toEqual(late)
    expect(JSON.stringify(edit)).not.toMatch(/page|source|origin/i)
  })

  it('keeps the first page anchor when annotating the second half of a PDF highlight', async () => {
    const highlight: Mark = {
      ...original,
      type: 'highlight',
      note: '',
      canvas: undefined,
      quote: 'Across two pages',
      boxes: [1, 2].map((page) => ({ page, x: 0, y: 0, w: 1, h: 1 })),
    }
    const app = { opened: { id: 'book' }, library: { settings: {} } } as AppState
    const put = vi.fn(async () => true)
    const annotate = (last: number) =>
      saveNote(
        {
          name: 'add_note',
          accessId: 'grant',
          page: 2,
          reference: 1,
          text: 'Compare both halves.',
        },
        app,
        access(highlight, last, [markClip(highlight, 2)]),
        [],
        put,
        'call',
        new AbortController().signal,
        [],
      )
    await expect(annotate(1)).rejects.toThrow('selection has changed')
    const result = await annotate(2)
    expect(result).toMatchObject({ page: 1, boxes: highlight.boxes, quote: highlight.quote })
    expect(visible(result)).toBeUndefined()
    expect(visible(result, 2)).toBe(1)
  })

  it('keeps the surviving copy’s source when Codex removes a unique excerpt', async () => {
    const mark = write({ ...original, note: '42.' }, '42.42', late)
    const saved = await saveNote(
      {
        name: 'add_note',
        accessId: 'grant',
        page: 1,
        note: 1,
        keepAnchor: true,
        find: '42.',
        text: '',
      },
      { opened: { id: 'book' }, library: { settings: {} } } as AppState,
      access(mark, 5),
      [],
      async () => true,
      'call',
      new AbortController().signal,
      early,
    )
    expect(saved.note).toBe('42')
    expect(saved.textSources).toEqual([{ start: 0, end: 2, sources: late }])
    expect(visible(saved)).toBeUndefined()
  })

  it('applies turn sources only to new Codex content and records dependencies when a note is actually returned', async () => {
    const put = vi.fn(async () => true)
    const app = { opened: { id: 'book' }, library: { settings: {} } } as AppState
    const tool = {
      name: 'add_note',
      accessId: 'grant',
      page: 1,
      keepAnchor: true,
      note: 1,
    } as const
    const save = (mark: Mark, text?: string) =>
      saveNote(
        { ...tool, color: 'rose', text },
        app,
        access(mark, 5),
        [],
        put,
        'call',
        new AbortController().signal,
        late,
      )
    expect(visible(await save(original))).toBe(1)
    const combined = await save(original, original.note + '\n\nLater proof')
    expect(visible(combined)).toBeUndefined()
    const ctx = access(combined, 1)
    const used = ctx.shared
    const list = { name: 'list_notes', accessId: 'grant', offset: 0 } as const
    const read = { name: 'read_note', accessId: 'grant', offset: 0, note: 1 } as const
    expect(JSON.parse((await consultNotes(list, ctx)).text).notes).toEqual([])
    expect((await consultNotes(read, ctx)).error).toBe(true)
    expect(used).not.toHaveBeenCalled()
    ctx.last = 5
    expect((await consultNotes(read, ctx)).text).toContain('Later proof')
    expect(markSources(used.mock.calls[0][0])).toEqual(late)
    const removed = await save(combined, original.note)
    expect(visible(removed)).toBe(1)
    expect(removed).toMatchObject({ ...original, color: 'rose' })
    await expect(
      saveNote(
        { ...tool, keepAnchor: false, reference: 1, note: undefined, text: 'New' },
        app,
        access(combined, 1, [markClip(original, 1)]),
        [],
        put,
        'call',
        new AbortController().signal,
        [],
      ),
    ).rejects.toThrow('selection has changed')
  })
})
