import {
  describeCanvas,
  type CanvasNote,
  type CanvasEdit,
  type Ink,
  type ToolWidths,
} from './canvas'

export type PageMode = 'single' | 'spread' | 'scroll'
export type Paper = 'paper' | 'cream' | 'white' | 'mist' | 'dusk' | 'night'
export type FontName =
  | 'Iowan Old Style'
  | 'Georgia'
  | 'Charter'
  | 'Athelas'
  | 'Baskerville'
  | 'Palatino'
  | 'System'
  | 'Helvetica Neue'
  | 'Menlo'
export type HighlightColor = 'yellow' | 'mint' | 'blue' | 'rose' | 'purple'
export type FolderColor = 'clay' | 'sage' | 'ocean' | 'violet' | 'gold' | 'rose' | 'slate'
export type Sort = 'manual' | 'recent' | 'added' | 'title' | 'author' | 'progress'
export type View = 'grid' | 'list'
export type ChatOptions = { model: string; effort: string; speed: string }
export type Appearance = 'light' | 'dark' | 'system'

export interface ReaderSettings {
  mode: PageMode
  theme: Paper
  font: FontName
  fontSize: number
  lineHeight: number
  width: number
  justify: boolean
  hyphenate: boolean
  spacing: number
  paragraph: number
  pageMotion: boolean
  brightness: number
  showChapterTitle: boolean
  autoHide: boolean
  pdfTint: boolean
}

export const defaultReader: ReaderSettings = {
  mode: 'single',
  theme: 'paper',
  font: 'Iowan Old Style',
  fontSize: 21,
  lineHeight: 1.55,
  width: 680,
  justify: false,
  hyphenate: true,
  spacing: 0,
  paragraph: 0.6,
  pageMotion: true,
  brightness: 100,
  showChapterTitle: true,
  autoHide: false,
  pdfTint: false,
}
export const chatFontRange = { min: 11, max: 28 }
export const appScaleRange = { min: 80, max: 150, step: 10 }
export const noteSizeRange = { min: 90, max: 110, reset: 100 }
export interface Settings {
  reader: ReaderSettings
  appearance: Appearance
  appScale: number
  noteWidthPercent: number
  noteHeightPercent: number
  view: View
  shelf?: { filter: string; top: number }
  sort: Sort
  bookSize: number
  chat: ChatOptions
  chatWidth: number | 'full'
  chatFontSize: number
  checkForUpdates: boolean
  tabletWriting: boolean
  showMetadata: boolean
  highlightColor: HighlightColor
  allowBookSearch: boolean
}
export const defaultSettings: Settings = {
  reader: defaultReader,
  appearance: 'light',
  appScale: 100,
  noteWidthPercent: noteSizeRange.reset,
  noteHeightPercent: noteSizeRange.reset,
  view: 'grid',
  sort: 'manual',
  bookSize: 1,
  chat: { model: '', effort: '', speed: 'default' },
  chatWidth: 370,
  chatFontSize: 14,
  checkForUpdates: true,
  tabletWriting: false,
  showMetadata: true,
  highlightColor: 'yellow',
  allowBookSearch: true,
}

export const formats = {
  ebook: [
    'epub',
    'kepub',
    'ibooks',
    'mobi',
    'prc',
    'azw',
    'azw3',
    'kf8',
    'fb2',
    'fb3',
    'fbz',
    'fb2.zip',
  ],
  pdf: ['pdf', 'azw4'],
  text: ['txt', 'text', 'log'],
  markdown: ['md', 'markdown', 'mdown', 'mkd', 'mkdn', 'mdwn', 'mdtext', 'mdtxt', 'rmd', 'qmd'],
  html: ['html', 'htm', 'xhtml'],
  word: ['docx'],
  rich: ['rtf', 'doc', 'odt', 'webarchive', 'wordml'],
  comic: ['cbz', 'cbr', 'cb7', 'cbt', 'rar', '7z'],
  zip: ['zip', 'htmlz', 'zhtml', 'txtz'],
  legacy: ['pdb', 'tcr'],
  djvu: ['djvu', 'djv'],
  image: ['jpg', 'jpeg', 'png', 'bmp', 'webp', 'gif', 'avif', 'tif', 'tiff', 'heic', 'heif'],
  calibre: ['kfx', 'lit', 'lrf', 'pml', 'pmlz', 'rb', 'snb', 'chm', 'cbc'],
} as const
export type Format = keyof typeof formats
export const supportedExtensions = Object.values(formats).flat()
export function extensionOf(name: string) {
  const lower = name.toLowerCase()
  if (lower.endsWith('.fb2.zip')) return 'fb2.zip'
  return lower.includes('.') ? lower.split('.').at(-1)! : ''
}
export function identify(name: string): Format | undefined {
  const ext = extensionOf(name)
  return (Object.keys(formats) as Format[]).find((k) =>
    (formats[k] as readonly string[]).includes(ext),
  )
}
export function titleFromName(name: string) {
  return (
    name
      .slice(0, name.length - extensionOf(name).length - 1)
      .replace(/[_]+/g, ' ')
      .trim() || 'Untitled'
  )
}
export function sourceURL(id: string) {
  return '/books/' + id + '/content'
}
export function coverURL(book: Pick<Book, 'id' | 'cover'>) {
  return '/books/' + book.id + '/cover?v=' + book.cover
}

export interface Folder {
  id: string
  name: string
  color: FolderColor
}

// Page numbers start at 1. Reflowable books keep a text offset too, so a change
// in size, layout, theme or sidebar width can preserve the passage on screen.
export interface Location {
  page: number
  offset?: number
}
export interface Position extends Location {
  pages: number
  chapter: string
  fraction: number
  scroll?: number
}
export type Box = { x: number; y: number; w: number; h: number; page?: number }
export type TextSpan = { start: number; end: number }
// A reply or copied picture can depend on several sources. Keep only the
// farthest printed page and text position when saving it in another note.
export type SourceEnd = { endPage?: number; endOffset?: number }
export interface Clip extends Location, SourceEnd {
  // A reference can pair a picture with Markdown from other pages.
  imageSource?: SourceEnd
  /** Exact text deliberately selected in the reader, without surrounding context. */
  selectedText?: boolean
  markId?: string
  citations?: Citation[]
  document?: { kind: 'pdf' | 'text'; pages: number; hash?: string; bytes?: Uint8Array }
  pinned?: boolean
  query?: string
  match?: TextSpan
  kind: 'text' | 'page' | 'image' | 'area' | 'file' | 'reply'
  /** Local anchor in a Codex reply. Like a file, a reply has no book page. */
  reply?: { id: string; start: number; math?: TextSpan[] }
  label: string
  text: string
  span?: TextSpan
  boxes?: Box[]
  image?: string
  chapter?: string
}
export function isBookClip(clip: Clip) {
  return clip.kind !== 'file' && clip.kind !== 'reply'
}
export function isSelectedText(clip: Clip) {
  return (
    clip.selectedText === true &&
    clip.kind === 'text' &&
    !clip.image &&
    !clip.query &&
    !clip.match &&
    !!clip.text.trim() &&
    (!!clip.span || !!clip.boxes?.length)
  )
}
export interface Mark extends Location, SourceEnd {
  id: string
  bookId: string
  type: 'highlight' | 'bookmark' | 'clip' | 'note'
  color: HighlightColor
  quote: string
  note: string
  canvas?: CanvasNote
  answerId?: string
  // The original reply stays linked even if later Markdown is removed.
  answerSource?: SourceEnd
  // Only the artwork saved with the answer inherits the reply's citations.
  answerCanvasKey?: string | null
  textSource?: SourceEnd & { prefixes?: (SourceEnd & { length: number })[] }
  citations?: Citation[]
  question?: string
  chapter: string
  span?: TextSpan
  boxes?: Box[]
  image?: string
  created: number
}
export interface FileInfo {
  id: string
  // The shelf ID is stable across edits. Older imports used their hash as ID.
  contentHash?: string
  name: string
  format: Format
  size: number
  contentSize?: number
  packed?: boolean
  extension: string
}
export type FixedZoom = 'width' | number
export interface DocumentView {
  zoom: FixedZoom
  rotations: Record<number, number>
  trimMargins?: boolean
  /** Fraction of the horizontal scroll range to keep fixed across page turns. */
  horizontalLock?: number
}
export const navigationTabs = ['contents', 'bookmarks', 'notes'] as const
export type NavigationTab = (typeof navigationTabs)[number]
export type TabletTools = { pen: Ink; highlighter: Ink; touch: boolean; widths?: ToolWidths }
export interface Book extends FileInfo {
  editId?: string
  previousFile?: Pick<FileInfo, 'format' | 'size' | 'contentSize' | 'packed' | 'contentHash'> & {
    editId?: string
  }
  chatOpen?: boolean
  chatId?: string
  preventSpoilers?: boolean
  navigation?: { tab: NavigationTab; open: boolean }
  canvasWidths?: ToolWidths
  tabletTools?: TabletTools
  document?: DocumentView
  reader?: ReaderSettings | null
  title: string
  author: string
  folder: string | null
  cover: number
  added: number
  opened: number
  favorite: boolean
  finished: boolean
  position?: Position
  starter?: string
}
export type Meta = { title: string; author: string; cover?: string }
export interface Library {
  books: Book[]
  folders: Folder[]
  settings: Settings
}

export type LibraryAction =
  | { type: 'settings'; settings: Partial<Settings> }
  | { type: 'add'; book: Book }
  | { type: 'remove'; ids: string[] }
  | { type: 'folder'; folder: Folder }
  | { type: 'deleteFolder'; id: string }
  | { type: 'orderFolders'; ids: string[] }
  | { type: 'move'; ids: string[]; folder: string | null }
  | { type: 'reorder'; ids: string[] }
  | {
      type: 'edit'
      ids: string[]
      changes: Partial<
        Pick<
          Book,
          | 'title'
          | 'author'
          | 'favorite'
          | 'finished'
          | 'position'
          | 'opened'
          | 'cover'
          | 'document'
          | 'reader'
          | 'chatOpen'
          | 'chatId'
          | 'preventSpoilers'
          | 'navigation'
          | 'canvasWidths'
          | 'tabletTools'
        >
      >
    }

export interface Model {
  id: string
  name: string
  default: boolean
  efforts: string[]
  defaultEffort: string
  speeds: Array<{ id: string; name: string; description: string }>
  images: boolean
}
export type CodexStatus = { models: Model[]; connected: boolean; problem?: string }
export interface Citation extends Location, SourceEnd {
  label?: string
  span?: TextSpan
  boxes?: Box[]
  query?: string
}
export type BookLookup = {
  kind: 'search' | 'visual' | 'text' | 'contents'
  query?: string
  locations: Citation[]
}
export type ChatDraft = { text: string; sharePage: boolean; options?: ChatOptions }
export type ReferenceFolder = { remembered?: boolean; id: string; name: string; chatId: string }
// A session capability, issued in the main process. Never persist it in history.
export type FullAccess = { id: string; chatId: string; full: true }
export type ReferenceSource = { name: string; pages: number[]; attachment?: number }
export type ReferenceAction =
  | { name: 'read_reference'; first: number; last: number }
  | { name: 'search_reference'; query: string; first: number }
  | { name: 'view_reference'; page: number }
export type ReferenceTool = {
  name: 'reference'
  folderId: string
  file: { name: string; bytes: Uint8Array }
  action: ReferenceAction
}
export type ChatVisual = { title: string; html: string; height: number }
export type VisualLayout = { width: number; fontSize: number; dark: boolean }
export const visualHeight = (height: number) => clamp(height, 40, 1600)
export type Message = {
  id: string
  bookId: string
  chatId: string
  role: 'assistant' | 'user'
  text: string
  visuals?: ChatVisual[]
  clips?: Clip[]
  readAt?: Location
  citations?: Citation[]
  lookups?: BookLookup[]
  referenceSources?: ReferenceSource[]
  revisionId?: string
  bookEditId?: string
  noteIds?: string[]
  contextSource?: SourceEnd
  noteChoices?: Record<string, string>
  time: number
  model?: string
  interrupted?: boolean
}
export interface Chat {
  id: string
  bookId: string
  title: string
  updated: number
}
export interface Ask {
  id: string
  bookId: string
  options: ChatOptions
  question: string
  visualLayout?: VisualLayout
  clips: Clip[]
  current: Position
  lastVisible?: number
  history: (Pick<Message, 'role' | 'text'> & { saved?: string[] })[]
  contents: string
  preventSpoilers: boolean
  allowBookSearch: boolean
  folder?: Pick<ReferenceFolder, 'id' | 'chatId'>
  fullAccess?: FullAccess
  notes?: Array<Pick<Mark, 'page' | 'quote' | 'note'> & { canvas?: string; selected?: boolean }>
}
export type BookTool =
  | { name: 'read_pages'; first: number; last?: number }
  | { name: 'search_book'; query: string }
  | { name: 'view_page'; page: number; area?: Box }
  | { name: 'book_contents' }
export type NoteFilter = { page?: number; query?: string; exact?: boolean; color?: HighlightColor }
export type NoteLookup =
  | ({ name: 'list_notes'; accessId: string; offset: number } & NoteFilter)
  | {
      name: 'read_note'
      accessId: string
      note: number
      offset: number
      item?: number
      clipping?: boolean
    }
// Desktop-only context for a Codex save. Reflowed pages use the turn's frozen offsets.
export type NoteCall = {
  id: string
  canvasKey?: string
  filter?: NoteFilter & { start?: number; end?: number; last: number; boundary?: number }
}

// Flatten repeated lookups and citations. A saved summary of another answer
// must keep its source limits without copying entire chains of page boxes.
type Source = Citation & Pick<Mark, 'citations' | 'answerSource' | 'textSource' | 'canvas'>
export function sourceEnd(sources: Partial<Source>[]): SourceEnd {
  let endPage = 0
  let endOffset = 0
  const include = (c: Partial<Source>) => {
    endPage = Math.max(
      endPage,
      c.endPage ?? 0,
      c.answerSource?.endPage ?? 0,
      c.textSource?.endPage ?? 0,
      c.canvas?.source?.endPage ?? 0,
      c.offset === undefined ? (c.page ?? 0) : 0,
    )
    for (const box of c.boxes ?? []) endPage = Math.max(endPage, box.page ?? c.page ?? 0)
    endOffset = Math.max(
      endOffset,
      c.endOffset ?? 0,
      c.answerSource?.endOffset ?? 0,
      c.textSource?.endOffset ?? 0,
      c.canvas?.source?.endOffset ?? 0,
      c.span?.end ?? 0,
      (c.offset ?? -1) + 1,
    )
  }
  for (const source of sources) {
    include(source)
    source.citations?.forEach(include)
  }
  return { endPage: endPage || undefined, endOffset: endOffset || undefined }
}

// Drawing on a mark uses its original clipping. An attached preview can
// instead include the entire drawing and its own sources.
export function pictureSource(input: Mark | Clip) {
  if ('kind' in input) return input.imageSource ?? sourceEnd([input])
  const { page, offset, endPage, endOffset, span, boxes } = input
  return sourceEnd([{ page, offset, endPage, endOffset, span, boxes }])
}

export function answerDrawingSource(mark: Mark) {
  if (
    !mark.answerId ||
    (mark.answerCanvasKey !== undefined && mark.answerCanvasKey !== mark.canvas?.key)
  )
    return
  return sourceEnd([{ answerSource: mark.answerSource, citations: mark.citations }])
}

// A reply can be saved as a new note or written directly into an existing one.
export function replySource(
  clips: Clip[] = [],
  {
    contextSource,
    lookups = [],
    citations = [],
  }: Pick<Message, 'contextSource' | 'lookups' | 'citations'>,
) {
  return sourceEnd([
    ...clips,
    contextSource ?? {},
    ...citations,
    ...lookups.flatMap((entry) => entry.locations),
  ])
}

export function extendsPastLimit(
  clip: Source,
  last: number,
  boundary: () => number | undefined,
  later: (location: Location) => boolean,
  preventSpoilers = true,
) {
  // An edit or Undo can shorten the book. Its old sources may extend beyond
  // the current edition even though the note is still anchored on this page.
  if (!preventSpoilers) {
    const { page, offset, span, boxes } = clip
    return sourcePastLimit(sourceEnd([{ page, offset, span, boxes }]), last, boundary)
  }
  if (clip.citations?.some(later)) return true
  return sourcePastLimit(sourceEnd([clip]), last, boundary)
}

export function sourcePastLimit(
  { endPage, endOffset }: SourceEnd,
  last: number,
  boundary: () => number | undefined,
) {
  if (endPage && endPage > last) return true
  if (!endOffset) return false
  const limit = boundary()
  return limit !== undefined && endOffset > limit
}

// Inspection includes the measured text box for placement. Only the origin
// is stable across fonts and available when searching the stored vectors.
const labelOrigins = (text: string) =>
  text.replace(/((?:^|\btext )\[-?\d+,-?\d+),\d+,\d+\]/g, '$1]')

// Use the same candidate test for the initial list and concurrent saves.
// A truncated summary alone cannot establish either a match or a miss.
export function noteMatch(
  mark: Mark,
  filter: NoteFilter,
  page: number,
  items = mark.canvas?.items,
) {
  if (mark.type === 'bookmark' || (!mark.note && !mark.canvas)) return
  if (filter.page && filter.page !== page) return
  if (filter.color && filter.color !== mark.color) return
  const query = filter.query?.toLowerCase()
  const c = mark.canvas
  if (filter.exact)
    return mark.note.trim().toLowerCase() === query ? { byCanvas: false } : undefined
  if (!query) return { byCanvas: !!c }
  const matches = (text?: string) => text?.toLowerCase().includes(query)
  const byText = [mark.chapter, mark.quote, mark.question, mark.note].some(matches)
  if (!c) return byText ? { byCanvas: false } : undefined
  const expand =
    c.label.length === 2000 || ((filter.page || matches(c.label)) && c.description.length === 12000)
  if (expand && !items) return 'expand' as const
  const full = expand && items ? describeCanvas(items) : undefined
  const itemQuery = labelOrigins(query)
  const matchesItem = (text: string) => {
    const stable = labelOrigins(text.toLowerCase())
    return stable.includes(query) || (itemQuery !== query && stable.includes(itemQuery))
  }
  // A phrase like “blue” can match both the note and a stroke being erased.
  const byCanvas = !!(
    matches(c.label) ||
    matches(full?.label) ||
    (filter.page && matchesItem(full?.description ?? c.description))
  )
  if (!byText && !byCanvas) return
  const matchingItems: number[] = []
  if (full) {
    for (const [i, part] of full.parts.entries()) {
      if (matchesItem(part)) matchingItems.push(i + 1)
      if (matchingItems.length === 10) break
    }
  }
  return { byCanvas, matchingItems: matchingItems.length ? matchingItems : undefined }
}
export type WritingTool =
  | {
      name: 'add_note'
      accessId: string
      page: number
      text?: string
      reference?: number
      referenceImage?: string
      quote?: string
      area?: Box
      occurrence?: number
      color?: HighlightColor
      note?: number
      append?: string
      find?: string
      keepAnchor?: boolean
      canvas?: CanvasEdit[]
    }
  | { name: 'save_book_revision'; accessId: string; info: FileInfo }
  | { name: 'save_book_in_place'; accessId: string; info: FileInfo }
export type ToolRequest = {
  requestId: string
  bookId: string
  callId: string
  tool:
    | BookTool
    | NoteLookup
    | ReferenceTool
    | WritingTool
    | { name: 'attachment'; reference: number; action: ReferenceAction }
}
export type ToolResult = { text: string; image?: string; error?: boolean }
export type ChatEvent =
  | { id: string; type: 'delta'; text: string }
  | { id: string; type: 'status'; text: string }
  | { id: string; type: 'visual'; visual: ChatVisual }
  | { id: string; type: 'result'; text: string }
  | { id: string; type: 'error'; text: string }
  | { id: string; type: 'stopped' }
export type ImportResult = {
  info?: FileInfo
  pendingId?: string
  duplicate?: Book
  error?: string
  name: string
}
export type OCRLine = { text: string; box: Box; rotation?: number }
export const folderColors: FolderColor[] = [
  'clay',
  'sage',
  'ocean',
  'violet',
  'gold',
  'rose',
  'slate',
]
export const highlightColors: HighlightColor[] = ['yellow', 'mint', 'blue', 'rose', 'purple']
export const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value))
export const clean = (s: string) =>
  s
    .replace(/[\u200b\u00ad\u2060]/g, '')
    .replace(/\s+/gu, ' ')
    .trim()
export const errorMessage = (e: unknown) =>
  e instanceof Error
    ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    : String(e)
