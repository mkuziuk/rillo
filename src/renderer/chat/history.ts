import type { Ask, Citation, Clip, Message } from '../../shared/model'
import type { BookPages } from '../reader/viewer'
import { clipSources, sourceLimits } from '../../shared/bookContext'
import { accessiblePage, withinLimit } from './context'

type HistoryAccess = { currentEdit?: string; allowUnavailable?: boolean }

export function priorTurns(
  messages: Message[],
  port: BookPages,
  last: number,
  { currentEdit, allowUnavailable }: HistoryAccess = {},
) {
  const entries: { turn: Ask['history'][number]; sources: Citation[] }[] = []
  const replies = new Map<string, Citation[]>()
  // A saved quote may be the only remaining record of the book's length
  // when a legacy answer was shared. Apply it to the original reply too.
  for (const { clips } of messages) {
    for (const { reply, sources } of clips ?? []) {
      if (reply && sources?.length)
        replies.set(reply.id, sourceLimits([...(replies.get(reply.id) ?? []), ...sources]))
    }
  }
  function attachReply(clip: Clip): Clip {
    if (clip.kind !== 'reply') return clip
    const original = clip.reply && replies.get(clip.reply.id)
    const sources = original
      ? sourceLimits([...original, ...(clip.sources ?? [])])
      : (clip.sources ?? [port.bookEnd])
    return { ...clip, sources }
  }

  // Pre-upgrade replies have no record of the automatic outline, excerpt
  // ends or reused history. Require the whole book for these replies and
  // keep evidence of any earlier pages that disappeared after an edit.
  let legacy = [port.bookEnd]
  // Resolve old quotes against the original question and answer, even
  // outside the prompt window. New replies already carry the full bounds.
  let question: Citation[] = []
  for (const [i, message] of messages.entries()) {
    const recent = i >= messages.length - 20 && !message.interrupted
    if (message.role === 'user') {
      const clips = message.clips?.map(attachReply) ?? []
      const sources: Citation[] = message.readAt ? [message.readAt] : []
      question = [...sources, ...clips.flatMap(clipSources)]
      // The next prompt could include this question even if its answer
      // was interrupted or never arrived.
      if (!message.interrupted) legacy = sourceLimits([...legacy, ...question])
      if (
        !recent ||
        (!allowUnavailable && message.readAt && !accessiblePage(message.readAt, port, last))
      )
        continue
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
        turn: { role: message.role, text: [message.text, ...refs].join('\n').slice(0, 4000) },
        sources,
      })
      continue
    }
    const sources = sourceLimits([
      ...question,
      ...(replies.get(message.id) ?? []),
      ...(message.sources ?? legacy),
      ...(message.citations ?? []),
      ...(message.lookups?.flatMap((entry) => entry.locations) ?? []),
    ])
    replies.set(message.id, sources)
    if (!message.interrupted) legacy = sourceLimits([...legacy, ...sources])
    if (!recent || (!allowUnavailable && sources.some((loc) => !accessiblePage(loc, port, last))))
      continue
    const saved: string[] = []
    if (message.revisionId) saved.push('Separate revision saved to the shelf')
    if (message.bookEditId)
      saved.push(
        message.bookEditId === currentEdit
          ? 'Open book updated in place'
          : 'An earlier in-place edit was saved and has since been replaced or undone',
      )
    if (message.noteIds?.length) saved.push('Note saved in Rillo')
    const visuals = message.visuals?.map((visual) => '[Visual: ' + visual.title + ']') ?? []
    entries.push({
      turn: {
        ...(saved.length ? { saved } : {}),
        role: message.role,
        text: [message.text, ...visuals].join('\n').slice(0, 4000),
      },
      sources,
    })
  }
  const recent = entries.slice(-18)
  return {
    history: recent.map(({ turn }) => turn),
    sources: sourceLimits(recent.flatMap((entry) => entry.sources)),
    attachReply,
  }
}
