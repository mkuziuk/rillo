import { isBookClip, type Citation, type Clip } from './model'

// Keep the renderer’s source tracking in sync with what Codex receives.
export const maxPromptContents = 5500
export const maxToolText = 26000

export function sourceEnd(loc: Citation) {
  return Math.max((loc.offset ?? -1) + 1, loc.endOffset ?? 0, loc.span?.end ?? 0)
}

// The accessible part of the book is a prefix. A follow-up can depend on
// many previous turns, but it needs only the furthest fixed page and the
// furthest reflowable character. Never copy text, queries or images here.
export function sourceLimits(locations: Citation[]) {
  let page = 0
  let flow: Citation | undefined
  for (const loc of locations) {
    for (const box of loc.boxes ?? []) page = Math.max(page, box.page ?? loc.page)
    if (loc.offset === undefined) page = Math.max(page, loc.page)
    const endOffset = sourceEnd(loc)
    if (endOffset > (flow?.endOffset ?? 0)) flow = { page: loc.page, offset: loc.offset, endOffset }
  }
  const limits: Citation[] = page ? [{ page }] : []
  if (flow) limits.push(flow)
  return limits
}

export function clipSources(clip: Clip): Citation[] {
  return isBookClip(clip) ? [clip, ...(clip.sources ?? [])] : (clip.sources ?? [])
}
