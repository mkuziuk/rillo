import { describe, expect, it } from 'vitest'
import {
  canvasEdits,
  checkCanvas,
  cropPicture,
  fullImage,
  maxItems,
  type CanvasItem,
  type Picture,
  type Stroke,
} from '../src/shared/canvas'
import { scaleRange, transformItems, translation } from '../src/shared/canvasTransform'
import { enclosed, rectangle } from '../src/renderer/canvas/selection'
import { compilePlot, samplePlot } from '../src/shared/plot'
import { maxFigureActions, recordFigureAction, type FigureAction } from '../src/shared/figure'
import { paperInk, inkColor } from '../src/renderer/canvas/paint'
import { trimPictures } from '../src/renderer/canvas/document'
import {
  boxFor,
  cropEdge,
  cropHandles,
  extent,
  fitView,
  hit,
  moveBy,
  scaled,
  screenToPage,
  segmentEnd,
  strokePath,
  zoomAt,
} from '../src/renderer/canvas/geometry'

describe('canvas function plots', () => {
  it('handles normal textbook notation and precedence', () => {
    for (const [text, x, y] of [
      ['y = -2x² + 3x - 1', 3, -10],
      ['-x^2', -3, -9],
      ['(-x)^2', -3, 9],
      ['2^-3', 1, 0.125],
      ['(x-1)(x+1)', 4, 15],
      ['2^3^2', 0, 512],
      ['2sin(π x / 2)', 1, 2],
      ['√(abs(x))', -9, 3],
      ['sin(x)^2 + cos(x)^2', 0.7, 1],
      ['x⁻²', 2, 0.25],
      ['exp(ln(x))+log10(x)', 10, 11],
      ['2e-2 × x', 5, 0.1],
    ] as const)
      expect(compilePlot(text)(x), text).toBeCloseTo(y)
  })
  it('does not interpret scripts or unsupported syntax and bounds work before evaluating', () => {
    for (const invalid of [
      '',
      'Math.sin(x)',
      'foo(x)',
      'constructor',
      '2 3',
      'x;1',
      'x=4',
      'x.y',
      'sin x',
      'x+',
      '1.2.3',
      'sin(2x',
      'x^'.repeat(65) + 'x',
      '1e9999',
      '('.repeat(150),
    ]) {
      expect(() => compilePlot(invalid), invalid).toThrow()
    }
    expect(() => samplePlot('x', 1, -1)).toThrow()
    expect(() => samplePlot('1/0', -1, 1)).toThrow()
    expect(() => samplePlot('sqrt(x)', -3, -1)).toThrow()
  })
  it('shows narrow finite peaks and very steep endpoints without clipping them', () => {
    for (const expression of ['exp(-100x²)', 'exp(2x)', 'x^20', '2-exp(-40*x^2)', '1/(x²+0.001)']) {
      const graph = samplePlot(expression, -6, 6)
      expect(graph.high, expression).toBeGreaterThan(Math.max(...graph.values))
      expect(graph.low, expression).toBeLessThan(Math.min(...graph.values))
    }
    expect(samplePlot('exp(-100x²)', -6, 6).high).toBeGreaterThan(1)
    for (const expression of ['1/x', '1/(x-0.023)', 'tan(x)', '1/(x-0.124)^2']) {
      const graph = samplePlot(expression, -6, 6)
      expect(graph.high, expression).toBeLessThan(50)
      expect(graph.low, expression).toBeGreaterThan(-50)
    }
  })
  it('keeps constant lines, partial domains and poles visible without inventing a value at zero', () => {
    const constant = samplePlot('5', 0, 10)
    expect(constant.high).toBeGreaterThan(5)
    expect(constant.low).toBeLessThan(5)
    const reciprocal = samplePlot('1/x', -4, 4)
    expect(reciprocal.values[320]).toBeNaN()
    expect(reciprocal.high).toBeLessThan(50)
    expect(reciprocal.low).toBeGreaterThan(-50)
    const half = samplePlot('sqrt(x)', -5, 5)
    expect(half.values[0]).toBeNaN()
    expect(half.values.at(-1)).toBeCloseTo(Math.sqrt(5))
  })
})

describe('lines and arrows', () => {
  const arrow: Stroke = { type: 'arrow', points: [0, 0, 80, 0], size: 4, color: 'blue' }
  it('snaps about the fixed endpoint in all eight directions or draws at the exact angle', () => {
    const start = { x: 2, y: -3 }
    expect(segmentEnd(start, { x: 7, y: -7 }, false)).toEqual({ x: 7, y: -7 })
    expect(segmentEnd({ x: 0, y: 0 }, { x: 12, y: -10.5 }, true)).toEqual({ x: 11.3, y: -11.3 })
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        expect(segmentEnd(start, { x: 2 + sx * 40, y: -3 + sy * 5 }, true)).toEqual({
          x: 2 + sx * 40,
          y: -3,
        })
        expect(segmentEnd(start, { x: 2 + sx * 6, y: -3 + sy * 30 }, true)).toEqual({
          x: 2,
          y: -3 + sy * 30,
        })
        expect(segmentEnd(start, { x: 2 + sx * 22, y: -3 + sy * 16 }, true)).toEqual({
          x: 2 + sx * 19,
          y: -3 + sy * 19,
        })
      }
    }
  })
  it('includes both arrowhead wings in hit tests and bounds without changing the saved endpoints', () => {
    const line: Stroke = { ...arrow, type: 'line' }
    expect(boxFor(line)).toEqual({ x: -2, y: -2, width: 84, height: 4 })
    expect(boxFor(arrow)).toEqual({ x: -2, y: -12.5, width: 84, height: 25 })
    for (const y of [-10.5, 10.5]) {
      expect(hit(arrow, { x: 59, y }, 0)).toBe(true)
      expect(hit(line, { x: 59, y }, 0)).toBe(false)
      expect(hit(arrow, { x: 20, y }, 0)).toBe(false)
    }
    expect(hit(arrow, { x: 40, y: 1.9 }, 0)).toBe(true)
    expect(moveBy(arrow, 5, -12)).toMatchObject({ points: [5, -12, 85, -12] })
    expect(arrow.points).toEqual([0, 0, 80, 0])
  })
  it('keeps the head at the second endpoint, including very short or reversed arrows', () => {
    for (const [x, y] of [
      [-80, 0],
      [0, -80],
      [12, 5],
      [-2, 1],
      [1, -3],
      [-9, -15],
    ]) {
      const shape = { ...arrow, points: [0, 0, x, y] }
      const path = strokePath(shape)
      const length = Math.hypot(x, y)
      for (const i of [4, 8]) {
        const along = (path[i] * x + path[i + 1] * y) / length
        expect(along).toBeGreaterThan(length / 2)
        expect(along).toBeLessThan(length)
        expect(hit(shape, { x: path[i], y: path[i + 1] }, 0)).toBe(true)
      }
    }
  })
  it('validates exactly two distinct endpoints on both agent and reader writes', () => {
    for (const type of ['line', 'arrow'] as const) {
      const points = [80, 0, -4.5, 90]
      expect(canvasEdits([{ type, points }], false, [])).toEqual([
        { type, points, size: 3, color: 'ink' },
      ])
      for (const invalid of [
        [],
        [1, 2],
        [5, 5, 5, 5],
        [0, 0, 1, 1, 2, 2],
        [0, 0, NaN, 1],
        [1, 0, 0, 100001],
      ]) {
        const object = { ...arrow, type, points: invalid }
        expect(() => checkCanvas([object])).toThrow()
        expect(() => canvasEdits([object], false, [])).toThrow()
      }
    }
  })
})

describe('canvas images', () => {
  const picture: Picture = {
    type: 'image',
    src: 'data:image/png;base64,abc',
    x: -40,
    y: 80,
    width: 400,
    height: 200,
  }
  it('keeps bounded visual source and settings with the cropped and moved still', () => {
    const state: FigureAction[] = [
      ['range', [0], 42],
      ['click', [1, 0], 0.6, 0.25],
    ]
    const visual = { title: 'Graph', height: 200, html: '<input type="range">', state }
    const item = { ...picture, visual }
    const cropped = cropPicture(item, { ...fullImage, left: 0.1 })
    const moved = transformItems([cropped], [0], translation(5, 12))
    checkCanvas(moved)
    expect(moved).toMatchObject([{ x: 5, y: 92, visual }])
    for (const invalid of [
      null,
      { ...visual, title: ' ' },
      { ...visual, title: 'x'.repeat(161) },
      { ...visual, html: '' },
      { ...visual, html: 'a'.repeat(128001) },
      { ...visual, height: 0 },
      { ...visual, height: 120.5 },
      { ...visual, height: 1601 },
      { ...visual, state: null },
      { ...visual, state: new Array(1) },
      { ...visual, state: Array(maxFigureActions + 1).fill(state[0]) },
      { ...visual, state: [['number', [2], Infinity]] },
      { ...visual, state: [['click', [-1], 0.1, 0.2]] },
      { ...visual, state: [['click', [0], 0.2, 1.1]] },
      { ...visual, state: [['drag', [1], 0.1, 0.2, NaN, 0.8]] },
      { ...visual, state: [['drag', [1], 0.1, 0.2]] },
      { ...visual, state: [['click', [1, 2], 0.5, '<script>']] },
      { ...visual, state: [['checkbox', [0], 2]] },
      { ...visual, state: [['range', Array(33).fill(1), 2]] },
      { ...visual, state: [['select', [0], 'private text']] },
      { ...visual, state: [['password', [0], 1]] },
    ])
      expect(() => checkCanvas([{ ...item, visual: invalid } as Picture])).toThrow()
    expect(() => checkCanvas(Array(17).fill(item))).toThrow('16 images')
    const edit = { type: 'visual', x: 10, y: 20, title: visual.title }
    expect(canvasEdits([edit], false, [])).toMatchObject([edit])
    for (const invalid of [{ html: visual.html }, { title: '' }, { width: -1 }])
      expect(() => canvasEdits([{ ...edit, ...invalid }], false, [])).toThrow()
  })
  it('compacts continuous input and keeps control changes in order around button presses', () => {
    const state: FigureAction[] = []
    for (let i = 0; i < 1000; i++) recordFigureAction(state, ['range', [0, 1], i])
    recordFigureAction(state, ['click', [2], 0.25, 0.75])
    recordFigureAction(state, ['range', [0, 1], 10])
    recordFigureAction(state, ['range', [0, 2], 20])
    expect(state).toEqual([
      ['range', [0, 1], 999],
      ['click', [2], 0.25, 0.75],
      ['range', [0, 1], 10],
      ['range', [0, 2], 20],
    ])
    while (state.length < maxFigureActions) recordFigureAction(state, ['click', [2], 0, 0])
    expect(recordFigureAction(state, ['click', [3], 0, 0])).toBe(false)
    expect(state).toHaveLength(maxFigureActions)
  })
  it('trims all four edges in place and leaves only visible pixels selectable', () => {
    const left = cropEdge(picture, 'left', 100)
    const top = cropEdge(left, 'top', 20)
    const right = cropEdge(top, 'right', -40)
    const result = cropEdge(right, 'bottom', -50)
    expect(result).toEqual({
      ...picture,
      x: 60,
      y: 100,
      width: 260,
      height: 130,
      crop: { left: 0.25, top: 0.1, right: 0.9, bottom: 0.75 },
    })
    expect(extent([result])).toEqual({ x: 60, y: 100, width: 260, height: 130 })
    expect(hit(result, { x: 59, y: 120 }, 0)).toBe(false)
    expect(hit(result, { x: 61, y: 120 }, 0)).toBe(true)
    expect(cropHandles(result, 2)).toContainEqual({ edge: 'bottom', x: 190, y: 233 })
    expect(cropPicture(result, fullImage)).toEqual(picture)
    expect(picture.crop).toBeUndefined()
  })

  it('can reveal the source again after moving and resizing, and clamps overdraw', () => {
    expect(cropEdge(picture, 'bottom', 100)).toBe(picture)
    const trimmed = cropEdge(picture, 'left', 900)
    expect(trimmed).toMatchObject({ x: 336, width: 24 })
    const scaledUp = scaled(moveBy(trimmed, 10, 5), 2)
    if (scaledUp.type !== 'image') throw Error('Expected an image')
    expect(scaledUp.crop).toEqual(trimmed.crop)
    expect(cropEdge(scaledUp, 'left', -1000)).toEqual({
      ...picture,
      x: -406,
      y: 85,
      width: 800,
      height: 400,
    })
    const large = cropEdge({ ...trimmed, width: 8000 }, 'left', -500)
    expect(large.width).toBe(8192)
    expect(cropEdge(large, 'left', -20)).toBe(large)
    checkCanvas([large])
  })

  it('keeps fractional edges valid after repeated cropping and enlargement', () => {
    const zoomed = { ...picture, crop: { ...fullImage, left: 0.00008, right: 0.001 } }
    const sliver = cropEdge(zoomed, 'right', -500)
    checkCanvas([sliver])
    expect(cropEdge(sliver, 'right', -50)).toBe(sliver)
    expect(cropEdge({ ...picture, x: 99980 }, 'left', 100)).toMatchObject({
      x: 100000,
      width: 380,
    })
  })

  it('validates source edges on saved images and Codex edits', () => {
    const crop = { ...fullImage, bottom: 0.5 }
    const edit = { type: 'crop', item: 1, crop }
    const insert = { type: 'image', reference: 1, x: 0, y: 0, crop }
    expect(canvasEdits([edit], true, [])).toEqual([edit])
    expect(canvasEdits([insert], false, [true])).toMatchObject([insert])
    expect(() => canvasEdits([edit], false, [])).toThrow()
    expect(() => canvasEdits([{ type: 'crop', crop }], true, [])).toThrow()
    expect(() => canvasEdits([{ type: 'crop', item: 1 }], true, [])).toThrow()
    for (const invalid of [
      null,
      [],
      {},
      { ...crop, extra: true },
      { ...crop, top: -1 },
      { ...crop, right: 1.1 },
      { ...crop, left: NaN },
      { ...crop, right: '1' },
      { ...crop, bottom: Infinity },
      { ...crop, top: 0.5 },
      { ...crop, left: 0.9, right: 0.1 },
    ]) {
      expect(() => checkCanvas([{ ...picture, crop: invalid } as Picture])).toThrow()
      expect(() => canvasEdits([{ ...edit, crop: invalid }], true, [])).toThrow()
      expect(() => canvasEdits([{ ...insert, crop: invalid }], false, [true])).toThrow()
    }
  })
})

describe('canvas selection', () => {
  const picture: Picture = {
    type: 'image',
    src: 'data:image/png;base64,abc',
    x: 10,
    y: 10,
    width: 40,
    height: 20,
    crop: { ...fullImage, left: 0.5 },
  }
  const ink: Stroke = { type: 'pen', color: 'ink', size: 4, points: [10, 10, 50, 50] }
  const dot = { ...ink, points: [25, 25] }
  const arrow: Stroke = { ...ink, type: 'arrow', points: [12, 14, 46, 14] }

  it('selects only fully enclosed artwork in either drag direction, including visible crops and dots', () => {
    const items = [picture, ink, dot, arrow]
    const a = { x: 10, y: 10 },
      b = { x: 50, y: 30 }
    for (const outline of [rectangle(a, b), rectangle(b, a)]) {
      expect(enclosed(items, 'rectangle', outline)).toEqual([0, 2])
      expect(enclosed(items, 'lasso', outline)).toEqual([0, 2])
    }
    expect(enclosed(items, 'rectangle', rectangle(a, a))).toEqual([])
    expect(enclosed(items, 'lasso', [a, b])).toEqual([])
  })

  it('follows diagonal ink, closes a freehand loop and respects the width of a highlighter', () => {
    const outline = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 60, y: 50 },
      { x: 60, y: 60 },
      { x: 50, y: 60 },
      { x: 0, y: 10 },
    ]
    const items: CanvasItem[] = [ink, picture, dot, { ...ink, type: 'highlighter', size: 16 }]
    expect(enclosed(items, 'lasso', outline)).toEqual([0, 2])
    expect(enclosed(items, 'lasso', outline.reverse())).toEqual([0, 2])
  })

  it('rejects a line crossing a concavity even when both ends are inside, and a box with all four corners inside', () => {
    const outline = [
      { x: 0, y: 0 },
      { x: 60, y: 0 },
      { x: 60, y: 60 },
      { x: 36, y: 60 },
      { x: 36, y: 5 },
      { x: 34, y: 5 },
      { x: 34, y: 60 },
      { x: 0, y: 60 },
    ]
    const line: Stroke = { ...ink, type: 'line', points: [14, 20, 45, 20] }
    expect(enclosed([line, picture, dot, ink], 'lasso', outline)).toEqual([2])
  })

  it('transforms mixed objects from one original frame without changing order, crops or formulas', () => {
    const items: CanvasItem[] = [
      { ...picture, width: 80, height: 50 },
      dot,
      ink,
      arrow,
      { type: 'text', x: 20, y: 50, size: 20, text: 'Δx', color: 'blue' },
      {
        type: 'plot',
        x: 5,
        y: 5,
        width: 420,
        height: 280,
        expression: 'sin(x)',
        from: -2,
        to: 2,
        color: 'blue',
      },
      { ...ink, type: 'line' },
      { ...ink, type: 'highlighter', size: 24 },
    ]
    const indices = [0, 2, 3, 4, 5, 6, 7]
    const origin = { x: 5, y: 5 }
    const limit = scaleRange(
      indices.map((i) => items[i]),
      origin,
    )
    expect(limit(0.01)).toBe(0.5)
    expect(limit(100)).toBe(160 / 20)
    const moved = transformItems(items, indices, translation(-5, 30))
    expect(moved[1]).toBe(dot)
    expect(moved[2]).toMatchObject({ points: [5, 40, 45, 80], size: 4 })
    const next = transformItems(items, indices, { scale: 2, dx: 0, dy: 0, origin })
    checkCanvas(next)
    expect(next).toMatchObject([
      { ...picture, x: 15, y: 15, width: 160, height: 100 },
      dot,
      { ...ink, points: [15, 15, 95, 95], size: 8 },
      { ...arrow, points: [19, 23, 87, 23], size: 8 },
      { x: 35, y: 95, size: 40, text: 'Δx' },
      { x: 5, y: 5, width: 840, height: 560, expression: 'sin(x)', from: -2, to: 2 },
      { type: 'line', points: [15, 15, 95, 95], size: 8 },
      { type: 'highlighter', points: [15, 15, 95, 95], size: 48 },
    ])
    expect(next[1]).toBe(dot)
    expect(transformItems(items, indices, translation(0, 0))).toBe(items)
    expect(ink.points).toEqual([10, 10, 50, 50])
  })

  it('scales hairline drawings together even at the minimum stroke width', () => {
    const items = [{ ...ink, size: 1 }, dot]
    const origin = { x: 0, y: 0 }
    const scale = scaleRange(items, origin)(0.5)
    expect(transformItems(items, [0, 1], { dx: 0, dy: 0, scale, origin })).toMatchObject([
      { size: 1, points: [5, 5, 25, 25] },
      { size: 2, points: [12.5, 12.5] },
    ])
  })

  it('bounds Codex transforms and reserves each target number for exactly one edit', () => {
    const change = { type: 'transform', targets: [3, 1], dx: 20, scale: 1.2 }
    expect(canvasEdits([change], true, [])).toEqual([{ ...change, dy: 0 }])
    expect(() => canvasEdits([change], false, [])).toThrow()
    for (const invalid of [
      { item: 1 },
      { targets: [] },
      { targets: [0] },
      { targets: [2, 2] },
      { targets: [1.5] },
      { targets: [maxItems + 1] },
      { scale: -1 },
      { scale: Infinity },
      { dx: NaN },
      { dy: 100001 },
    ])
      expect(() => canvasEdits([{ ...change, ...invalid }], true, [])).toThrow()
    const remove = { type: 'remove', item: 3 }
    expect(() => canvasEdits([change, remove], true, [])).toThrow()
    expect(() => canvasEdits([remove, change], true, [])).toThrow()
  })
})

describe('canvas objects', () => {
  it('retains explicit contrast on photos and keeps ink legible on either paper', () => {
    expect(paperInk('white', false, true)).toBe('#ffffff')
    expect(paperInk('black', true, true)).toBe(inkColor('black', false))
    expect(paperInk('black', true)).toBe(inkColor('ink', true))
    expect(paperInk('white', false)).toBe(inkColor('ink', false))
    expect(paperInk('blue', true)).toBe(inkColor('blue', true))
  })
  it('bounds decoded photos without breaking retained undo steps', () => {
    const pictures = Array.from({ length: 28 }, (_, i) => ({
      type: 'image' as const,
      src: 'data:image/webp;base64,abc' + i,
      x: 0,
      y: 0,
      width: 22,
      height: 20,
    }))
    const cache = new Map(pictures.map((p) => [p.src, {} as HTMLImageElement]))
    const history = pictures.slice(0, -2).map((p) => [p])
    const now = pictures.at(-1)!
    trimPictures([now], history, cache)
    expect(cache.size).toBeLessThan(pictures.length)
    expect(cache.has(pictures.at(-2)!.src)).toBe(false)
    expect(cache.has(now.src)).toBe(true)
    expect(history.length).toBeGreaterThan(0)
    for (const [image] of history) expect(cache.has(image.src)).toBe(true)
    expect(() => checkCanvas(pictures)).toThrow('16 images')
  })
  const path: Stroke = { type: 'pen', points: [-4, 0, 10, 10, 30, 40], color: 'ink', size: 4 }
  it('allows 1,500 strokes while keeping the 150,000-point limit', () => {
    const strokes = Array<Stroke>(1500).fill({ ...path, points: Array(200).fill(0) })
    expect(() => checkCanvas(strokes)).not.toThrow()
    expect(() => checkCanvas(Array(1501).fill(path))).toThrow('canvas is full')
    strokes[0] = { ...path, points: Array(202).fill(0) }
    expect(() => checkCanvas(strokes)).toThrow('drawing is full')
  })
  it('hits a stroke and a single dot without selecting the space around them', () => {
    expect(hit(path, { x: 20, y: 25 }, 0)).toBe(true)
    expect(hit(path, { x: 0, y: 33 }, 0)).toBe(false)
    expect(hit({ ...path, points: [5, 5] }, { x: 6, y: 6 }, 0)).toBe(true)
    expect(boxFor(path)).toEqual({ x: -6, y: -2, width: 38, height: 44 })
    const moved = moveBy(path, 100, 30)
    expect(boxFor(moved)).toEqual({ x: 94, y: 28, width: 38, height: 44 })
    expect(extent([path, moved])).toEqual({ x: -6, y: -2, width: 138, height: 74 })
    expect(boxFor(scaled(path, 2))).toMatchObject({ width: 76, height: 88 })
    expect(path.points[0]).toBe(-4)
  })
  it('keeps the point under the cursor fixed across a zoom and fits content off the initial sheet', () => {
    const at = { x: 212, y: 134 }
    const view = fitView([moveBy(path, -700, 900)], 840, 520)
    const before = screenToPage(at, view)
    const after = screenToPage(at, zoomAt(view, at, 2.4))
    expect(after.x).toBeCloseTo(before.x)
    expect(after.y).toBeCloseTo(before.y)
    expect(before.x).toBeLessThan(-600)
  })
  it('uses the same bounds for manual and agent drawing tools', () => {
    const items = canvasEdits(
      [
        { type: 'text', x: 10, y: 15, text: 'Wave' },
        { type: 'plot', x: 40, y: 20, expression: 'sin(x)' },
        { type: 'highlighter', points: [10, 24, 80, 24] },
        { type: 'image', reference: 1, x: 80, y: 220 },
      ],
      false,
      [true],
    )
    expect(items).toMatchObject([
      { type: 'text', size: 24 },
      { type: 'plot', from: -5, to: 5 },
      { type: 'highlighter', color: 'yellow' },
      { type: 'image', reference: 1 },
    ])
    for (const invalid of [
      { ...path, points: [0, 1, 2] },
      { ...path, points: [0, NaN] },
      { ...path, points: [1, Infinity] },
      { ...path, color: 'unknown' },
      { ...path, size: -1 },
      { ...path, points: Array(8194).fill(0) },
      { type: 'image', x: 0, y: 0, src: 'file:///tmp/a' },
      { type: 'image', reference: 2, x: 0, y: 0 },
      { type: 'plot', expression: 'fetch(x)', x: 0, y: 0 },
      { type: 'plot', expression: 'x', width: -1, x: 0, y: 0 },
      { type: 'text', text: '', x: 0, y: 0 },
      { type: 'text', text: 'x'.repeat(2001), x: 0, y: 0 },
      { type: 'move', item: 2, x: 0, y: 0 },
      { type: 'remove', item: 1 },
    ])
      expect(() => canvasEdits([invalid], false, [true])).toThrow()
    expect(() => canvasEdits(Array(65).fill(path), false, [])).toThrow()
    expect(() =>
      checkCanvas([
        { type: 'image', src: 'https://example.org/a.png', height: 25, width: 20, x: 0, y: 0 },
      ]),
    ).toThrow()
  })
  it('requires an unambiguous original object number for replacements and moves', () => {
    const move = { type: 'move', item: 2, x: -2, y: 14 }
    expect(canvasEdits([move, { type: 'remove', item: 1 }], true, [])).toEqual([
      move,
      { type: 'remove', item: 1 },
    ])
    expect(() => canvasEdits([move, { ...path, item: 2 }], true, [])).toThrow()
    expect(() => canvasEdits([{ type: 'remove' }], true, [])).toThrow()
  })
})
