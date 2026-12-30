import type { Citation, Mark, Message, TextSources } from './model'
import { clipSources, sourceLimits } from './bookContext'

export function sameSources(a: Citation[], b: Citation[]) {
  return (
    a.length === b.length &&
    a.every(
      ({ page, offset, endOffset, wholeBook }, i) =>
        wholeBook === b[i].wholeBook &&
        offset === b[i].offset &&
        (offset !== undefined || page === b[i].page) &&
        endOffset === b[i].endOffset,
    )
  )
}

export function sameTextSources(a: TextSources, b: TextSources) {
  return (
    a === b ||
    (a.length === b.length &&
      a.every(
        ({ start, end, sources }, i) =>
          start === b[i].start && end === b[i].end && sameSources(sources, b[i].sources),
      ))
  )
}

export function messageSources(
  message: Pick<Message, 'sources' | 'readAt' | 'clips' | 'lookups' | 'citations'>,
) {
  return sourceLimits([
    ...(message.readAt ? [message.readAt] : []),
    ...(message.clips?.flatMap(clipSources) ?? []),
    ...(message.lookups?.flatMap((entry) => entry.locations) ?? []),
    ...(message.citations ?? []),
    ...(message.sources ?? []),
  ])
}

export function anchorSources(mark: Mark) {
  return sourceLimits([mark, ...(mark.sources ?? [])])
}

export function imageSources(mark: Mark) {
  return sourceLimits([
    ...anchorSources(mark),
    ...(mark.canvas?.origins?.flatMap((group) => group.sources) ?? []),
  ])
}

export function markSources(mark: Mark) {
  return sourceLimits([
    ...imageSources(mark),
    ...(mark.textSources?.flatMap((range) => range.sources) ?? mark.citations ?? []),
    ...(mark.questionSources ?? []),
  ])
}

// Later edits can remove evidence from a note without changing its old
// text or bitmap. Require the entire book, plus any known stricter bounds.
export function snapshotSources(mark?: Mark, end: Citation = { page: 1, wholeBook: true }) {
  return mark ? sourceLimits([end, ...markSources(mark)]) : [end]
}

export function answerContext(answer: Message, question?: Message) {
  const sources = sourceLimits([
    ...messageSources(answer),
    ...(question ? messageSources(question) : []),
  ])
  return {
    sources,
    questionSources: question?.text
      ? sourceLimits([...(question.readAt ? [question.readAt] : []), ...(question.sources ?? [])])
      : undefined,
  }
}

export function answerSources(answer: Message, question?: Message) {
  const { sources, questionSources } = answerContext(answer, question)
  return { textSources: [{ start: 0, end: answer.text.length, sources }], questionSources }
}
