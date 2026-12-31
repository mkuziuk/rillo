import type { Box, Clip, HighlightColor, Mark } from '../../shared/model'
import { clipSources, sourceLimits } from '../../shared/bookContext'
import { anchorSources, imageSources, markSources } from '../../shared/noteSources'

export function matchesNote(mark: Mark, page: number | undefined, needle: string) {
  return [
    mark.chapter,
    mark.quote,
    mark.note,
    mark.canvas?.label,
    mark.canvas && 'Canvas',
    mark.question,
    page && 'Page ' + page,
  ]
    .join(' ')
    .toLocaleLowerCase()
    .includes(needle)
}

export function markFromClip(
  bookId: string,
  clip: Clip,
  color: HighlightColor,
  note: string,
): Mark {
  return {
    bookId,
    id: crypto.randomUUID(),
    type: clip.kind === 'area' || clip.kind === 'image' ? 'clip' : note ? 'note' : 'highlight',
    quote: clip.text,
    chapter: clip.chapter ?? '',
    page: clip.page,
    offset: clip.offset,
    endOffset: clip.endOffset,
    sources: clip.sources,
    span: clip.span,
    boxes: clip.boxes,
    image: clip.image,
    note,
    color,
    created: Date.now(),
  }
}

// Reuse the open note without copying its item groups into chat history.
const previews = new WeakMap<NonNullable<Clip['canvasPreview']>, Mark>()

export function markClip(mark: Mark, page: number): Clip {
  const canvasPreview =
    mark.canvas?.origins && mark.canvas.origins.length > 1
      ? { key: mark.canvas.key, anchor: anchorSources(mark) }
      : undefined
  if (canvasPreview) previews.set(canvasPreview, mark)
  return {
    markId: mark.id,
    kind: mark.image || mark.canvas ? 'image' : 'text',
    label:
      (mark.canvas ? 'Canvas' : mark.image ? 'Image' : mark.note ? 'Note' : 'Highlight') +
      ' · p. ' +
      page,
    page,
    offset: mark.offset,
    endOffset: mark.endOffset,
    sources: markSources(mark),
    imageSources: mark.canvas || mark.image ? imageSources(mark) : undefined,
    canvasPreview,
    span: mark.span,
    boxes: mark.boxes,
    chapter: mark.chapter,
    text:
      mark.note || mark.canvas
        ? [
            mark.question || mark.quote,
            mark.note && (mark.answerId ? 'Saved answer — ' : 'My note — ') + mark.note,
            mark.canvas?.description,
          ]
            .filter(Boolean)
            .join('\n')
        : mark.quote,
    image: mark.canvas?.preview ?? mark.image,
  }
}

export async function detailSources(
  book: string | undefined,
  clip: Clip,
  view: Box,
  image: Pick<HTMLImageElement, 'naturalWidth' | 'naturalHeight'>,
) {
  const { canvasPreview, markId, imageSources } = clip
  // Detaching a detail removes its mark ID. Preserve an older snapshot's
  // restriction before that happens, even if the original has been deleted.
  if (markId && !clip.sources && !imageSources) return sourceLimits(clipSources(clip))
  if (!canvasPreview || !markId || !book) return imageSources
  try {
    const mark =
      previews.get(canvasPreview) ??
      (await window.rillo.getMarks(book)).find((m) => m.id === markId)
    if (mark?.bookId !== book || mark.canvas?.key !== canvasPreview.key || !mark.canvas.origins)
      return imageSources
    const { readCanvas, previewSources } = await import('../canvas/document')
    const visible = previewSources(await readCanvas(mark), view, image)
    if (visible) return sourceLimits([...canvasPreview.anchor, ...visible])
  } catch {
    // An old reference can outlive its vectors. Keep the whole preview's limits.
  }
  return imageSources
}
