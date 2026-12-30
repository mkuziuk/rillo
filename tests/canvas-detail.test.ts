import { afterEach, expect, it, vi } from 'vitest'
import { canvasOrigins, sourced } from '../src/renderer/canvas/origins'
import { detailSources, markClip } from '../src/renderer/reader/marks'
import { withinLimit } from '../src/renderer/chat/context'
import type { BookPages } from '../src/renderer/reader/viewer'
import { cropPicture, type CanvasItem, type Picture } from '../src/shared/canvas'
import type { Mark } from '../src/shared/model'

afterEach(() => {
  vi.unstubAllGlobals()
})

const preview = 'data:image/webp;base64,QQ=='
const early = [{ page: 1 }]
const late = [{ page: 5 }]
const ink: CanvasItem = { type: 'pen', color: 'ink', points: [10, 20], size: 20 }
const picture: Picture = { type: 'image', src: preview, x: 0, y: 0, width: 160, height: 40 }
const cut = cropPicture(picture, { left: 0.5, right: 1, top: 0, bottom: 1 })
// Small drawings are centered in 320 × 110 units at 2.5 pixels per unit.
const image = { naturalWidth: 800, naturalHeight: 275 }
const left = { x: 0.25, y: 0.4, w: 0.2, h: 0.2 }

function scene(later: CanvasItem) {
  const items = [ink, sourced(later, late)]
  const mark: Mark = {
    bookId: 'book',
    id: 'note',
    type: 'note',
    page: 1,
    chapter: '',
    quote: '',
    note: '',
    color: 'blue',
    created: 1,
    canvas: {
      preview,
      key: 'revision',
      description: '',
      label: 'Drawing',
      origins: canvasOrigins(items, early),
    },
  }
  const getMarks = vi.fn(async () => [mark])
  const getCanvas = vi.fn(async () => structuredClone(items))
  vi.stubGlobal('window', { rillo: { getMarks, getCanvas } })
  return { mark, getMarks, getCanvas, clip: markClip(mark, 1) }
}

it('uses the displayed crop and keeps the original bounds for a reversible image', async () => {
  const { clip, getMarks, getCanvas } = scene(cut)
  expect(clip.canvasPreview).toEqual({ key: 'revision', anchor: early })
  expect(await detailSources('book', clip, left, image)).toEqual(early)
  expect(getMarks).not.toHaveBeenCalled()
  expect(getCanvas).toHaveBeenCalledWith('book', 'note', 'revision')
  // The picture begins at the midpoint. Include even the filtered edge.
  const edge = { ...left, x: 0.299 }
  expect(await detailSources('book', clip, edge, image)).toEqual(late)
  expect(clip.imageSources).toEqual(late)
})

it('preserves both the original anchor and the visible item’s reflowable range', async () => {
  const { mark } = scene(cut)
  const flow = { page: 2, offset: 100, endOffset: 175 }
  mark.canvas!.origins![0].sources = [flow]
  const clip = markClip({ ...mark, sources: [{ page: 3 }] }, 1)
  expect(await detailSources('book', clip, left, image)).toEqual([{ page: 3 }, flow])
})

it('includes a thick stroke when only its round end reaches the detail', async () => {
  const { clip } = scene({ type: 'highlighter', color: 'yellow', points: [140, 20], size: 40 })
  // The right edge is at x = 128. The center is outside but the stroke starts at 120.
  const tip = { ...left, x: 0.45 }
  expect(await detailSources('book', clip, tip, image)).toEqual(late)
  expect(await detailSources('book', clip, left, image)).toEqual(early)
})

it('resolves a saved reference only while the matching revision and layout are available', async () => {
  const { mark, getCanvas } = scene(cut)
  const clip = structuredClone(markClip(mark, 1))
  expect(await detailSources('book', clip, left, image)).toEqual(early)
  expect(await detailSources('book', clip, left, { ...image, naturalWidth: 801 })).toEqual(late)
  getCanvas.mockRejectedValueOnce(new Error('Removed'))
  expect(await detailSources('book', clip, left, image)).toEqual(late)
  getCanvas.mockClear()
  mark.canvas!.key = 'new revision'
  expect(await detailSources('book', clip, left, image)).toEqual(late)
  expect(getCanvas).not.toHaveBeenCalled()
})

it('keeps an old image restricted even after detaching a detail from its original note', async () => {
  const { clip } = scene(cut)
  const old = { ...clip, canvasPreview: undefined, sources: undefined, imageSources: undefined }
  const sources = await detailSources('book', old, left, image)
  const detail = { ...old, markId: undefined, sources }
  const pages: BookPages = {
    bookEnd: { page: 5 },
    pageFor: ({ page }) => page,
    locationFor: (page) => ({ page }),
    search: vi.fn(),
    getPage: vi.fn(),
    getArea: vi.fn(),
  }
  for (const ref of [old, detail]) {
    expect(withinLimit(ref, pages, 1)).toBe(false)
    expect(withinLimit(ref, pages, 5)).toBe(true)
  }
})
