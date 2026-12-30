import { canvasSource, type CanvasItem, type Label, type Plot } from '../../shared/canvas'
import { sourceLimits } from '../../shared/bookContext'
import type { Citation, Location, Mark, TextSources, TextSpan } from '../../shared/model'
import { anchorSources, sameSources, sameTextSources } from '../../shared/noteSources'
import type { DrawingEdit, Scene } from '../../shared/tablet'
import {
  markdownCopy,
  pastedMarkdown,
  pastedSources,
  rememberCopy,
  rememberMarkdown,
} from '../reader/copied'
import { editTextSources } from '../reader/noteEdits'
import type { ViewPort } from '../reader/viewer'
import { sourced } from './origins'

// The paired tablet can stay on an earlier canvas as the reader moves on.
// Capture the desktop's location at the edit, before any async rendering.
export function editingSources(mark: Mark, position?: Location, port?: ViewPort | null) {
  const anchor = anchorSources(mark)
  if (!position || !port || position.page === port.pageFor(mark)) return anchor
  const { page, offset } = position
  return sourceLimits([...anchor, { page, offset, endOffset: port.locationFor(page + 1).offset }])
}

function content(item: CanvasItem | undefined) {
  if (item?.type === 'text') return item.text
  if (item?.type === 'plot') return [item.expression, item.from, item.to].join('\n')
  return ''
}

export function editLabel<T extends Label | Plot>(
  previous: CanvasItem | undefined,
  next: T,
  added: Citation[],
  changed?: TextSpan & { pasted?: TextSources },
): T {
  const before = content(previous)
  const origin = previous?.[canvasSource]
  if ((!origin || !before) && !changed?.pasted) return sourced(next, added)
  const old = origin?.ranges ?? [
    { start: 0, end: before.length, sources: origin?.sources ?? added },
  ]
  const ranges = editTextSources(before, old, content(next), added, changed)
  const sources = sourceLimits(ranges.flatMap((range) => range.sources))
  return { ...next, [canvasSource]: ranges.length > 1 ? { sources, ranges } : { sources } }
}

export type LabelPaste = { text: string; selection?: TextSpan }

// This adapter is installed only on the desktop. Native text fields use
// the same local copy information as Markdown, without a clipboard format.
export function desktopSources(book: string, sources: Citation[]) {
  return {
    add: (item: CanvasItem) => (item[canvasSource] ? item : sourced(item, sources)),
    pastedImage: (image: HTMLImageElement) => pastedSources(book, image),
    sameLabelSources(previous: CanvasItem, next: CanvasItem) {
      const a = previous[canvasSource],
        b = next[canvasSource]
      return (
        a === b ||
        (!!a &&
          !!b &&
          sameSources(a.sources, b.sources) &&
          sameTextSources(a.ranges ?? [], b.ranges ?? []))
      )
    },
    copyText(item: CanvasItem | undefined, text: string, start: number, paste?: LabelPaste) {
      const origin = item?.[canvasSource]
      if (item?.type === 'text' && origin?.ranges) {
        rememberMarkdown(markdownCopy(book, text, origin.ranges, start))
        return
      }
      // A plot field can be copied before the form has been submitted.
      const copied = paste && pastedSources(book, paste.text)
      const bounds = origin?.sources ?? sources
      rememberCopy(book, text, copied ? sourceLimits([...bounds, ...copied]) : bounds)
    },
    label<T extends Label | Plot>(
      previous: CanvasItem | undefined,
      next: T,
      paste?: LabelPaste,
      range?: TextSpan,
    ) {
      const copied = paste && pastedMarkdown(book, paste.text)
      const selection = paste?.selection
      const exact =
        selection &&
        previous?.type === 'text' &&
        next.type === 'text' &&
        next.text ===
          previous.text.slice(0, selection.start) + paste.text + previous.text.slice(selection.end)
      return editLabel(
        previous,
        next,
        copied?.sources ?? sources,
        exact ? { ...selection, pasted: copied?.ranges } : range,
      )
    },
  }
}

// Apply private metadata on the desktop only. Undo and Redo already carry
// the original immutable objects. Moves and crops preserve them as well.
export function sourceEdit(edit: DrawingEdit, scene: Scene, at: () => Citation[]): DrawingEdit {
  if (!('item' in edit) || edit.item[canvasSource]) return edit
  if (edit.type === 'add') return { ...edit, item: sourced(edit.item, at()) }
  const item = edit.item
  if (item.type !== 'text' && item.type !== 'plot') return edit
  const previous = scene.items[scene.ids.indexOf(edit.target)]
  if (!previous || content(previous) === content(item)) return edit
  return { ...edit, item: editLabel(previous, item, at()) }
}
