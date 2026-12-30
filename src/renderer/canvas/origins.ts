import {
  canvasSource,
  type CanvasItem,
  type CanvasNote,
  type CanvasOrigin,
} from '../../shared/canvas'
import type { Citation, Mark } from '../../shared/model'
import { anchorSources } from '../../shared/noteSources'
import { sourceLimits } from '../../shared/bookContext'

export function sourced<T extends CanvasItem>(item: T, sources: Citation[]): T {
  const previous = item[canvasSource]?.sources
  // A raw clip can carry the full bitmap or a passage of book text.
  return {
    ...item,
    [canvasSource]: { sources: sourceLimits(previous ? [...previous, ...sources] : sources) },
  }
}

export function restoreOrigins(mark: Mark, items: CanvasItem[]) {
  const groups = mark.canvas?.origins
  if (!groups) {
    const sources = anchorSources(mark)
    return items.map((item) => sourced(item, sources))
  }
  const result = items.slice()
  for (const { items: indices, ...origin } of groups) {
    if (!indices) return items.map((item) => ({ ...item, [canvasSource]: origin }))
    for (const index of indices) {
      if (!Number.isInteger(index) || index < 0 || index >= items.length)
        throw new Error('The saved drawing does not match its source information.')
      result[index] = { ...items[index], [canvasSource]: origin }
    }
  }
  return result
}

export function canvasOrigins(items: CanvasItem[], fallback: Citation[]): CanvasNote['origins'] {
  const groups = new Map<string, CanvasOrigin & { items: number[] }>()
  for (const [index, item] of items.entries()) {
    const origin = item[canvasSource] ?? { sources: fallback }
    const key = JSON.stringify(origin)
    let group = groups.get(key)
    if (!group) {
      group = { ...origin, items: [] }
      groups.set(key, group)
    }
    group.items.push(index)
  }
  const rows = [...groups.values()]
  if (rows.length !== 1) return rows
  const { items: _items, ...origin } = rows[0]
  return [origin]
}
