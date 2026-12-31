import {
  canvasLabel,
  canvasSource,
  canvasVisualLayout,
  checkCanvas,
  cropPicture,
  isSegment,
  maxCanvasDescription,
  maxImageLength,
  maxImages,
  maxObjectSize,
  rasterImage,
  type CanvasEdit,
  type CanvasFigure,
  type CanvasItem,
  type CanvasNote,
  type Picture,
  type Point,
} from '../../shared/canvas'
import type { FigureAction } from '../../shared/figure'
import { scaleRange, transformItems } from '../../shared/canvasTransform'
import type { Box, ChatVisual, Citation, Clip, Mark, Paper } from '../../shared/model'
import { papers } from '../../shared/paper'
import { clipSources } from '../../shared/bookContext'
import { loadImage } from '../books/media'
import { boxFor, center, extent, moveBy, overlaps, rounded } from './geometry'
import { canvasPaper, paint, type Pictures } from './paint'
import { canvasOrigins, restoreOrigins, sourced } from './origins'
import { editLabel } from './sourceEdits'

export async function readCanvas(mark: Mark) {
  if (!mark.canvas) return []
  const items =
    mark.canvas.items ?? (await window.rillo.getCanvas(mark.bookId, mark.id, mark.canvas.key))
  checkCanvas(items)
  return restoreOrigins(mark, items)
}

export async function picturesFor(items: CanvasItem[], cache: Pictures = new Map()) {
  const sources = new Set(items.flatMap((item) => (item.type === 'image' ? [item.src] : [])))
  const result: Pictures = new Map()
  await Promise.all(
    Array.from(sources, async (src) => {
      if (!rasterImage(src)) throw new Error('Could not read the image in this note.')
      result.set(src, cache.get(src) ?? (await loadImage(src)))
    }),
  )
  return result
}

// A compressed photo can occupy several MB when decoded. Keep only the
// bitmaps needed by this draft and a bounded, contiguous undo history.
export function trimPictures(items: CanvasItem[], undo: CanvasItem[][], pictures: Pictures) {
  if (!pictures.size) return
  const keep = new Set<string>()
  for (let i = undo.length; i >= 0; i--) {
    const scene = i === undo.length ? items : undo[i]
    const added = new Set(
      scene.flatMap((item) => (item.type === 'image' && !keep.has(item.src) ? [item.src] : [])),
    )
    if (keep.size + added.size > maxImages + 4) {
      undo.splice(0, i + 1)
      break
    }
    for (const src of added) keep.add(src)
    if (keep.size >= pictures.size && [...pictures.keys()].every((src) => keep.has(src))) return
  }
  for (const src of pictures.keys()) if (!keep.has(src)) pictures.delete(src)
}

function artworkUrl(canvas: HTMLCanvasElement, quality: number) {
  let url = canvas.toDataURL('image/webp', quality)
  if (url.length <= maxImageLength) return url
  if (url.startsWith('data:image/webp')) return canvas.toDataURL('image/webp', 0.72)

  // Browsers without a WebP encoder return PNG and ignore quality. Scale
  // from the original so large photos fit and transparent diagrams stay clear.
  const smaller = document.createElement('canvas')
  let scale = 1
  while (url.length > maxImageLength) {
    scale *= 0.9 * Math.sqrt(maxImageLength / url.length)
    smaller.width = Math.max(1, Math.round(canvas.width * scale))
    smaller.height = Math.max(1, Math.round(canvas.height * scale))
    const ctx = smaller.getContext('2d')!
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(canvas, 0, 0, smaller.width, smaller.height)
    url = smaller.toDataURL()
  }
  smaller.width = 0
  return url
}

export async function pictureFrom(
  source: File | string,
  point: Point,
  width?: number,
  copiedFrom?: (image: HTMLImageElement) => Citation[] | undefined,
): Promise<Picture> {
  const error = 'Choose a PNG, JPEG, GIF, AVIF or WebP image up to 24 MB.'
  if (typeof source === 'string') {
    if (!/^(data:image\/(?:jpeg|png|webp);base64,|rillo:\/\/app\/media\/)/.test(source))
      throw new Error('Attach a screenshot or image to use it on the canvas.')
  } else if (
    !/^image\/(?:png|jpeg|gif|webp|avif)$/i.test(source.type) ||
    source.size > 24 * 1024 * 1024
  )
    throw new Error(error)
  const img = await loadImage(source).catch(() => {
    throw new Error(error)
  })
  const w = img.naturalWidth,
    h = img.naturalHeight
  const aspect = w / h
  if (aspect < 1 / 100 || aspect > 100) throw new Error('Crop this image before inserting it.')
  const temp = document.createElement('canvas')
  const ratio = Math.min(1, 1800 / Math.max(w, h))
  temp.width = Math.max(1, Math.round(w * ratio))
  temp.height = Math.max(1, Math.round(h * ratio))
  const ctx = temp.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, temp.width, temp.height)
  const src = artworkUrl(temp, 0.93)
  temp.width = 0
  if (!rasterImage(src)) throw new Error('Choose a smaller image.')
  const displayWidth = width ?? Math.max(24, 24 * aspect, Math.min(w, 440, 320 * aspect))
  const displayHeight = displayWidth / aspect
  const picture: Picture = {
    type: 'image',
    src,
    width: rounded(displayWidth),
    height: rounded(displayHeight),
    x: rounded(point.x - (width ? 0 : displayWidth / 2)),
    y: rounded(point.y - (width ? 0 : displayHeight / 2)),
  }
  const sources = copiedFrom?.(img)
  return sources ? sourced(picture, sources) : picture
}

export type VisualInsert = { visual: ChatVisual; sources: Citation[] }

async function renderFigure(visual: ChatVisual, state?: FigureAction[], paper = canvasPaper()) {
  const { width } = canvasVisualLayout(paper)
  const { image, height } = await window.rillo.canvasVisual(visual.html, paper, state)
  // Keep the original text and line art lossless when it fits the image budget.
  const picture: Picture = rasterImage(image)
    ? { type: 'image', src: image, width, height, ...center }
    : await pictureFrom(image, center, width)
  return { ...picture, visual: { ...visual, height, state, paper } }
}

export async function pictureForVisual({ visual, sources }: VisualInsert): Promise<Picture> {
  return sourced(await renderFigure(visual), sources)
}

export async function updateFigure(
  item: Picture & { visual: CanvasFigure },
  state: FigureAction[],
) {
  const { src, visual } = await renderFigure(item.visual, state)
  // Preserve the scale, crop, origin and top edge under any existing ink.
  const height = rounded((item.height * visual.height) / item.visual.height)
  return { ...item, src, visual, height: Math.max(16, Math.min(height, maxObjectSize)) }
}

// Only change the bitmap in the working copy. This keeps crops aligned with
// ink and avoids writing to Library Sync just because someone read the note.
export async function drawingOnPaper(mark: Mark, paper: Paper) {
  const items = await readCanvas(mark)
  let copy: CanvasItem[] | undefined
  for (const [i, item] of items.entries()) {
    if (item.type !== 'image' || !item.visual || item.visual.paper === paper) continue
    try {
      const { src } = await renderFigure(item.visual, item.visual.state, paper)
      copy ??= items.slice()
      copy[i] = { ...item, src, visual: { ...item.visual, paper } }
    } catch {
      // Old HTML can fail to render. Keep its saved still and the other items.
    }
  }
  if (!copy) return items
  try {
    checkCanvas(copy)
    return copy
  } catch {
    // A replacement may take the drawing over its combined image budget.
    return items
  }
}

function previewLayout(items: CanvasItem[]) {
  const b = extent(items)
  const pad = Math.max(18, Math.max(b.width, b.height) * 0.043)
  const width = Math.max(320, b.width + pad * 2),
    height = Math.max(110, b.height + pad * 2)
  const ratio = Math.min(2.5, 1440 / Math.max(width, height))
  return {
    x: b.x - (width - b.width) / 2,
    y: b.y - (height - b.height) / 2,
    width: Math.ceil(width * ratio),
    height: Math.ceil(height * ratio),
    ratio,
  }
}

// Fit just the artwork. Toolbar, handles, screen zoom and the dot grid are editor-only.
export function previewOf(items: CanvasItem[], pictures: Pictures, paper = canvasPaper()): string {
  const { x, y, width, height, ratio } = previewLayout(items)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { alpha: false })!
  ctx.fillStyle = papers[paper].bg
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.scale(ratio, ratio)
  ctx.translate(-x, -y)
  paint(ctx, items, pictures, !!papers[paper].dark)
  const preview = artworkUrl(canvas, 0.94)
  canvas.width = 0
  if (!rasterImage(preview)) throw new Error('The rendered canvas is too large.')
  return preview
}

// Only an irreversible raster crop can discard sources. A cropped picture
// on the board still owns its full bitmap and can always be expanded again.
export function previewSources(
  items: CanvasItem[],
  view: Box,
  image: Pick<HTMLImageElement, 'naturalWidth' | 'naturalHeight'>,
) {
  const { x, y, width, height, ratio } = previewLayout(items)
  if (!items.length || width !== image.naturalWidth || height !== image.naturalHeight) return
  const area = {
    x: x + (view.x * width) / ratio,
    y: y + (view.y * height) / ratio,
    width: (view.w * width) / ratio,
    height: (view.h * height) / ratio,
  }
  const sources: Citation[] = []
  for (const item of items) {
    const origin = item[canvasSource]
    if (!origin) return
    // boxFor includes round caps, stroke width, arrowheads and the displayed
    // picture crop. Allow for filtered edges, plot borders and glyph overhang.
    const margin = 3 / ratio + (item.type === 'text' ? item.size / 2 : 0)
    if (overlaps(boxFor(item), area, margin)) sources.push(...origin.sources)
  }
  return sources
}

export async function canvasNote(
  items: CanvasItem[],
  cache?: Pictures,
  fallback: Citation[] = [],
): Promise<CanvasNote | undefined> {
  if (!items.length) return undefined
  checkCanvas(items)
  const pictures = await picturesFor(items, cache)
  if (cache) {
    cache.clear()
    for (const [source, image] of pictures) cache.set(source, image)
  }
  const paper = canvasPaper()
  const preview = previewOf(items, pictures, paper)
  let figurePaper: CanvasNote['figurePaper'] = null
  for (const item of items) {
    if (item.type !== 'image' || !item.visual) continue
    if (item.visual.paper !== paper) {
      figurePaper = 'mixed'
      break
    }
    figurePaper = paper
  }
  const { labels, description } = describeCanvas(items)
  return {
    key: crypto.randomUUID(),
    items,
    origins: canvasOrigins(items, fallback),
    preview,
    figurePaper,
    label: labels.join(' · ').slice(0, 2000) || (pictures.size ? 'Image' : 'Drawing'),
    description: description.slice(0, maxCanvasDescription),
  }
}

export function describeCanvas(items: CanvasItem[]) {
  const labels: string[] = []
  const parts: string[] = []
  for (const [i, item] of items.entries()) {
    const { x, y, width, height } = boxFor(item)
    const box = [x, y, width, height].map(Math.round).join(',')
    const title = canvasLabel(item)
    if (title) labels.push(title)
    parts.push(
      '#' +
        (i + 1) +
        ' ' +
        item.type +
        ' [' +
        box +
        ']' +
        ('color' in item ? ' ' + item.color : '') +
        ('size' in item ? ' size ' + item.size : '') +
        (isSegment(item) ? ' points [' + item.points.join(',') + ']' : '') +
        (item.type === 'image' && item.crop ? ' crop ' + JSON.stringify(item.crop) : '') +
        (item.type === 'image' && item.visual ? ' interactive visual' : '') +
        (title ? ' ' + title : '') +
        (item.type === 'plot' ? ' for x in [' + item.from + ',' + item.to + ']' : ''),
    )
  }
  return { labels, parts, description: 'Canvas items [x,y,width,height]\n' + parts.join('\n') }
}

/** All targets refer to the layout as it was sent, so a deletion never shifts
 * the number of a subsequent edit. A failed operation leaves the old note intact. */
export async function applyCanvas(
  edits: CanvasEdit[],
  initial: CanvasItem[],
  clips: Clip[],
  sources: Citation[],
  visuals: ChatVisual[],
) {
  const next = new Map<number, CanvasItem | undefined>(initial.map((item, i) => [i, item]))
  for (const edit of edits) {
    const { item, ...change } = edit
    const index = item !== undefined ? item - 1 : next.size
    const original = initial[index]
    if (item !== undefined && !original)
      throw new Error('Choose an item number from the existing canvas.')
    if (change.type === 'transform') {
      const indices = change.targets.map((n) => n - 1)
      const group = indices.map((i) => initial[i])
      if (group.some((item) => !item)) throw new Error('Choose items from the existing canvas.')
      const origin = extent(group)
      if (scaleRange(group, origin)(change.scale) !== change.scale)
        throw new Error('Choose a scale that fits every selected canvas item.')
      const transformed = transformItems(initial, indices, { ...change, origin })
      for (const i of indices) next.set(i, transformed[i])
    } else if (change.type === 'remove') next.set(index, undefined)
    else if (change.type === 'style') {
      if (!original || !('points' in original)) throw new Error('Choose an existing stroke.')
      next.set(index, {
        ...original,
        color: change.color ?? original.color,
        size: change.size ?? original.size,
      })
    } else if (change.type === 'move') {
      const box = boxFor(original)
      next.set(index, moveBy(original, change.x - box.x, change.y - box.y))
    } else if (change.type === 'crop') {
      if (original?.type !== 'image') throw new Error('Choose an existing image to crop.')
      next.set(index, cropPicture(original, change.crop))
    } else if (change.type === 'visual') {
      const { title, x, y, width } = change
      const visual = visuals.findLast((v) => v.title === title)
      if (!visual) throw new Error('Choose a visual shown in this reply or recent conversation.')
      const picture = await pictureForVisual({ visual, sources })
      const height = rounded((picture.height * width) / picture.width)
      next.set(index, { ...picture, x, y, width, height })
    } else if (change.type === 'image') {
      const clip = clips[change.reference - 1]
      if (!clip?.image) throw new Error('Attach the image to the question first.')
      const picture = sourced(
        await pictureFrom(clip.image, change, change.width),
        clip.imageSources ?? clipSources(clip),
      )
      next.set(index, change.crop ? cropPicture(picture, change.crop) : picture)
    } else if (change.type === 'text' || change.type === 'plot')
      next.set(index, editLabel(original, change, sources))
    else next.set(index, sourced(change, sources))
  }
  return canvasNote([...next.values()].filter((item): item is CanvasItem => !!item))
}
