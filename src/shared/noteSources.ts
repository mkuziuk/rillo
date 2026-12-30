import type { Citation, Mark, Message } from './model'
import { clipSources, sourceLimits } from './bookContext'

export function sameSources(a: Citation[], b: Citation[]) {
  return (
    a.length === b.length &&
    a.every(
      ({ page, offset, endOffset }, i) =>
        offset === b[i].offset &&
        (offset !== undefined || page === b[i].page) &&
        endOffset === b[i].endOffset,
    )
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
