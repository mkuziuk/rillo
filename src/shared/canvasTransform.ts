import {
  isSegment,
  maxCoordinate,
  maxObjectSize,
  maxScale,
  minScale,
  rounded,
  type CanvasItem,
  type Point,
} from './canvas'
import { clamp } from './model'

// Page coordinates, independent of either screen's pan, zoom and font metrics.
// Send the pivot with a resize so a late edit uses the same fixed corner.
export type CanvasTransform = { dx: number; dy: number; scale: number; origin: Point }

export function translation(dx: number, dy: number): CanvasTransform {
  return { dx: rounded(dx), dy: rounded(dy), scale: 1, origin: { x: 0, y: 0 } }
}

export function transformItems(
  items: CanvasItem[],
  selection: number[],
  transform: CanvasTransform,
) {
  if (!selection.length || (transform.scale === 1 && !transform.dx && !transform.dy)) return items
  const next = items.slice()
  for (const index of selection) next[index] = transformItem(items[index], transform)
  return next
}

export function transformItem(
  item: CanvasItem,
  { dx, dy, scale, origin }: CanvasTransform,
): CanvasItem {
  const x = (n: number) => rounded(origin.x + (n - origin.x) * scale + dx)
  const y = (n: number) => rounded(origin.y + (n - origin.y) * scale + dy)
  if ('points' in item) {
    const points = item.points.map((n, i) => (i % 2 ? y(n) : x(n)))
    // A hairline stays visible at the minimum thickness even as its
    // centreline and the rest of the selection continue to shrink.
    const size = scale === 1 ? item.size : clamp(rounded(item.size * scale), 1, 100)
    return { ...item, points, size }
  }
  const position = { x: x(item.x), y: y(item.y) }
  if (scale === 1) return { ...item, ...position }
  if (item.type === 'text') return { ...item, ...position, size: rounded(item.size * scale) }
  return {
    ...item,
    ...position,
    width: rounded(item.width * scale),
    height: rounded(item.height * scale),
  }
}

// Constrain the geometry once for the entire selection so the ink cannot
// drift off a picture or leave a label behind.
export function scaleRange(items: CanvasItem[], origin: Point) {
  let min = minScale,
    max = maxScale
  for (const item of items) {
    if ('points' in item) {
      if (isSegment(item)) {
        // Keep endpoints distinct after rounding to tenths of a page unit.
        const [x, y, u, v] = item.points
        min = Math.max(min, 0.1 / Math.max(Math.abs(x - u), Math.abs(y - v)))
      }
      for (let i = 0; i < item.points.length; i += 2) {
        limit(item.points[i], origin.x)
        limit(item.points[i + 1], origin.y)
      }
    } else {
      limit(item.x, origin.x)
      limit(item.y, origin.y)
      if (item.type === 'text') {
        min = Math.max(min, 10 / item.size)
        max = Math.min(max, 160 / item.size)
      } else {
        const shortest = item.type === 'plot' ? 140 : 24
        min = Math.max(min, shortest / Math.min(item.width, item.height))
        max = Math.min(max, maxObjectSize / Math.max(item.width, item.height))
      }
    }
  }
  function limit(n: number, anchor: number) {
    if (n > anchor) max = Math.min(max, (maxCoordinate - anchor) / (n - anchor))
    if (n < anchor) max = Math.min(max, (-maxCoordinate - anchor) / (n - anchor))
  }
  // A saved image or plot may already be smaller than the editor minimum.
  return (factor: number) => clamp(factor, Math.min(1, min), max)
}
