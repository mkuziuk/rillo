import { describe, expect, it } from 'vitest'
import { canvasOrigins, sourced } from '../src/renderer/canvas/origins'
import { desktopSources } from '../src/renderer/canvas/sourceEdits'
import { InputHistory } from '../src/renderer/reader/inputHistory'
import type { TextSpan } from '../src/shared/model'
import { TabletDrawing } from '../src/shared/tablet'
import {
  markdownCopy,
  pastedMarkdown,
  pastedSources,
  rememberCopy,
  rememberMarkdown,
} from '../src/renderer/reader/copied'
import { editTextSources } from '../src/renderer/reader/noteEdits'

const early = [{ page: 1 }]
const late = [{ page: 5 }]
const text = 'left same same right'
const origins = [
  { start: 0, end: 9, sources: early },
  { start: 10, end: text.length, sources: late },
]
const selection = text.slice(5, 14)
const clipped = [
  { start: 0, end: 4, sources: early },
  { start: 5, end: 9, sources: late },
]

describe('local Markdown transfers', () => {
  it('clips both ends of a selection and splices repeated words at the given positions', () => {
    rememberMarkdown(markdownCopy('book', selection, origins, 5))
    const copy = pastedMarkdown('book', selection)!
    expect(copy).toEqual({ sources: late, ranges: clipped })
    expect(pastedSources('book', selection)).toEqual(late)
    const paste = (before: string, start: number, end: number) =>
      editTextSources(
        before,
        [{ start: 0, end: before.length, sources: early }],
        before.slice(0, start) + selection + before.slice(end),
        copy.sources,
        { start, end, pasted: copy.ranges },
      )
    expect(paste('', 0, 0)).toEqual(clipped)
    expect(paste('A same B', 2, 6)).toEqual([
      { start: 0, end: 6, sources: early },
      { start: 7, end: 11, sources: late },
      { start: 11, end: 13, sources: early },
    ])
    expect(paste(selection, 0, selection.length)).toEqual(clipped)
    expect(pastedMarkdown('book', selection)?.ranges).toEqual(clipped)
  })

  it('keeps only aggregate bounds for ambiguous, altered or non-Markdown copies', () => {
    rememberMarkdown(markdownCopy('book', selection, origins, 5))
    expect(pastedMarkdown('other', selection)).toBeUndefined()
    expect(pastedMarkdown('book', 'different')).toBeUndefined()
    expect(pastedMarkdown('book', ' ' + selection)).toEqual({
      sources: late,
      ranges: [{ start: 0, end: selection.length + 1, sources: late }],
    })
    rememberMarkdown(markdownCopy('book', 'same', origins))
    expect(pastedMarkdown('book', 'same')?.ranges).toEqual([{ start: 0, end: 4, sources: late }])
    rememberCopy('book', 'same', early)
    expect(pastedMarkdown('book', 'same')?.ranges).toEqual([{ start: 0, end: 4, sources: early }])
    rememberCopy('book', 'same', [])
    expect(pastedMarkdown('book', 'same')).toBeUndefined()
  })

  it('uses the native caret for repeated characters and checks composition replacements', () => {
    const change = (value: string, inputType: string, caret: number, data: string | null = null) =>
      new InputHistory<TextSpan | undefined>().change(
        '水水',
        undefined,
        { value, selectionStart: caret, selectionEnd: caret },
        { inputType, data },
        (range) => range,
      )
    expect(change('水', 'deleteContentForward', 0)).toEqual({ start: 0, end: 1 })
    expect(change('水', 'deleteContentBackward', 1)).toEqual({ start: 1, end: 2 })
    expect(change('水水水', 'insertText', 1, '水')).toEqual({ start: 0, end: 0 })
    expect(change('海水', 'insertCompositionText', 1, '海')).toEqual({ start: 0, end: 1 })
    expect(change('海水', 'insertCompositionText', 2, '海')).toBeUndefined()
  })

  it('keeps paired Undo in sync when a paste changes only the source of a label', () => {
    const text = { type: 'text', text: '42', x: 2, y: 3, size: 20, color: 'blue' } as const
    const original = sourced(text, early)
    const desktop = desktopSources('book', early)
    rememberCopy('book', '42', late)
    const next = desktop.label(original, text, { text: '42', selection: { start: 0, end: 2 } })
    expect(desktop.sameLabelSources(original, next)).toBe(false)
    const host = new TabletDrawing([original], true)
    const peer = new TabletDrawing([text], true)
    const edit = host.edit(host.scene, [next], false)
    const wire = structuredClone(edit)
    expect(wire).toEqual({ type: 'replace', id: 2, target: 1, item: text, fields: ['text'] })
    host.apply(edit)
    peer.apply(wire)
    expect(canvasOrigins(host.items, early)).toEqual([{ sources: late }])
    const undo = peer.history(false)!
    host.apply(undo)
    peer.apply(undo)
    expect(canvasOrigins(host.items, early)).toEqual([{ sources: early }])
    expect(peer.history(true)).toEqual(host.history(true))
  })

  it('recognizes the extra newline of a line-wise paste and keeps drags independent', () => {
    rememberMarkdown(markdownCopy('book', selection, origins, 5, true))
    const drag = markdownCopy('book', 'same', origins, 5)
    expect(pastedMarkdown('book', 'same', drag)?.sources).toEqual(early)
    expect(pastedMarkdown('book', selection + '\n')?.ranges).toEqual(clipped)
    expect(pastedSources('book', selection)).toEqual(late)
  })
})
