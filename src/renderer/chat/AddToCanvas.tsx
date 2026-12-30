import { useState } from 'react'
import { ChevronDown, Plus } from 'lucide-react'
import type { ChatVisual, Mark } from '../../shared/model'
import { pageSize } from '../../shared/tablet'
import { CanvasList } from '../canvas/CanvasList'
import { Pop } from '../components/UI'

export type VisualTargets = {
  page: number
  canvases: Mark[]
  pageFor: (mark: Mark) => number
  add: (reply: string, visual: ChatVisual, mark?: Mark) => void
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
  const { page, canvases, pageFor, add } = targets
  const [open, setOpen] = useState(false)
  const [offset, setOffset] = useState(0)
  function choose(mark?: Mark) {
    setOpen(false)
    close()
    add(reply, visual, mark)
  }
  const button = (
    <button
      type="button"
      className="text-btn add-visual"
      aria-description={'Add ' + visual.title + ' to a canvas note'}
      onClick={canvases.length ? undefined : () => choose()}
    >
      <Plus size={15} /> Add to canvas
      {!!canvases.length && <ChevronDown size={13} />}
    </button>
  )
  if (!canvases.length) return button
  return (
    <Pop
      label="Choose a canvas"
      className="desktop-picker"
      align="start"
      autofocus
      open={open}
      onOpenChange={(value) => {
        setOffset(0)
        setOpen(value)
      }}
      trigger={button}
    >
      {open && (
        <CanvasList
          list={{
            blank: { key: '', page },
            offset,
            more: offset + pageSize < canvases.length,
            choices: canvases.slice(offset, offset + pageSize).map((mark) => ({
              key: mark.id,
              page: pageFor(mark),
              kind: 'Drawing',
              label: mark.canvas?.label,
              preview: mark.canvas?.preview,
              active: false,
            })),
          }}
          load={setOffset}
          choose={(key) => choose(canvases.find((mark) => mark.id === key))}
        />
      )}
    </Pop>
  )
}
