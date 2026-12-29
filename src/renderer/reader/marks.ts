import type { Clip, HighlightColor, Mark, SourceEnd } from '../../shared/model'
import { pictureSource, sourceEnd } from '../../shared/model'
import { sameClipping } from '../../shared/tablet'

// Keep only the lengths and prior bounds of unchanged Markdown prefixes.
// Removing an appended solution then restores access to the original note.
export function editedTextSource(
  mark: Mark | undefined,
  text: string,
  added?: SourceEnd,
): Mark['textSource'] {
  if (!text) return
  const { note = '', textSource: old } = mark ?? {}
  if (text === note || (!old && !added)) return old
  const { prefixes = [], ...before } = old ?? {}
  let common = 0
  while (common < note.length && note[common] === text[common]) common++
  const length = text.trimEnd().length
  const restore = length <= common && prefixes.find((p) => p.length >= length)
  const end = restore ? sourceEnd([restore]) : sourceEnd([before, added ?? {}])
  if (!end.endPage && !end.endOffset) return
  const kept = prefixes.filter((p) => p.length <= common && p.length < length)
  if (
    note &&
    common === note.length &&
    length > common &&
    (end.endPage !== before.endPage || end.endOffset !== before.endOffset)
  )
    kept.push({ ...before, length: common })
  return kept.length ? { ...end, prefixes: kept } : end
}

// Two notes can have identical text, ink and page coordinates.
export function sameReference(a: Clip, b: Clip) {
  return (
    a.markId === b.markId &&
    a.kind === b.kind &&
    a.page === b.page &&
    a.offset === b.offset &&
    sameClipping(a, b)
  )
}

export function markFromClip(
  bookId: string,
  clip: Clip,
  color: HighlightColor,
  note: string,
): Mark {
  const { endPage, endOffset } = clip.citations?.length ? sourceEnd([clip]) : clip
  return {
    bookId,
    id: crypto.randomUUID(),
    type: clip.kind === 'area' || clip.kind === 'image' ? 'clip' : note ? 'note' : 'highlight',
    quote: clip.text,
    chapter: clip.chapter ?? '',
    page: clip.page,
    offset: clip.offset,
    endPage,
    endOffset,
    span: clip.span,
    boxes: clip.boxes,
    image: clip.image,
    note,
    color,
    created: Date.now(),
  }
}

export function markClip(mark: Mark, page: number): Clip {
  const { endPage, endOffset } =
    mark.answerSource || mark.textSource || mark.canvas?.source ? sourceEnd([mark]) : mark
  return {
    markId: mark.id,
    imageSource: mark.canvas ? previewSource(mark) : mark.image ? pictureSource(mark) : undefined,
    citations: mark.citations,
    endPage,
    endOffset,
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

// Keep citations on artwork saved with the answer, including older notes
// where no distinction was recorded. A later drawing can be copied alone.
function previewSource(mark: Mark) {
  return mark.answerHadCanvas === false
    ? sourceEnd([pictureSource(mark), mark.canvas?.source ?? {}])
    : sourceEnd([{ ...mark, textSource: undefined }])
}
