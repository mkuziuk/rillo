import type { RefObject } from 'react'
import type {
  Book,
  Box,
  Citation,
  Clip,
  Location,
  Mark,
  Position,
  ReaderSettings,
  SidebarLayout,
  TextSpan,
} from '../../shared/model'
import type { Chapter, FixedSource } from '../books/types'
import { clamp, defaultPanelWidth } from '../../shared/model'
import { zoomImage } from '../../shared/geometry'

// The restored chat and its loading placeholder must occupy the same space.
// Otherwise the reader paginates once for each width as the panel opens.
export const minimumChatWidth = 318
export function chatPanelWidth(preferred: number | 'full', viewport = window.innerWidth) {
  if (preferred === 'full') return viewport
  const width = Number.isFinite(preferred) ? Math.round(preferred) : defaultPanelWidth
  return Math.min(viewport, Math.max(minimumChatWidth, width))
}

export const minimumNavigationWidth = 280
const minimumPageWidth = 480

// Fit two equal default panels and a readable page. Use a stable breakpoint
// so dragging a divider never changes the layout being adjusted.
export function sharedSidebar(layout: SidebarLayout = 'automatic', viewport: number) {
  if (layout !== 'automatic') return layout === 'shared'
  return viewport < 2 * defaultPanelWidth + minimumPageWidth
}

export function navigationLayout(
  preferred = defaultPanelWidth,
  viewport: number,
  chatWidth: number,
) {
  const available = viewport - chatWidth
  const docked = viewport >= 960 && available >= minimumNavigationWidth + minimumPageWidth
  // Keep the two dividers distinct when separate sidebars are explicitly
  // requested in a compact window. Leave room to dismiss the overlay.
  const max = available - (docked ? minimumPageWidth : Math.min(96, Math.floor(available / 8)))
  const width = Number.isFinite(preferred) ? Math.round(preferred) : defaultPanelWidth
  return { docked, max, width: clamp(width, minimumNavigationWidth, max) }
}

export const zoomLimits = { min: 50, max: 400 }

export function horizontalPosition(
  host: Pick<HTMLElement, 'scrollWidth' | 'clientWidth' | 'scrollLeft'>,
) {
  const range = host.scrollWidth - host.clientWidth
  // Keep the center exact even for a track with an odd number of pixels.
  if (range <= 0 || (range > 1 && host.scrollLeft === Math.round(range / 2))) return 0.5
  return clamp(host.scrollLeft / range, 0, 1)
}

// Keep a swipe that starts as a pan from turning the page on its momentum
// tail. A new swipe at the edge can turn once, even if the next page is wider.
export function pageSwipe() {
  let time = -Infinity
  let distance = 0
  let gesture: 'pan' | 'turn' | 'done' = 'turn'
  return (delta: number, now: number, canPan: boolean) => {
    if (now - time > 160 || (distance * delta < 0 && Math.abs(delta) > 4)) {
      distance = 0
      gesture = canPan ? 'pan' : 'turn'
    }
    time = now
    distance += delta
    if (gesture === 'pan') return 'pan'
    if (gesture === 'done' || Math.abs(distance) <= 48) return 0
    gesture = 'done'
    return Math.sign(distance)
  }
}

// First index in [low, high) that is not before the target, or high.
export function lowerBound(low: number, high: number, before: (index: number) => boolean) {
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    if (before(mid)) low = mid + 1
    else high = mid
  }
  return low
}

export type Hit = Location & {
  before: string
  match: string
  after: string
  span: TextSpan
  endOffset?: number
}
export type SelectionInfo = {
  clip: Clip
  rect: DOMRect
  // Keep the original in the reader only. Saved clips and chat use bounded images.
  illustration?: HTMLImageElement
  mark?: Mark
  footnote?: { title: string; destination: Location }
}

export function wheelZoom(view: Box, event: WheelEvent, rect: DOMRect) {
  const x = clamp((event.clientX - rect.x) / rect.width, 0, 1)
  const y = clamp((event.clientY - rect.y) / rect.height, 0, 1)
  const amount = event.deltaY * (event.deltaMode === 1 ? 18 : 1)
  const factor = Math.exp(clamp(-amount * (event.ctrlKey ? 0.014 : 0.004), -0.55, 0.55))
  return zoomImage(view, factor, x, y)
}

export type ReadingState = {
  editId?: string
  position: Position
  pageLabels?: string[]
  chapters: Chapter[]
  spread: number
  noText?: boolean
  fitWidthPercent?: number
  scrolling?: ScrollEdges
}

export function bookPageLimits(book: Book | undefined, { position, spread }: ReadingState) {
  const preventSpoilers = book?.preventSpoilers !== false
  const toPage = Math.min(position.page + spread - 1, position.pages)
  return { preventSpoilers, toPage, limit: preventSpoilers ? toPage : position.pages }
}

export type FindOptions = {
  limit?: number
  lastPage?: number
  signal?: AbortSignal
  partial?: (hits: Hit[]) => void
}
export interface ScanProgress {
  page: number
  total: number
  found: number
}
type AreaCapture = { image: string; boxes?: Box[]; endOffset?: number }
export type BookPages = Pick<
  ViewPort,
  'bookEnd' | 'pageFor' | 'locationFor' | 'getPage' | 'search' | 'noteAnchor'
> & {
  getArea(page: number, area: Box): Promise<AreaCapture>
}

// Keep just the last preview for this turn. Saving it should use the exact
// pixels Codex checked, without rendering a high-resolution page twice.
export function cachedArea(render: BookPages['getArea']): BookPages['getArea'] {
  let last: { page: number; area: Box; result: AreaCapture } | undefined
  return async (page, area) => {
    if (
      last?.page === page &&
      last.area.x === area.x &&
      last.area.y === area.y &&
      last.area.w === area.w &&
      last.area.h === area.h
    )
      return last.result
    const result = await render(page, area)
    if (!result.image.startsWith('data:image/'))
      throw new Error('Unable to capture this page area.')
    last = { page, area, result }
    return result
  }
}
export type ReturnLocation = Location & { scroll?: number; horizontal?: number }
export interface ViewPort {
  /** Last location in the book, even when the turn can read only a prefix. */
  readonly bookEnd: Location
  finishNavigation?(): void
  snapshot(signal: AbortSignal, last: number): BookPages
  turn(direction: number): void
  go(location: Citation & ReturnLocation, hit?: TextSpan, query?: string): void
  returnLocation?(): ReturnLocation
  keep?(location: Location): void
  pageFor(location: Location): number
  locationFor(page: number): Location
  pageAt(x: number, y: number): Location
  preview(page: number, signal: AbortSignal): Promise<HTMLCanvasElement | DocumentFragment>
  cachedThumbnail?(source: FixedSource, page: number, edge: number): string | undefined
  getPage(page: number, withImage?: boolean): Promise<Clip>
  passage(hit: Hit, lastPage: number): Promise<Clip | undefined>
  pageRotation?(page: number): number
  captureArea?(bounds: DOMRect): Promise<Pick<Clip, 'image' | 'boxes' | 'page'> | undefined>
  noteAnchor?(
    page: number,
    quote: string,
    occurrence: number | undefined,
    signal: AbortSignal,
  ): Promise<Clip>
  search(query: string, options?: FindOptions): Promise<Hit[]>
  clearFind(): void
  recognize?(): Promise<number>
  recognizeAll?(signal: AbortSignal, progress: (value: ScanProgress) => void): Promise<ScanProgress>
}
export interface ViewProps {
  book: Book
  settings: ReaderSettings
  marks: Mark[]
  port: RefObject<ViewPort | null>
  report: (reading: ReadingState) => void
  select: (item?: SelectionInfo) => void
  follow: (location: Location) => void
  focus: () => void
  error: (e: unknown) => void
}
export function chapterAt(chapters: Chapter[], location: Location) {
  for (let i = chapters.length - 1; i >= 0; i--) {
    const entry = chapters[i]
    if (
      entry.page < location.page ||
      (entry.page === location.page &&
        (location.offset === undefined ||
          entry.offset === undefined ||
          entry.offset <= location.offset + 2))
    )
      return entry.label
  }
  return ''
}
export function pageChapter(chapters: Chapter[], start: Location, anchor = 0) {
  if (start.offset === undefined) return chapterAt(chapters, start)
  // A reflowed page can start just before its heading. Keep explicit jumps
  // to a later heading on the same page anchored to that heading.
  return chapterAt(chapters, { page: start.page, offset: Math.max(anchor, start.offset + 2) })
}
export function selectedRange(root: Node) {
  const selection = window.getSelection()
  if (!selection || !selection.rangeCount || selection.isCollapsed) return
  const range = selection.getRangeAt(0)
  if (root.contains(range.commonAncestorContainer) && selection.toString().trim()) return range
}
export function emptySelection() {
  window.getSelection()?.removeAllRanges()
}
export function pageLabel(page: number) {
  return 'Page ' + page
}
export function isCancelled(error: unknown) {
  return (
    error instanceof Error && ['AbortError', 'RenderingCancelledException'].includes(error.name)
  )
}
export function validRect(rect: DOMRect) {
  return rect.width > 0.25 && rect.height > 0.25
}
export function displayRect(range: Range) {
  const list = Array.from(range.getClientRects()).filter(validRect)
  return (
    list.find(
      (rect) =>
        rect.top > 0 &&
        rect.left >= 0 &&
        rect.right <= window.innerWidth &&
        rect.bottom <= window.innerHeight,
    ) ??
    list[0] ??
    range.getBoundingClientRect()
  )
}

export type ScrollEdges = { canPrev: boolean; canNext: boolean }
export function scrollEdges(el: HTMLElement): ScrollEdges {
  return {
    canPrev: el.scrollTop > 1,
    canNext: el.scrollTop + el.clientHeight < el.scrollHeight - 1,
  }
}
export const scrollMotion = (settings: ReaderSettings): ScrollBehavior =>
  settings.pageMotion && !matchMedia('(prefers-reduced-motion: reduce)').matches
    ? 'smooth'
    : 'instant'
