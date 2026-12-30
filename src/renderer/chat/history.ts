import type { Ask, Citation, Clip, Location, Mark, Message } from '../../shared/model'
import { clipSources, sourceLimits } from '../../shared/bookContext'
import { snapshotSources } from '../../shared/noteSources'
import type { BookPages } from '../reader/viewer'
import { accessiblePage, withinLimit } from './context'

type HistoryAccess = { currentEdit?: string; allowUnavailable?: boolean; marks?: Mark[] }

// A page number can survive Undo even when its contents moved to a later
// page. Don't trust the old coordinates to describe a prefix of this edition.
function editionBounds(message: Message, currentEdit?: string): Citation[] {
  return message.sourceEditId === currentEdit ? [] : [{ page: 1, wholeBook: true }]
}

function questionSources(message: Message, currentEdit?: string) {
  const sources = editionBounds(message, currentEdit)
  if (message.readAt) sources.push(message.readAt)
  if (message.sources) sources.push(...message.sources)
  return sources
}

/** A saved answer and a quoted reply must inherit the same book ranges. */
export function replySources(
  messages: Message[],
  bookEnd: Location,
  marks?: Mark[],
  currentEdit?: string,
) {
  const replies = new Map<string, Citation[]>()
  // A saved quote may be the only remaining record of the book's length
  // when a legacy answer was shared. Apply it to the original reply too.
  for (const { clips } of messages) {
    for (const { reply, sources } of clips ?? []) {
      if (reply && sources?.length)
        replies.set(reply.id, sourceLimits([...(replies.get(reply.id) ?? []), ...sources]))
    }
  }
  let byId: Map<string, Mark> | undefined
  function resolveClip(clip: Clip): Clip {
    if (clip.markId && !clip.sources) {
      byId ??= new Map(marks?.map((mark) => [mark.id, mark]))
      return { ...clip, sources: snapshotSources(byId.get(clip.markId), bookEnd) }
    }
    if (clip.kind !== 'reply') return clip
    const original = clip.reply && replies.get(clip.reply.id)
    const sources = original
      ? sourceLimits([...original, ...(clip.sources ?? [])])
      : (clip.sources ?? [bookEnd])
    return { ...clip, sources }
  }

  // Pre-upgrade replies have no record of the automatic outline, excerpt
  // ends or reused history. Require the whole book for these replies and
  // keep evidence of any earlier pages that disappeared after an edit.
  let legacy = [bookEnd]
  // Resolve old quotes against the original question and answer, even
  // outside the prompt window. New replies already carry the full bounds.
  let question: Citation[] = []
  for (const message of messages) {
    if (message.role === 'user') {
      const clips = message.clips?.map(resolveClip) ?? []
      const sources = questionSources(message, currentEdit)
      question = [...sources, ...clips.flatMap(clipSources)]
      // The next prompt could include this question even if its answer
      // was interrupted or never arrived.
      if (!message.interrupted) legacy = sourceLimits([...legacy, ...question])
      continue
    }
    const sources = sourceLimits([
      ...question,
      ...editionBounds(message, currentEdit),
      ...(replies.get(message.id) ?? []),
      ...(message.sources ?? legacy),
      ...(message.citations ?? []),
      ...(message.lookups?.flatMap((entry) => entry.locations) ?? []),
    ])
    replies.set(message.id, sources)
    if (!message.interrupted) legacy = sourceLimits([...legacy, ...sources])
  }
  return { replies, resolveClip }
}

export function priorTurns(
  messages: Message[],
  port: BookPages,
  last: number,
  { currentEdit, allowUnavailable, marks }: HistoryAccess = {},
) {
  const entries: { message: Message; turn: Ask['history'][number]; sources: Citation[] }[] = []
  const { replies, resolveClip } = replySources(messages, port.bookEnd, marks, currentEdit)
  for (const message of messages.slice(-20)) {
    if (message.interrupted) continue
    if (message.role === 'user') {
      const sources = questionSources(message, currentEdit)
      if (!allowUnavailable && sources.some((loc) => !accessiblePage(loc, port, last))) continue
      const clips = message.clips?.map(resolveClip) ?? []
      const refs = []
      for (const clip of clips) {
        if (!allowUnavailable && !withinLimit(clip, port, last)) continue
        sources.push(...clipSources(clip))
        if (clip.kind === 'reply') refs.push('[Quoted Codex reply] ' + clip.text.slice(0, 1200))
        else if (clip.kind === 'file')
          refs.push('[Attachment: ' + clip.label + '] ' + clip.text.slice(0, 1200))
        else {
          const page = accessiblePage(clip, port, last) ?? clip.page
          refs.push('[p. ' + page + '] ' + (clip.text || clip.label).slice(0, 1200))
        }
      }
      entries.push({
        message,
        turn: { role: message.role, text: [message.text, ...refs].join('\n').slice(0, 4000) },
        sources,
      })
      continue
    }
    const sources = replies.get(message.id)!
    if (!allowUnavailable && sources.some((loc) => !accessiblePage(loc, port, last))) continue
    const saved: string[] = []
    if (message.revisionId) saved.push('Separate revision saved to the shelf')
    if (message.bookEditId)
      saved.push(
        message.bookEditId === currentEdit
          ? 'Open book updated in place'
          : 'An earlier in-place edit was saved and has since been replaced or undone',
      )
    if (message.noteIds?.length) saved.push('Note saved in Rillo')
    const titles = message.visuals?.map((visual) => '[Visual: ' + visual.title + ']') ?? []
    entries.push({
      message,
      turn: {
        ...(saved.length ? { saved } : {}),
        role: message.role,
        text: [...titles, message.text].join('\n').slice(0, 4000),
      },
      sources,
    })
  }
  const recent = entries.slice(-18)
  return {
    history: recent.map(({ turn }) => turn),
    // Only the titles leave the reader. Reuse the same history and spoiler limits for note edits.
    visuals: recent.flatMap(({ message }) =>
      message.role === 'assistant' ? (message.visuals ?? []) : [],
    ),
    includes: (message: Message) => recent.some((entry) => entry.message === message),
    sources: sourceLimits(recent.flatMap((entry) => entry.sources)),
    resolveClip,
  }
}
