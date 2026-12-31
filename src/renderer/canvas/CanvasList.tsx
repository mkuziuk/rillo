import type { ReactNode } from 'react'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  File,
  Highlighter,
  NotebookPen,
  PenLine,
  Plus,
  Quote,
  Scan,
  Sparkles,
} from 'lucide-react'
import { pageSize, type CanvasList as Choices } from '../../shared/tablet'
import './canvas-list.css'

const icons = {
  Drawing: PenLine,
  'Saved answer': Sparkles,
  Clipping: Scan,
  'Passage note': Quote,
  Highlight: Highlighter,
  'Page note': NotebookPen,
  'Blank canvas': File,
}

export function CanvasList({
  list,
  search,
  selection,
  renderLabel,
  renderPreview,
  choose,
  load,
}: {
  list?: Choices
  search?: ReactNode
  selection?: { key: string; caption: string }
  renderLabel?: (label: string) => ReactNode
  renderPreview?: (key: string) => ReactNode
  choose: (key: string) => void
  load: (offset: number) => void
}) {
  if (!list)
    return (
      <div className="canvas-list-loading" role="status">
        Loading notes…
      </div>
    )
  const { choices, blank, offset, more } = list
  return (
    <div className="canvas-list">
      <div className="canvas-list-heading">
        {search ?? <strong>Notes</strong>}
        {(!!offset || more) && (
          <div>
            <button
              aria-label="Previous canvases"
              disabled={!offset}
              onClick={() => load(Math.max(0, offset - pageSize))}
            >
              <ChevronLeft size={17} />
            </button>
            <button
              aria-label="More canvases"
              disabled={!more}
              onClick={() => load(offset + pageSize)}
            >
              <ChevronRight size={17} />
            </button>
          </div>
        )}
      </div>
      {blank && (
        <button className="canvas-list-new" onClick={() => choose(blank.key)}>
          <Plus size={18} />
          New canvas on p. {blank.page}
        </button>
      )}
      <div className="canvas-choices" key={offset}>
        {search && !choices.length && <div className="canvas-list-loading">No matching notes</div>}
        {choices.map(({ key, page, kind, number, label, preview, active }) => {
          const Icon = icons[kind]
          const caption =
            key === selection?.key
              ? selection.caption
              : label && kind !== 'Drawing' && kind !== 'Page note'
                ? kind
                : ''
          const subtitle = (caption ? caption + ' · ' : '') + 'Page ' + page
          return (
            <button
              key={key}
              aria-current={active ? 'true' : undefined}
              aria-label={renderLabel && label ? label + ' ' + subtitle : undefined}
              onClick={() => choose(key)}
            >
              <span className="canvas-thumb">
                {renderPreview?.(key) ??
                  (preview ? <img alt="" src={preview} loading="lazy" /> : <Icon size={17} />)}
              </span>
              <span className="canvas-caption">
                <strong>
                  {label ? (renderLabel?.(label) ?? label) : kind}
                  {number && ' ' + number}
                </strong>
                <small>{subtitle}</small>
              </span>
              {active && <Check size={17} strokeWidth={2.2} />}
            </button>
          )
        })}
      </div>
    </div>
  )
}
