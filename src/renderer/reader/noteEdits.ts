import { diffWordsWithSpace } from 'diff'
import type { Citation, Mark, TextSpan } from '../../shared/model'
import { anchorSources, sameSources } from '../../shared/noteSources'
import { sourceLimits } from '../../shared/bookContext'

type TextSources = NonNullable<Mark['textSources']>

export function originalTextSources(mark: Mark): TextSources {
  if (mark.textSources) return mark.textSources
  const sources = sourceLimits([...anchorSources(mark), ...(mark.citations ?? [])])
  return mark.note ? [{ start: 0, end: mark.note.length, sources }] : []
}

export function selectionSources(ranges: TextSources, from: number, to: number) {
  return sourceLimits(ranges.filter((r) => r.end > from && r.start < to).flatMap((r) => r.sources))
}

// Both Codex and the editor can replace the whole Markdown string. Map only
// surviving runs back to their sources. A deleted solution must not leave a
// permanent restriction on an unrelated paragraph or the original drawing.
export function editTextSources(
  before: string,
  previous: TextSources,
  after: string,
  added: Citation[],
  changed?: TextSpan & { pasted?: TextSources },
): TextSources {
  if (!after) return []
  if (!changed?.pasted) {
    if (before === after) return previous
    if (!before) return [{ start: 0, end: after.length, sources: added }]
  }

  const result: TextSources = []
  function append(start: number, end: number, sources: Citation[]) {
    if (start >= end || !after.slice(start, end).trim()) return
    const last = result.at(-1)
    if (last && sameSources(last.sources, sources) && !after.slice(last.end, start).trim())
      last.end = end
    else result.push({ start, end, sources })
  }

  let index = 0
  function retain(start: number, end: number, dest: number, matching = false) {
    for (; index < previous.length; index++) {
      const row = previous[index]
      if (row.start >= end) break
      const from = Math.max(start, row.start)
      const to = Math.min(end, row.end)
      // Ignore punctuation left behind by a replaced sentence.
      if (
        !matching ||
        (from === row.start && to === row.end) ||
        !/^[\s\p{P}$]+$/u.test(before.slice(from, to))
      )
        append(dest + from - start, dest + to - start, row.sources)
      if (row.end > end) break
    }
  }

  // Most changes are one insertion or deletion. Also trim long unchanged
  // ends before the bounded word diff for multi-part edits.
  let start = changed?.start ?? 0,
    end = changed?.end ?? before.length
  let next = end + after.length - before.length
  if (changed?.pasted) {
    // The clipboard tells us which instance of repeated text was inserted.
    // Splice those runs even when they share words with the replaced text.
    retain(0, start, 0)
    for (const row of changed.pasted) append(start + row.start, start + row.end, row.sources)
    retain(end, before.length, next)
    return result
  }
  while (start < end && start < next && before[start] === after[start]) start++
  while (end > start && next > start && before[end - 1] === after[next - 1]) {
    end--
    next--
  }
  // Compare whole words on both sides of a replacement. Otherwise replacing
  // "Solution" with "Summary" could leave a source attached to the "S".
  if (start < end && start < next) {
    while (start > (changed?.start ?? 0) && /\S/.test(before[start - 1])) start--
    while (end < (changed?.end ?? before.length) && /\S/.test(before[end])) {
      end++
      next++
    }
  }
  retain(0, start, 0)
  if (end === start || next === start) append(start, next, added)
  else {
    const changes = diffWordsWithSpace(before.slice(start, end), after.slice(start, next), {
      maxEditLength: 512,
    })
    if (!changes) {
      // A large rewrite can still contain pieces of the old text.
      append(start, next, sourceLimits([...added, ...selectionSources(previous, start, end)]))
    } else {
      let from = start,
        to = start
      for (const change of changes) {
        const length = change.value.length
        if (change.added) append(to, to + length, added)
        else if (!change.removed) retain(from, from + length, to, true)
        if (!change.added) from += length
        if (!change.removed) to += length
      }
    }
  }
  retain(end, before.length, next)
  return result
}

// Older notes predate per-object sources. A move without a drawing edit
// must preserve their old anchor without fetching or rewriting the vectors.
export function preserveOrigins(previous: Mark, next: Mark): Mark {
  const moved =
    previous.offset !== next.offset ||
    (previous.offset === undefined && previous.page !== next.page) ||
    previous.span !== next.span ||
    previous.boxes !== next.boxes ||
    previous.endOffset !== next.endOffset ||
    previous.sources !== next.sources
  if (!moved) return next
  const canvas = next.canvas
  return {
    ...next,
    textSources:
      next.note && next.note === previous.note && !next.textSources
        ? originalTextSources(previous)
        : next.textSources,
    canvas:
      canvas && !canvas.origins && previous.canvas?.key === canvas.key
        ? { ...canvas, origins: [{ sources: anchorSources(previous) }] }
        : canvas,
  }
}
