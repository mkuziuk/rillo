import { useMemo, useState } from 'react'
import { ChevronDown, Plus, Search } from 'lucide-react'
import { clean, type ChatVisual, type Mark } from '../../shared/model'
import { noteKind, pageSize, sameClipping } from '../../shared/tablet'
import { CanvasList } from '../canvas/CanvasList'
import { CanvasPreview } from '../canvas/CanvasPreview'
import { MarkdownView } from '../components/MarkdownView'
import { Pop } from '../components/UI'
import { matchesNote } from '../reader/marks'

export type VisualTargets = {
  page: number
  notes: Mark[]
  selection?: { caption: string; take: () => string | Mark }
  pageFor: (mark: Mark) => number
  add: (reply: string, visual: ChatVisual, mark?: Mark) => void
}

type Destination = { key: string; caption: string; draft?: Mark }

function noteLabel(label: string) {
  if (label.includes('$') || label.includes('\\(') || label.includes('\\['))
    return <MarkdownView preview text={label} />
  return label
}

// Keep the passage after focus leaves the book. Resolve saved notes by ID
// so a second figure uses the latest drawing on those exact words.
function takeSelection({ selection, notes }: VisualTargets): Destination | undefined {
  if (!selection) return
  const { caption, take } = selection
  const mark = take()
  if (typeof mark === 'string') return { key: mark, caption }
  const saved = notes.find(
    (m) => (mark.span ? m.offset === mark.offset : m.page === mark.page) && sameClipping(m, mark),
  )
  return saved ? { key: saved.id, caption } : { key: mark.id, caption, draft: mark }
}

function Destinations({
  targets: { notes, page, pageFor },
  selection,
  choose,
}: {
  targets: VisualTargets
  selection?: Destination
  choose: (mark?: Mark) => void
}) {
  const [offset, setOffset] = useState(0)
  const [query, setQuery] = useState('')
  const all = useMemo(() => {
    if (!selection) return notes
    const selected = selection.draft ?? notes.find((m) => m.id === selection.key)
    return selected ? [selected, ...notes.filter((m) => m.id !== selected.id)] : notes
  }, [selection, notes])
  const needle = clean(query).toLocaleLowerCase()
  const choices = useMemo(() => {
    if (!needle) return all
    // Resolving an EPUB page can force layout of a distant chapter.
    const byPage = /^(?:page )?\d+$/.test(needle)
    return all.filter((m) => matchesNote(m, byPage ? pageFor(m) : undefined, needle))
  }, [all, needle, pageFor])
  const search =
    all.length > pageSize || query ? (
      <label>
        <Search size={15} />
        <input
          type="search"
          placeholder="Search notes and highlights"
          aria-label="Search notes and highlights"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setOffset(0)
          }}
        />
      </label>
    ) : undefined
  const visible = choices.slice(offset, offset + pageSize)
  return (
    <CanvasList
      search={search}
      selection={selection}
      renderLabel={noteLabel}
      renderPreview={(key) => {
        const mark = visible.find((m) => m.id === key)
        return mark?.canvas ? <CanvasPreview mark={mark} alt="" /> : undefined
      }}
      list={{
        blank: { key: '', page },
        offset,
        more: offset + pageSize < choices.length,
        choices: visible.map((mark) => ({
          key: mark.id,
          page: pageFor(mark),
          kind: noteKind(mark),
          label: clean(
            (mark.canvas?.label || mark.question || mark.note || mark.quote).slice(0, 120),
          ),
          preview: mark.image,
          active: false,
        })),
      }}
      load={setOffset}
      choose={(key) => {
        if (!key) return choose()
        const mark = choices.find((m) => m.id === key)
        if (mark) choose(mark)
      }}
    />
  )
}

export function AddToCanvas({
  targets,
  reply,
  visual,
  close,
}: {
  targets: VisualTargets
  reply: string
  visual: ChatVisual
  close: () => void
}) {
  const [open, setOpen] = useState<{ selection?: Destination }>()
  const picker = !!open || !!targets.selection || targets.notes.length > 0
  function choose(mark?: Mark) {
    setOpen(undefined)
    close()
    targets.add(reply, visual, mark)
  }
  const button = (
    <button
      type="button"
      className="text-btn add-visual"
      aria-description={'Add ' + visual.title + ' to a canvas note'}
      onClick={picker ? undefined : () => choose()}
    >
      <Plus size={15} /> Add to canvas
      {picker && <ChevronDown size={13} />}
    </button>
  )
  if (!picker) return button
  return (
    <Pop
      label="Choose a canvas"
      className="desktop-picker visual-picker"
      align="start"
      autofocus
      open={!!open}
      onOpenChange={(value) => setOpen(value ? { selection: takeSelection(targets) } : undefined)}
      trigger={button}
    >
      {open && <Destinations targets={targets} selection={open.selection} choose={choose} />}
    </Pop>
  )
}
