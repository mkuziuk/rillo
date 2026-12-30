import { describe, expect, it, vi } from 'vitest'
import type { BookLookup, Citation, Clip, Message } from '../src/shared/model'
import { maxPromptContents, maxToolText, sourceLimits } from '../src/shared/bookContext'
import {
  accessiblePage,
  canAttach,
  consultBook,
  contentsFor,
  withinLimit,
} from '../src/renderer/chat/context'
import { priorTurns, replySources } from '../src/renderer/chat/history'
import { findInText } from '../src/renderer/reader/text'
import type { BookPages, ReadingState } from '../src/renderer/reader/viewer'

const fixed: BookPages = {
  bookEnd: { page: 2 },
  pageFor: ({ page }) => Math.min(2, Math.max(1, page)),
  locationFor: (page) => ({ page: Math.min(page, 2) }),
  getPage: vi.fn(),
  getArea: vi.fn(),
  search: vi.fn(),
}
const flow: BookPages = {
  ...fixed,
  bookEnd: { page: 2, offset: 199 },
  pageFor: ({ page, offset }) =>
    offset === undefined ? page : Math.min(2, Math.floor(offset / 100) + 1),
  locationFor: (page) => ({ page, offset: Math.min(200, (page - 1) * 100) }),
}
const question: Message = {
  id: 'q',
  bookId: 'book',
  chatId: 'chat',
  text: 'Question',
  time: 1,
  role: 'user',
}
const answer: Message = { ...question, id: 'a', text: 'The secret', role: 'assistant' }
const quote: Clip = {
  kind: 'reply',
  page: 0,
  label: 'Codex quote',
  text: 'secret',
  reply: { id: answer.id, start: 4 },
}
const page: Clip = { kind: 'page', page: 3, label: 'Page 3', text: 'Later text' }
const area = { x: 0, y: 0, w: 1, h: 1 }

describe('reusing book context across turns', () => {
  it('only lets the note tools reuse visuals from eligible recent answers', () => {
    const visual = { title: 'The graph', height: 190, html: '<svg></svg>' }
    const reply = { ...answer, visuals: [visual], sources: [{ page: 2 }] }
    const prior = priorTurns([reply], fixed, 2)
    expect(prior.visuals).toEqual([visual])
    expect(prior.history[0].text).toContain(visual.title)
    expect(JSON.stringify(prior.history)).not.toContain(visual.html)
    expect(priorTurns([reply], fixed, 1).visuals).toEqual([])
    expect(priorTurns([{ ...reply, interrupted: true }], fixed, 2).visuals).toEqual([])
    expect(priorTurns([reply, ...Array(18).fill(question)], fixed, 2).visuals).toEqual([])
  })
  it('only exempts exact text that still exists from the current page limit', () => {
    const selection: Clip = { ...page, kind: 'text', selectedText: true, pinned: true, page: 1 }
    const fixedText = { ...selection, boxes: [{ ...area, page: 2 }] }
    const flowingText = { ...selection, offset: 75, span: { start: 75, end: 200 } }
    for (const allow of [false, true]) {
      expect(canAttach(fixedText, fixed, 1, allow)).toBe(true)
      expect(canAttach({ ...fixedText, page: 3 }, fixed, 1, allow)).toBe(false)
      expect(canAttach({ ...fixedText, boxes: [{ ...area, page: 3 }] }, fixed, 1, allow)).toBe(
        false,
      )
      expect(canAttach(flowingText, flow, 1, allow)).toBe(true)
      expect(canAttach({ ...flowingText, span: { start: 75, end: 201 } }, flow, 1, allow)).toBe(
        false,
      )
      expect(canAttach({ ...selection, sources: [page], boxes: [area] }, fixed, 1, allow)).toBe(
        false,
      )
    }
  })

  it('withholds old note snapshots even after the underlying note changes or disappears', () => {
    const clip: Clip = { ...page, kind: 'text', markId: 'old', page: 1, text: 'Later solution' }
    const messages = [{ ...question, clips: [clip] }, answer]
    const limited = priorTurns(messages, fixed, 1)
    expect(limited.history).toEqual([{ role: 'user', text: question.text }])
    expect(limited.resolveClip(clip).sources).toEqual([fixed.bookEnd])
    expect(priorTurns(messages, fixed, 2).history[0].text).toContain(clip.text)
    const mark = {
      bookId: question.bookId,
      id: 'old',
      page: 1,
      created: 0,
      chapter: '',
      type: 'note' as const,
      color: 'blue' as const,
      quote: '',
      note: clip.text,
      citations: [{ page: 3 }],
    }
    expect(priorTurns(messages, fixed, 2, { marks: [mark] }).history).toEqual(limited.history)
    const tracked = { ...clip, sources: [{ page: 1 }] }
    expect(limited.resolveClip(tracked)).toBe(tracked)
  })

  it('distinguishes past conversation from live fixed pages and offsets after Undo', () => {
    for (const [port, clip] of [
      [fixed, page],
      [fixed, { ...page, page: 2, boxes: [{ ...area, page: 3 }] }],
      [flow, { ...page, offset: 200 }],
      [flow, { ...page, offset: 150, endOffset: 201 }],
    ] satisfies [BookPages, Clip][]) {
      const messages = [{ ...question, clips: [clip] }, answer]
      expect(priorTurns(messages, port, 2).history).toEqual([{ role: 'user', text: question.text }])
      const allowed = priorTurns(messages, port, 2, { allowUnavailable: true })
      expect(allowed.history.at(-1)?.text).toBe(answer.text)
      expect(allowed.history[0].text).toContain('[p. ' + clip.page + '] Later text')
      expect(withinLimit(allowed.resolveClip(quote), port, 2)).toBe(false)
    }
    expect(accessiblePage({ page: 8, offset: 135, endOffset: 200 }, flow, 2)).toBe(2)
  })

  it('does not trust the same page number in a different edition after Undo', () => {
    const changed = [
      { ...question, sourceEditId: 'edited', clips: [{ ...page, page: 1 }] },
      { ...answer, sourceEditId: 'edited', sources: [{ page: 1 }] },
    ]
    expect(priorTurns(changed, fixed, 1, { currentEdit: 'edited' }).history).toHaveLength(2)
    const restored = priorTurns(changed, fixed, 1)
    expect(restored.history).toEqual([])
    expect(withinLimit(restored.resolveClip(quote), fixed, 1)).toBe(false)
    const full = priorTurns(changed, fixed, 2, { allowUnavailable: true })
    expect(full.history[0].text).toContain('Later text')
    expect(full.history[1].text).toBe(answer.text)
    expect(
      priorTurns([{ ...answer, id: 'later', sources: full.sources }], fixed, 1).history,
    ).toEqual([])
  })

  it('keeps a copied question and the reply it influenced out of narrower history', () => {
    const copied = { ...question, sources: [{ page: 1, offset: 75, endOffset: 150 }] }
    const turns = [copied, { ...answer, sources: [] }]
    expect(priorTurns(turns, flow, 1).history).toEqual([])
    expect(priorTurns(turns, flow, 2).history.map((m) => m.text)).toEqual([
      question.text,
      answer.text,
    ])
    expect(priorTurns(turns, flow, 2).sources).toEqual(copied.sources)
  })

  it('binds old nested quotes outside the recent window to the original question', () => {
    const second = { ...answer, id: 'second', text: 'Another secret' }
    const messages = [
      { ...question, clips: [page] },
      answer,
      { ...question, clips: [quote] },
      second,
      ...Array.from({ length: 22 }, (_, i) => ({ ...question, id: 'skip' + i, interrupted: true })),
      { ...question, clips: [{ ...quote, reply: { id: second.id, start: 8 } }] },
      { ...answer, id: 'third' },
    ]
    const limited = priorTurns(messages, fixed, 2)
    expect(limited.history).toEqual([{ role: 'user', text: question.text }])
    expect(limited.resolveClip(quote).sources).toEqual([{ page: 3 }])
    expect(priorTurns(messages, fixed, 2, { allowUnavailable: true }).history).toHaveLength(2)
  })

  it('checks the question even when only its answer falls in the recent window', () => {
    const interrupted = Array.from({ length: 19 }, () => ({ ...question, interrupted: true }))
    expect(
      priorTurns([{ ...question, readAt: { page: 3 } }, answer, ...interrupted], fixed, 2).history,
    ).toEqual([])
  })

  it('still checks the original question on a retry from an earlier page', () => {
    const retry = { ...answer, sources: [{ page: 1 }] }
    const limited = priorTurns([{ ...question, readAt: { page: 3 } }, retry], fixed, 2)
    expect(limited.history).toEqual([])
    expect(withinLimit(limited.resolveClip(quote), fixed, 2)).toBe(false)
  })

  it('does not weaken the saved bounds of a quote when Undo shortens the book', () => {
    const saved = { ...quote, sources: [{ page: 3 }] }
    const messages = [
      question,
      { ...answer, lookups: [{ kind: 'contents' as const, locations: [] }] },
      ...Array.from({ length: 20 }, () => ({ ...question, interrupted: true })),
      { ...question, clips: [saved] },
      { ...answer, id: 'later', text: 'Derived from the quote' },
    ]
    const limited = priorTurns(messages, fixed, 2)
    expect(limited.history).toEqual([{ role: 'user', text: question.text }])
    expect(withinLimit(limited.resolveClip(saved), fixed, 2)).toBe(false)
    expect(withinLimit(limited.resolveClip(quote), fixed, 2)).toBe(false)
    expect(replySources(messages, fixed.bookEnd).replies.get(answer.id)).toEqual([{ page: 3 }])
    const short = priorTurns(
      messages.filter((m) => !m.interrupted),
      fixed,
      2,
    )
    expect(short.history.map((m) => m.role)).toEqual(['user', 'user'])
  })

  it('protects pre-upgrade replies from unrecorded outlines and inherited deleted pages', () => {
    const old = [
      { ...question, readAt: { page: 1 } },
      { ...answer, text: 'Next chapter' },
    ]
    const limited = priorTurns(old, fixed, 1)
    expect(limited.history).toEqual([{ role: 'user', text: question.text }])
    expect(withinLimit(limited.resolveClip(quote), fixed, 1)).toBe(false)
    expect(priorTurns(old, fixed, 2).history.at(-1)?.text).toBe('Next chapter')
    const turns = [
      { ...question, clips: [page] },
      answer,
      question,
      { ...answer, id: 'again', text: 'An uncited paraphrase' },
    ]
    expect(priorTurns(turns, fixed, 2).history.map((m) => m.role)).toEqual(['user', 'user'])
    expect(priorTurns(turns, fixed, 2, { allowUnavailable: true }).history).toHaveLength(4)
  })

  it('carries old questions into later replies even after a missing or interrupted answer', () => {
    for (const previous of [[], [{ ...answer, id: 'stopped', interrupted: true }]]) {
      const turns = [{ ...question, clips: [page] }, ...previous, question, answer]
      const limited = priorTurns(turns, fixed, 2)
      expect(limited.history.map((m) => m.role)).toEqual(['user', 'user'])
      expect(withinLimit(limited.resolveClip(quote), fixed, 2)).toBe(false)
      expect(priorTurns(turns, fixed, 2, { allowUnavailable: true }).history.at(-1)?.text).toBe(
        answer.text,
      )
    }
  })

  it('keeps older lookups with missing endpoints and orphaned quotes out of a partial book', () => {
    const old: BookLookup[] = [
      { kind: 'contents', locations: [] },
      { kind: 'text', locations: [{ page: 1, offset: 0 }] },
      { kind: 'search', locations: [{ page: 1, offset: 25, span: { start: 25, end: 29 } }] },
    ]
    for (const lookup of old) {
      const messages = [{ ...answer, lookups: [lookup] }]
      expect(priorTurns(messages, flow, 1).history).toEqual([])
      expect(priorTurns(messages, flow, 2).history).toHaveLength(1)
    }
    const orphan = [{ ...question, clips: [quote] }]
    expect(priorTurns(orphan, flow, 1).history[0].text).toBe(question.text)
    expect(priorTurns(orphan, flow, 2).history[0].text).toContain(quote.text)
  })

  it('tracks only included history, including uncited answers and visual titles', () => {
    const source = { page: 1, offset: 10, endOffset: 101 }
    const visible = { ...question, readAt: { page: 1, offset: 10 } }
    const old = {
      ...answer,
      sources: [source],
      visuals: [{ title: 'secret', html: '', height: 100 }],
    }
    const full = priorTurns([visible, old], flow, 2)
    expect(full.sources).toEqual([source])
    expect(full.history[1].text).toMatch(/Visual: secret/)
    const next = { ...answer, id: 'next', text: 'Paraphrase', sources: full.sources }
    const limited = priorTurns([visible, old, question, next], flow, 1)
    expect(limited.history.map((m) => m.text)).toEqual(['Question', 'Question'])
    expect(limited.sources).toEqual([{ page: 1, offset: 10, endOffset: 11 }])
    const filler = Array.from({ length: 18 }, () => question)
    expect(priorTurns([visible, old, ...filler], flow, 2).sources).toEqual([])
  })

  it('retains the farthest box and text endpoint without copying payloads or accumulating history', () => {
    const limits = sourceLimits([
      { page: 3, boxes: [{ ...area, page: 4 }] },
      { page: 1, offset: 10, span: { start: 10, end: 65 }, query: 'private' },
      { page: 9, offset: 2, endOffset: 104, label: 'private' },
      { page: 2, offset: 99 },
    ])
    expect(limits).toEqual([{ page: 4 }, { page: 9, offset: 2, endOffset: 104 }])
    expect(sourceLimits([...limits, ...limits])).toEqual(limits)
  })
})

describe('sources gathered by the reader', () => {
  const reading: ReadingState = {
    position: { page: 1, pages: 4, fraction: 0, chapter: '' },
    spread: 1,
    chapters: [
      { page: 1, depth: 0, label: 'Introduction' },
      { page: 1, depth: 1, offset: 100, label: 'Moved chapter' },
      { page: 2, depth: 0, label: 'Later chapter' },
    ],
  }

  it('excludes a stale chapter number at the text boundary and accounts for compressed labels', () => {
    expect(contentsFor(reading, 1, flow).text).toBe('1 · Introduction')
    const outline = contentsFor(
      { ...reading, chapters: [], pageLabels: ['i', '1', '2', 'secret'] },
      3,
      fixed,
    )
    expect(outline.text).toContain('2–3 = "1–2"')
    expect(outline.text).not.toContain('secret')
    expect(outline.prompt).toEqual([{ page: 3 }])
  })

  it('distinguishes the automatic prefix from the longer tool response and its cutoff', () => {
    const outline = contentsFor(
      {
        ...reading,
        chapters: [
          { page: 1, depth: 0, label: 'a'.repeat(maxPromptContents) },
          { page: 2, depth: 0, label: 'second' },
          { page: 3, depth: 0, label: 'b'.repeat(maxToolText) },
          { page: 4, depth: 0, label: 'never shared' },
        ],
      },
      4,
      fixed,
    )
    expect(outline.text.length).toBe(maxToolText)
    expect(outline.text.slice(0, maxPromptContents)).not.toContain('second')
    expect(outline.text).toContain('second')
    expect(outline.prompt).toEqual([{ page: 1 }])
    expect(outline.extra).toEqual([{ page: 3 }])
  })

  function access(port: BookPages) {
    const records: BookLookup[] = []
    return {
      port,
      last: 2,
      contents: '',
      images: true,
      anchors: new Map<number, Citation>(),
      signal: new AbortController().signal,
      record: (lookup: BookLookup) => records.push(lookup),
      records,
    }
  }

  it('tracks the entire suffix of the last search match on a page, keeping the first jump', async () => {
    const text = 'key' + ' '.repeat(87) + 'key' + '\n '.repeat(12) + 'secret'
    const hits = [...findInText(text, 'key')].map((hit) => ({
      ...hit,
      offset: hit.span.start,
      page: 1,
    }))
    const ctx = access({ ...flow, search: async () => hits })
    const result = await consultBook({ name: 'search_book', query: 'key' }, ctx)
    expect(result.text).toContain('key secret')
    expect(ctx.records[0].locations).toMatchObject([
      { page: 1, offset: 0, span: { start: 0, end: 3 }, endOffset: text.length },
    ])
    const reply = { ...answer, sources: [], lookups: ctx.records }
    expect(priorTurns([reply], flow, 1).history).toEqual([])
    expect(priorTurns([reply], flow, 2).history).toHaveLength(1)
    const first = access({ ...flow, search: async () => hits.slice(0, 1) })
    await consultBook({ name: 'search_book', query: 'key' }, first)
    expect(priorTurns([{ ...reply, lookups: first.records }], flow, 1).history).toHaveLength(1)
  })

  it('records the original page end for text, rendered pages and cropped previews', async () => {
    const ctx = access({
      ...flow,
      getPage: async (n, image) => ({
        ...page,
        page: n,
        offset: 0,
        endOffset: 125,
        image: image ? 'preview' : undefined,
      }),
      getArea: async () => ({ image: 'preview', endOffset: 125 }),
    })
    await consultBook({ name: 'read_pages', first: 1 }, ctx)
    await consultBook({ name: 'view_page', page: 1 }, ctx)
    await consultBook({ name: 'view_page', page: 1, area }, ctx)
    for (const lookup of ctx.records) {
      expect(lookup.locations).toMatchObject([{ page: 1, offset: 0, endOffset: 125 }])
      const reply = { ...answer, sources: [], lookups: [lookup] }
      expect(priorTurns([reply], flow, 1).history).toEqual([])
    }
    expect(ctx.records).toHaveLength(3)
  })
})
