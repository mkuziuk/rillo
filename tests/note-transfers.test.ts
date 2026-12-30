import { describe, expect, it } from 'vitest'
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
    expect(pastedMarkdown('book', ' ' + selection)).toEqual({ sources: late })
    rememberMarkdown(markdownCopy('book', 'same', origins))
    expect(pastedMarkdown('book', 'same')).toEqual({ sources: late })
    rememberCopy('book', 'same', early)
    expect(pastedMarkdown('book', 'same')).toEqual({ sources: early })
    rememberCopy('book', 'same', [])
    expect(pastedMarkdown('book', 'same')).toBeUndefined()
  })

  it('recognizes the extra newline of a line-wise paste and keeps drags independent', () => {
    rememberMarkdown(markdownCopy('book', selection, origins, 5, true))
    const drag = markdownCopy('book', 'same', origins, 5)
    expect(pastedMarkdown('book', 'same', drag)?.sources).toEqual(early)
    expect(pastedMarkdown('book', selection + '\n')?.ranges).toEqual(clipped)
    expect(pastedSources('book', selection)).toEqual(late)
  })
})
