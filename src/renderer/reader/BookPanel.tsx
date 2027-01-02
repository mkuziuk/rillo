import { shortcutLabel } from '../platform'
import {
  memo,
  useDeferredValue,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  Bookmark,
  BookOpen,
  ChevronRight,
  Download,
  FileText,
  Highlighter,
  Images,
  LibraryBig,
  NotebookPen,
  Pencil,
  PenTool,
  ScanText,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import type { ReactNode, RefObject } from 'react'
import {
  Busy,
  cx,
  Divider,
  IconButton,
  Menu,
  MenuItem,
  Segment,
  useCurrent,
  useOptionsMenu,
} from '../components/UI'
import { useApp } from '../state'
import { Cover } from '../library/Cover'
import { fixedImage } from '../books/media'
import type { BookSource } from '../books/types'
import { clean } from '../../shared/model'
import type { Book, Clip, Location, Mark, NavigationTab } from '../../shared/model'
import type { Hit, ReadingState, ViewPort } from './viewer'
import { bookPageLimits } from './viewer'
import type { FindState } from './Find'
import type { ScanJob } from './useRecognition'
import type { Annotations } from './Annotations'
import { markClip, matchesNote } from './marks'
import type { NoteMode, NotePreview } from './NoteEditor'
import { exportMarkdown } from '../notes'
import './panel.css'

export type Panel = NavigationTab | 'search'
type Props = {
  header: ReactNode
  menu: ReactNode
  divider: ReactNode
  hidden: boolean
  book: Book
  source: BookSource
  thumbnails: Map<string, string>
  rotations: Record<number, number>
  reading: ReadingState
  port: ViewPort
  scan: ScanJob
  annotations: Annotations
  preview?: typeof NotePreview
  sharedId?: string
  tab: Panel
  lastTab: NavigationTab
  change: (tab: Panel) => void
  close: () => void
  go: (location: Location, hit?: Hit, query?: string) => void
  ask: (clip: Clip) => void
  edit: (mark: Mark, mode?: NoteMode) => void
  addNote: (mode?: NoteMode) => void
  zoom: (clip: Clip) => void
  find: FindState
  pick: (index: number) => void
}

function Blank({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="nav-blank">
      {icon}
      <strong>{label}</strong>
      <p>{children}</p>
    </div>
  )
}
function ScanControl({ job }: { job: ScanJob }) {
  const { progress, active, stopping } = job
  if (active)
    return (
      <div className="scan-control" role="status">
        <Busy size={15} />
        <div className="grow">
          <strong>
            {stopping
              ? 'Stopping after this page…'
              : progress
                ? 'Checking page ' + progress.page + ' of ' + progress.total
                : 'Checking for scans…'}
          </strong>
          <p>Text is saved on this device.</p>
        </div>
        <button className="text-btn" disabled={stopping} onClick={job.stop}>
          Stop
        </button>
      </div>
    )
  if (progress)
    return (
      <div className="scan-control" role="status">
        <ScanText size={17} />
        <div className="grow">
          <strong>All pages checked</strong>
          <p>
            {progress.found
              ? progress.found +
                ' scanned ' +
                (progress.found === 1 ? 'page is' : 'pages are') +
                ' now searchable.'
              : 'No new text found.'}
          </p>
        </div>
      </div>
    )
  return (
    <button className="scan-control scan-action" onClick={job.start}>
      <ScanText size={17} />
      <div className="grow">
        <strong>Recognize scanned pages</strong>
        <p>Make scans searchable offline.</p>
      </div>
      <ChevronRight size={14} />
    </button>
  )
}
function SearchResults({
  find,
  pick,
  port,
  scan,
  reading,
  ask,
}: Pick<Props, 'find' | 'pick' | 'port' | 'scan' | 'reading' | 'ask'>) {
  const { hits: results, query, busy, index } = find
  const { opened, error, alert } = useApp()
  const { preventSpoilers, limit } = bookPageLimits(opened, reading)
  const attach = async (hit: Hit) => {
    try {
      const clip = await port.passage(hit, limit)
      if (clip) ask(clip)
      else
        alert({
          message: preventSpoilers
            ? 'Avoid spoilers is on. Open the passage before attaching it.'
            : 'This passage is no longer available. Try searching again.',
          error: true,
        })
    } catch (e) {
      error(e)
    }
  }
  const active = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    active.current?.scrollIntoView({ block: 'center', inline: 'nearest' })
  }, [index, results.length])
  if (!clean(query))
    return (
      <Blank icon={<Search size={25} />} label="Search this book">
        Find a word or phrase anywhere in the text.
      </Blank>
    )
  if (!busy && !results.length)
    return (
      <Blank icon={<Search size={25} />} label="No results">
        {scan.active
          ? 'Checking scanned pages for more matches.'
          : port.recognizeAll && !scan.progress
            ? 'Try a shorter phrase. Scanned pages may need text recognition.'
            : 'Try a shorter word or a different phrase.'}
      </Blank>
    )
  return (
    <div className="search-results">
      <div className="panel-section-label">
        {busy && <Busy size={12} />}
        {results.length >= 200 ? 'First 200' : results.length}{' '}
        {results.length === 1 ? 'match' : 'matches'}
      </div>
      {results.map((hit, i) => (
        <div key={i} className="search-match">
          <button
            className={cx('search-hit', index === i && 'current')}
            ref={index === i ? active : null}
            onClick={() => pick(i)}
          >
            <span className="hit-label">Page {hit.page}</span>
            <span>
              {hit.before && '…' + hit.before}
              <mark>{hit.match}</mark>
              {hit.after && hit.after + '…'}
            </span>
          </button>
          <button
            type="button"
            className="ask-match text-btn"
            aria-label={'Ask Codex about match ' + (i + 1)}
            title="Attach this passage without leaving your page"
            onClick={() => void attach(hit)}
          >
            <Sparkles size={12} /> Ask Codex
          </button>
        </div>
      ))}
    </div>
  )
}
function Contents({
  source,
  port,
  reading,
  rotations,
  thumbnails,
  go,
}: Pick<Props, 'source' | 'port' | 'reading' | 'rotations' | 'thumbnails' | 'go'>) {
  // An in-place PDF edit can replace the source before its first position report.
  const chapters = source.kind === 'fixed' ? source.chapters : reading.chapters
  const pages = source.kind === 'fixed' ? source.pages : reading.position.pages
  const [grid, setGrid] = useState(source.kind === 'fixed' && !chapters.length)
  const list = useRef<HTMLDivElement>(null)
  const { page } = reading.position
  const current = grid ? page - 1 : chapters.findLastIndex((c) => c.page <= page)
  const navigate = useCurrent(go)
  // Keep the list intact on page turns. Only its current indicator moves.
  const buttons = useMemo(
    () => (
      <div ref={list} className={grid ? 'page-thumbnails' : 'panel-contents'}>
        {grid
          ? Array.from({ length: pages }, (_, i) => {
              const page = i + 1
              return (
                <button
                  key={page}
                  className="thumbnail"
                  aria-label={'Page ' + page}
                  onClick={() => navigate.current({ page })}
                >
                  <span key={rotations[page] ?? 0} data-page={page} />
                  {page}
                </button>
              )
            })
          : chapters.map((chapter, i) => (
              <button
                key={i}
                className="chapter-row"
                style={{ paddingLeft: 12 + Math.min(4, chapter.depth) * 13 }}
                onClick={() => navigate.current(chapter)}
              >
                {chapter.label}
                <span>{chapter.page}</span>
              </button>
            ))}
      </div>
    ),
    [grid, chapters, pages, rotations, navigate],
  )
  useEffect(() => {
    if (!grid || !list.current || source.kind !== 'fixed') return
    const controller = new AbortController()
    const { signal } = controller
    const edge = 208
    const show = async (slot: Element) => {
      const page = Number(slot.getAttribute('data-page'))
      const rotation = rotations[page] ?? 0
      const key = page + '/' + rotation
      let src = thumbnails.get(key)
      if (!src) {
        src =
          (!rotation && port.cachedThumbnail?.(source, page, edge)) ||
          (await fixedImage(source, page, edge, rotation, { signal }).catch(() => undefined))
        if (!src || signal.aborted) return
        if (thumbnails.size >= 48) thumbnails.delete(thumbnails.keys().next().value!)
        thumbnails.set(key, src)
      }
      const image = new Image()
      image.alt = ''
      image.src = src
      slot.replaceChildren(image)
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (signal.aborted) return
        const visible = entries.filter((entry) => entry.isIntersecting)
        const middle = innerHeight / 2
        const distance = ({ boundingClientRect: rect }: IntersectionObserverEntry) =>
          Math.abs(rect.top + rect.height / 2 - middle)
        for (const { target } of visible.sort((a, b) => distance(a) - distance(b))) {
          observer.unobserve(target)
          void show(target)
        }
      },
      { rootMargin: '60px' },
    )
    const active = list.current.querySelector('.current span')
    for (const slot of list.current.querySelectorAll('span:empty'))
      if (slot === active) void show(slot)
      else observer.observe(slot)
    return () => {
      controller.abort()
      observer.disconnect()
    }
  }, [source, grid, pages, rotations, port, thumbnails])
  useLayoutEffect(() => {
    const target = list.current?.children[current]
    if (!target) return
    target.classList.add('current')
    target.setAttribute('aria-current', grid ? 'page' : 'location')
    const body = list.current!.parentElement!
    let width = 0
    let height = 0
    const reveal = () => {
      // A shared sidebar can resize while Codex is visible. Ignore the
      // hidden list and preserve manual scrolling across same-size switches.
      if (!body.clientHeight || (width === body.clientWidth && height === body.clientHeight)) return
      width = body.clientWidth
      height = body.clientHeight
      // Keep the grid still when clicking a nearby page. For a distant jump,
      // start on a whole row so the header doesn't cut through a thumbnail.
      if (grid) {
        const viewport = body.getBoundingClientRect()
        const row = target.getBoundingClientRect()
        if (row.top >= viewport.top && row.bottom <= viewport.bottom) return
        const gridStyle = getComputedStyle(target.parentElement!)
        const columns = gridStyle.gridTemplateColumns.split(' ').length
        const above = Math.floor(height / (row.height + parseFloat(gridStyle.rowGap)) / 2)
        const first = Math.max(0, current - above * columns)
        target.parentElement!.children[first]?.scrollIntoView({ block: 'start' })
      } else {
        // Keep two preceding headings in view when they fit.
        target.previousElementSibling?.previousElementSibling?.scrollIntoView({ block: 'start' })
      }
      target.scrollIntoView({ block: 'nearest' })
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(body)
    return () => {
      observer.disconnect()
      target.classList.remove('current')
      target.removeAttribute('aria-current')
    }
  }, [grid, current, source])
  return (
    <>
      {source.kind === 'fixed' && !!chapters.length && (
        <button className="nav-mode" onClick={() => setGrid(!grid)}>
          {grid ? <LibraryBig size={15} /> : <Images size={15} />}
          {grid ? 'Chapters' : 'Page thumbnails'}
          <ChevronRight size={14} />
        </button>
      )}
      {grid || chapters.length ? (
        buttons
      ) : (
        <div className="no-contents">
          <Blank icon={<BookOpen size={24} />} label="No chapter list">
            This edition has no table of contents.
          </Blank>
          <button className="chapter-row" onClick={() => go(port.locationFor(1))}>
            Beginning<span>1</span>
          </button>
          <button className="chapter-row" onClick={() => go(port.locationFor(pages))}>
            End<span>{pages}</span>
          </button>
        </div>
      )}
    </>
  )
}

type NoteEntry = { mark: Mark; page: number }

const SavedItem = memo(function SavedItem({
  mark,
  page,
  locked,
  preview: Preview,
  actions,
}: NoteEntry & {
  locked: boolean
  preview?: typeof NotePreview
  actions: RefObject<Props>
}) {
  const bookmark = mark.type === 'bookmark'
  const hasNote = mark.note || mark.canvas
  const kind = bookmark ? 'bookmark' : mark.image ? 'clipping' : hasNote ? 'note' : 'highlight'
  const read = () => actions.current.edit(mark, 'read')
  const menu = useOptionsMenu('Annotation options', 15)
  return (
    <div className="saved-item">
      <button className="saved-main" onClick={() => actions.current.go(mark)}>
        <span className="mark-page">
          {bookmark && <Bookmark size={14} fill="currentColor" />}
          {mark.answerId && <Sparkles size={14} className="accent" />}Page {page}
          {mark.chapter && <span className="ellipsis"> · {mark.chapter}</span>}
        </span>
        {mark.question && <strong className="answer-question">{mark.question}</strong>}
        {mark.image
          ? !mark.canvas && <img src={mark.image} alt="Saved clipping" />
          : mark.quote && (
              <blockquote style={{ borderColor: 'var(--mark-' + mark.color + ')' }}>
                {mark.quote}
              </blockquote>
            )}
      </button>
      {Preview && hasNote && (
        <Preview className="saved-note" mark={mark} page={page} onRead={read} />
      )}
      {!menu.open ? (
        menu.trigger
      ) : (
        <Menu {...menu}>
          {!bookmark && (
            <>
              <MenuItem
                icon={<Sparkles size={15} />}
                onClick={() => actions.current.ask(markClip(mark, page))}
              >
                Ask Codex
              </MenuItem>
              {hasNote && (
                <MenuItem icon={<BookOpen size={15} />} onClick={read}>
                  Read note
                </MenuItem>
              )}
              <MenuItem
                icon={hasNote ? <Pencil size={15} /> : <NotebookPen size={15} />}
                onClick={() => actions.current.edit(mark)}
              >
                {hasNote ? 'Edit note' : 'Add note'}
              </MenuItem>
              {mark.image && (
                <MenuItem
                  icon={<FileText size={15} />}
                  onClick={() =>
                    actions.current.zoom(markClip({ ...mark, canvas: undefined }, page))
                  }
                >
                  View clipping
                </MenuItem>
              )}
              <Divider />
            </>
          )}
          <MenuItem
            danger
            disabled={locked}
            icon={<Trash2 size={15} />}
            onClick={() => void actions.current.annotations.remove(mark)}
          >
            Remove {kind}
          </MenuItem>
        </Menu>
      )}
    </div>
  )
})

function Notes(props: Props & { filter: string; results: RefObject<NoteEntry[] | null> }) {
  const { preview, tab, annotations, sharedId, port, book, filter, addNote, reading } = props
  const actions = useCurrent(props)
  const bookmarks = tab === 'bookmarks'
  const { alert, error } = useApp()
  const items = useMemo(
    () =>
      annotations.marks
        .filter((m) => (m.type === 'bookmark') === bookmarks)
        .map((mark) => ({ mark, page: port.pageFor(mark) }))
        .sort((a, b) => a.page - b.page || (a.mark.offset ?? 0) - (b.mark.offset ?? 0)),
    [annotations.marks, bookmarks, port, reading.chapters],
  )
  const [color, setColor] = useState('')
  const colors = Array.from(new Set(items.map((i) => i.mark.color)))
  const selectedColor = colors.length > 1 && colors.some((c) => c === color) ? color : ''
  const needle = clean(filter).toLocaleLowerCase()
  const shown = items.filter(
    ({ mark, page }) =>
      (!selectedColor || mark.color === selectedColor) &&
      (!needle || matchesNote(mark, page, needle)),
  )
  // Enter and Shift+Enter should reach the first and last matches even while
  // React is still rendering the rows below the first screen.
  useImperativeHandle(props.results, () => shown)
  const fullList = useDeferredValue(bookmarks || !!preview, bookmarks)
  async function save() {
    const body = exportMarkdown(
      book,
      shown.map((i) => i.mark),
      (m) => port.pageFor(m),
    )
    try {
      if (await window.rillo.exportNotes(book.id, body)) alert('Notes exported')
    } catch (e) {
      error(e)
    }
  }
  if (!items.length)
    return bookmarks ? (
      <Blank icon={<Bookmark size={26} />} label="No bookmarks yet">
        Click the bookmark above a page or press {shortcutLabel('⌘ D')} to save your place.
      </Blank>
    ) : (
      <>
        <Blank icon={<Highlighter size={26} />} label="No notes yet">
          Select text to highlight it, save an image with Select area, or write a note for this
          page.
        </Blank>
        <button className="text-btn add-page-note" onClick={() => addNote()}>
          <NotebookPen size={15} />
          Add page note
        </button>
        <button className="text-btn add-page-note" onClick={() => addNote('canvas')}>
          <PenTool size={15} />
          Add canvas note
        </button>
      </>
    )
  return (
    <>
      <div className="marks-header">
        {!bookmarks && colors.length > 1 && (
          <div className="row">
            <button
              className={cx('color-filter', !selectedColor && 'selected')}
              onClick={() => setColor('')}
            >
              All
            </button>
            {colors.map((c) => (
              <button
                className={cx('color-filter', selectedColor === c && 'selected')}
                aria-label={'Show ' + c + ' highlights'}
                key={c}
                style={{ background: 'var(--mark-' + c + ')' }}
                onClick={() => setColor(c === color ? '' : c)}
              />
            ))}
          </div>
        )}
        <span className="grow" />
        {!bookmarks && (
          <>
            <IconButton className="small" label="Add canvas note" onClick={() => addNote('canvas')}>
              <PenTool size={15} />
            </IconButton>
            <IconButton
              className="small"
              label="Add page note"
              shortcut="⌘N"
              onClick={() => addNote()}
            >
              <NotebookPen size={15} />
            </IconButton>
          </>
        )}
        <button className="export-notes" disabled={!shown.length} onClick={() => void save()}>
          <Download size={14} />
          Export
        </button>
      </div>
      {!shown.length && (
        <Blank icon={<Search size={24} />} label="No matching notes">
          Try a different word or color.
        </Blank>
      )}
      {(fullList ? shown : shown.slice(0, 8)).map(({ mark, page }) => (
        <SavedItem
          key={mark.id}
          mark={mark}
          page={page}
          locked={mark.id === sharedId}
          preview={preview}
          actions={actions}
        />
      ))}
    </>
  )
}

export function BookPanel(props: Props) {
  const {
    book,
    tab,
    close,
    change,
    find: { query, setQuery },
  } = props
  const field = useRef<HTMLInputElement>(null)
  const noteResults = useRef<NoteEntry[]>(null)
  const [noteFilter, setNoteFilter] = useState('')
  const notes = tab === 'notes'
  useEffect(() => {
    if (tab === 'search') {
      field.current?.focus()
      field.current?.select()
    }
  }, [tab])
  return (
    <>
      {!props.header && !props.hidden && (
        <div className="panel-dismiss" aria-hidden="true" onPointerDown={close} />
      )}
      <aside
        hidden={props.hidden}
        className="book-panel"
        aria-label="Book navigation"
        onKeyDown={(e) => {
          if (
            !['ArrowDown', 'ArrowUp'].includes(e.key) ||
            e.altKey ||
            e.metaKey ||
            e.ctrlKey ||
            e.shiftKey
          )
            return
          const targets = [
            ...e.currentTarget.querySelectorAll<HTMLButtonElement>(
              '.search-hit,.saved-main,.chapter-row,.thumbnail',
            ),
          ]
          const index = targets.findIndex((t) => t === e.target)
          if (!targets.length || (index === -1 && e.target !== field.current)) return
          e.preventDefault()
          e.stopPropagation()
          if (e.key === 'ArrowDown') targets[Math.min(index + 1, targets.length - 1)].focus()
          else if (index > 0) targets[index - 1].focus()
          else field.current?.focus()
        }}
      >
        {props.divider}
        {props.header}
        <div className="book-panel-head">
          {!props.header && !props.hidden && (
            <div className="panel-book">
              <Cover book={book} />
              <div className="grow">
                <strong title={book.title}>{book.title}</strong>
                <p className="ellipsis" title={book.author}>
                  {book.author || book.extension.toUpperCase()}
                </p>
              </div>
              {props.menu}
              <IconButton label="Close navigation" tip={false} className="small" onClick={close}>
                <X size={17} />
              </IconButton>
            </div>
          )}
          <label className="nav-search">
            <Search size={16} />
            <input
              ref={field}
              type="text"
              aria-label={notes ? 'Search notes' : 'Search in book'}
              placeholder={notes ? 'Search notes and highlights' : 'Search in book'}
              value={notes ? noteFilter : tab === 'search' ? query : ''}
              onFocus={() => {
                if (!notes) change('search')
              }}
              onChange={(e) => {
                if (notes) setNoteFilter(e.target.value)
                else setQuery(e.target.value)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  if (notes) {
                    const match = noteResults.current?.at(e.shiftKey ? -1 : 0)
                    if (match) props.go(match.mark)
                  } else if (tab === 'search')
                    props.pick(e.shiftKey ? props.find.hits.length - 1 : 0)
                }
                if (notes && noteFilter && e.key === 'Escape') {
                  e.preventDefault()
                  setNoteFilter('')
                }
              }}
            />
            {(tab === 'search' || (notes && noteFilter)) && (
              <IconButton
                className="small"
                label="Cancel search"
                tip={false}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  if (notes) {
                    setNoteFilter('')
                    field.current?.focus()
                    return
                  }
                  field.current?.blur()
                  setQuery('')
                  change(props.lastTab)
                }}
              >
                <X size={14} />
              </IconButton>
            )}
          </label>
          {tab !== 'search' && (
            <Segment<Panel>
              value={tab}
              label="Navigate book"
              options={[
                { label: 'Contents', value: 'contents' },
                { label: 'Bookmarks', value: 'bookmarks' },
                { label: 'Notes', value: 'notes' },
              ]}
              onChange={change}
            />
          )}
        </div>
        <div className="book-panel-body" key={tab}>
          {tab === 'search' ? (
            <SearchResults {...props} />
          ) : tab === 'contents' ? (
            <Contents key={book.editId} {...props} />
          ) : (
            <Notes {...props} filter={notes ? noteFilter : ''} results={noteResults} />
          )}
        </div>
        {tab === 'search' && props.port.recognizeAll && <ScanControl job={props.scan} />}
      </aside>
    </>
  )
}
