import type { CanvasItem, Point, Rect } from '../../shared/canvas'
import { boxFor, strokePath } from './geometry'

export type SelectionTool = 'rectangle' | 'lasso'

export function rectangle(a: Point, b: Point) {
  return [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }]
}

// Separating axes for a segment and the interior of a rectangle. Touching
// an edge is fine. A notch cutting into a box between its corners is not.
function entersBox(a: Point, b: Point, { x, y, width, height }: Rect) {
  if (
    Math.max(a.x, b.x) <= x ||
    Math.min(a.x, b.x) >= x + width ||
    Math.max(a.y, b.y) <= y ||
    Math.min(a.y, b.y) >= y + height
  )
    return false
  const dx = b.x - a.x,
    dy = b.y - a.y
  const distance = (x + width / 2 - a.x) * dy - (y + height / 2 - a.y) * dx
  return 2 * Math.abs(distance) < width * Math.abs(dy) + height * Math.abs(dx)
}

function nearSegment(p: Point, a: Point, b: Point, radius: number) {
  const dx = b.x - a.x,
    dy = b.y - a.y
  const t = Math.min(
    1,
    Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)),
  )
  return (p.x - a.x - t * dx) ** 2 + (p.y - a.y - t * dy) ** 2 < radius ** 2
}

// Test the ink itself, including round ends, dots and both arrowhead wings.
// The empty corners of a diagonal stroke's bounding box can be outside.
function crossesInk(a: Point, b: Point, path: number[], radius: number) {
  const side = (p: Point, u: Point, v: Point) =>
    (p.x - u.x) * (v.y - u.y) - (p.y - u.y) * (v.x - u.x)
  let c = { x: path[0], y: path[1] }
  if (nearSegment(c, a, b, radius)) return true
  for (let i = 2; i < path.length; i += 2) {
    const d = { x: path[i], y: path[i + 1] }
    if (
      nearSegment(d, a, b, radius) ||
      nearSegment(a, c, d, radius) ||
      nearSegment(b, c, d, radius) ||
      (side(c, a, b) * side(d, a, b) < 0 && side(a, c, d) * side(b, c, d) < 0)
    )
      return true
    c = d
  }
  return false
}

function insideLasso(item: CanvasItem, box: Rect, outline: Point[]) {
  const path = 'points' in item ? strokePath(item) : undefined
  const radius = 'points' in item ? item.size / 2 : 0
  const x = path ? path[0] : box.x + box.width / 2
  const y = path ? path[1] : box.y + box.height / 2
  // One inside point is sufficient if no edge of the closed lasso cuts the
  // object. Use the same even-odd rule as the translucent preview.
  let inside = false
  let a = outline.at(-1)!
  for (const b of outline) {
    if (a.y > y !== b.y > y && x < a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y)) inside = !inside
    if (entersBox(a, b, box) && (!path || crossesInk(a, b, path, radius))) return false
    a = b
  }
  return inside
}

export function enclosed(items: CanvasItem[], tool: SelectionTool, outline: Point[]) {
  if (outline.length < 3) return []
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity
  for (const { x, y } of outline) {
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x)
    bottom = Math.max(bottom, y)
  }
  const selection: number[] = []
  for (const [index, item] of items.entries()) {
    const box = boxFor(item)
    if (box.x < left || box.y < top || box.x + box.width > right || box.y + box.height > bottom)
      continue
    if (tool === 'rectangle' || insideLasso(item, box, outline)) selection.push(index)
  }
  return selection
}
