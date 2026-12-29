import type { Clip, HighlightColor, Mark } from '../../shared/model'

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
    span: clip.span,
    boxes: clip.boxes,
    image: clip.image,
    note,
    color,
    created: Date.now(),
  }
}

export function markClip(mark: Mark, page: number): Clip {
  return {
    markId: mark.id,
    citations: mark.citations,
    endPage: mark.endPage,
    endOffset: mark.endOffset,
    kind: mark.image || mark.canvas ? 'image' : 'text',
    label:
      (mark.canvas ? 'Canvas' : mark.image ? 'Image' : mark.note ? 'Note' : 'Highlight') +
      ' · p. ' +
      page,
    page,
    offset: mark.offset,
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
