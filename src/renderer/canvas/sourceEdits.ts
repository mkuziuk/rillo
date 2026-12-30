import { canvasSource, type CanvasItem, type Label, type Plot } from '../../shared/canvas'
import { sourceLimits } from '../../shared/bookContext'
import type { Citation, Location, Mark } from '../../shared/model'
import { anchorSources } from '../../shared/noteSources'
import type { DrawingEdit, Scene } from '../../shared/tablet'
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
): T {
  const before = content(previous)
  const origin = previous?.[canvasSource]
  if (!origin || !before) return sourced(next, added)
  const old = origin.ranges ?? [{ start: 0, end: before.length, sources: origin.sources }]
  const ranges = editTextSources(before, old, content(next), added)
  const sources = sourceLimits(ranges.flatMap((range) => range.sources))
  return { ...next, [canvasSource]: ranges.length > 1 ? { sources, ranges } : { sources } }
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
