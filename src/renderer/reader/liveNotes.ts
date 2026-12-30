import { EditorState, StateEffect, StateField, type Range, type Text } from '@codemirror/state'
import {
  Decoration,
  EditorView,
  WidgetType,
  keymap,
  placeholder,
  type DecorationSet,
} from '@codemirror/view'
import { standardKeymap, history, historyKeymap, invertedEffects } from '@codemirror/commands'
import type { Root } from 'mdast'
import { visit } from 'unist-util-visit'
import { parseMarkdown } from '../../shared/markdown'
import type { Citation, Mark } from '../../shared/model'
import { renderFormula } from '../components/renderFormula'
import { noteChange, type NoteFormat } from './noteFormat'
import { editTextSources, originalTextSources } from './noteEdits'
import { markdownCopy, pastedMarkdown, rememberMarkdown } from './copied'

// Math is a view decoration. It never becomes part of the Markdown text,
// clipboard selection, undo stack, exported file or saved annotation.
class Formula extends WidgetType {
  constructor(
    readonly source: string,
    readonly display: boolean,
    readonly active: boolean,
    readonly target: number,
  ) {
    super()
  }
  eq(other: Formula) {
    return (
      this.source === other.source &&
      this.display === other.display &&
      this.active === other.active &&
      this.target === other.target
    )
  }
  toDOM(view: EditorView) {
    const el = document.createElement('span')
    el.className = this.active ? 'live-formula active-formula' : 'live-formula'
    if (this.display) el.classList.add('rendered-display')
    el.dataset.tex = this.source
    el.title = this.active ? 'Live formula preview' : 'Edit formula'
    renderFormula(el, this.source, this.display)
    el.addEventListener('mousedown', (event) => {
      if (event.button !== 0) return
      event.preventDefault()
      if (!this.active) {
        view.dispatch({ selection: { anchor: this.target }, scrollIntoView: true })
        view.focus()
      }
    })
    return el
  }
}

function decorate(doc: Text, root: Root, cursor: number) {
  const ranges: Range<Decoration>[] = []
  const current = doc.lineAt(cursor)
  const mark = (from: number, to: number, style: string) => {
    if (to > from) ranges.push(Decoration.mark({ class: 'md-' + style }).range(from, to))
  }
  const hide = (from: number, to: number) => {
    if (to > from) ranges.push(Decoration.replace({}).range(from, to))
  }
  visit(root, (node) => {
    const from = node.position?.start.offset
    const to = node.position?.end.offset
    if (from === undefined || to === undefined || from >= to || to > doc.length) return
    const onLine = from <= current.to && to >= current.from
    if (
      node.type === 'inlineMath' ||
      node.type === 'math' ||
      (node.type === 'code' && node.lang === 'math')
    ) {
      const last = doc.lineAt(to)
      const start = doc.sliceString(from, Math.min(to, from + 2))
      const display = node.type !== 'inlineMath' || start === '$$' || start === '\\['
      const active = cursor >= from && cursor <= to
      const first = doc.lineAt(from)
      const target =
        node.type !== 'inlineMath' && first.number !== last.number
          ? first.to + 1
          : Math.min(to - 1, from + (start[0] === '$' && start !== '$$' ? 1 : 2))
      // Keep unfinished dollar fences editable. An open fence can otherwise
      // consume and hide every paragraph after the insertion point.
      if (
        node.type === 'math' &&
        start === '$$' &&
        (first.number === last.number || !/^\$\$+$/.test(last.text.trim()))
      ) {
        if (active) {
          const value =
            first.number === last.number ? first.text.slice(2).replace(/\$$/, '') : node.value
          if (value.trim())
            ranges.push(
              Decoration.widget({
                widget: new Formula(value.trim(), true, true, target),
                side: 1,
              }).range(current.to),
            )
        }
        return
      }
      const widget = new Formula(node.value.trim(), display, active, target)
      if (active) {
        mark(from, to, 'formula')
        // Keep the preview in the line's DOM so editing adjacent equations
        // preserves the newline between them, including during composition.
        ranges.push(Decoration.widget({ widget, side: 1 }).range(last.to))
      } else {
        ranges.push(Decoration.replace({ widget }).range(from, to))
      }
      return
    }
    if (node.type === 'heading') {
      mark(from, to, node.depth < 3 ? 'title' : 'heading')
      if (!onLine) {
        const prefix = doc.sliceString(from, Math.min(to, from + 12)).match(/^#{1,6}[ \t]+/)
        if (prefix) hide(from, from + prefix[0].length)
      }
    } else if (node.type === 'blockquote') {
      mark(from, to, 'quote')
    } else if (
      node.type === 'strong' ||
      node.type === 'emphasis' ||
      node.type === 'delete' ||
      node.type === 'link'
    ) {
      mark(from, to, node.type)
      if (!onLine && node.type !== 'link') {
        const begin = node.children[0]?.position?.start.offset
        const end = node.children.at(-1)?.position?.end.offset
        if (begin !== undefined && end !== undefined) {
          hide(from, begin)
          hide(end, to)
        }
      }
    } else if (node.type === 'text' && cursor === current.to && cursor === to && onLine) {
      // Preview an unfinished expression too, without inserting a closing
      // delimiter into the note. Exclude escapes, code and prices.
      const fragment = doc.sliceString(Math.max(from, current.from), cursor)
      const partial = fragment.match(/(?:^|[\s([{=])(\$\$?)([^$\n]+)$/)
      if (partial && /[A-Za-z\\^_]/.test(partial[2]) && !/^\d+[ .]\w/.test(partial[2])) {
        const widget = new Formula(partial[2].trim(), partial[1] === '$$', true, cursor)
        ranges.push(Decoration.widget({ widget, side: 1 }).range(cursor))
      }
    } else if (node.type === 'inlineCode' || node.type === 'code') {
      mark(from, to, 'code')
    }
  })
  return Decoration.set(ranges, true)
}

const liveMarkdown = StateField.define<{ tree: Root; marks: DecorationSet }>({
  create(state) {
    const tree = parseMarkdown(state.doc.toString())
    return { tree, marks: decorate(state.doc, tree, state.selection.main.head) }
  },
  update(value, tr) {
    const doc = tr.newDoc
    const cursor = tr.newSelection.main.head
    if (!tr.docChanged && (!tr.selection || cursor === tr.startState.selection.main.head))
      return value
    const tree = tr.docChanged ? parseMarkdown(doc.toString()) : value.tree
    return { tree, marks: decorate(doc, tree, cursor) }
  },
  provide: (field) => EditorView.decorations.from(field, (state) => state.marks),
})

export function createNoteEditor(
  parent: HTMLElement,
  initial: Mark,
  writtenAt: () => Citation[],
  change: (value: string, origins: Mark['textSources']) => void,
) {
  type Ranges = NonNullable<Mark['textSources']>
  let drag: { copy?: ReturnType<typeof markdownCopy> } | undefined
  const restore = StateEffect.define<Ranges>()
  const origins = StateField.define<Ranges>({
    create: () => originalTextSources(initial),
    update(previous, tr) {
      if (!tr.docChanged) return previous
      // CodeMirror groups adjacent typing, with the oldest inverse last.
      const restored = tr.effects.findLast((effect) => effect.is(restore))
      if (restored) return restored.value
      // Use the editor's positions even when text repeats. A drag can
      // insert before the selection and then remove its original copy.
      const drop = tr.isUserEvent('input.drop') || tr.isUserEvent('move.drop')
      const transfer = drop || tr.isUserEvent('input.paste')
      let before = tr.startState.doc.toString()
      let ranges = previous
      tr.changes.iterChanges((start, end, from, _to, text) => {
        const inserted = text.toString()
        const to = from + (end - start)
        const after = before.slice(0, from) + inserted + before.slice(to)
        const copied =
          transfer && inserted
            ? pastedMarkdown(initial.bookId, inserted, drop ? drag?.copy : undefined)
            : undefined
        ranges = editTextSources(before, ranges, after, copied?.sources ?? writtenAt(), {
          start: from,
          end: to,
          pasted: copied?.ranges,
        })
        before = after
      })
      return ranges
    },
  })
  return new EditorView({
    parent,
    doc: initial.note,
    extensions: [
      origins,
      invertedEffects.of((tr) => (tr.docChanged ? [restore.of(tr.startState.field(origins))] : [])),
      // CodeMirror runs its output filter for drags too. A drag must not
      // replace the origins of the text still on the clipboard.
      EditorView.domEventObservers({
        dragstart() {
          drag = {}
        },
        dragend() {
          drag = undefined
        },
      }),
      EditorView.clipboardOutputFilter.of((text, state) => {
        const range = state.selection.main
        const { from, to } = range.empty ? state.doc.lineAt(range.head) : range
        const copy = markdownCopy(
          initial.bookId,
          text,
          state.field(origins),
          state.sliceDoc(from, to) === text ? from : undefined,
          range.empty,
        )
        if (drag) drag.copy = copy
        else rememberMarkdown(copy)
        return text
      }),
      history(),
      keymap.of([...historyKeymap, ...standardKeymap]),
      placeholder('Write a note…'),
      EditorView.contentAttributes.of({
        'aria-label': 'Note',
        'aria-keyshortcuts': 'Meta+E Meta+Enter Meta+S',
        spellcheck: 'true',
      }),
      EditorView.lineWrapping,
      liveMarkdown,
      EditorState.transactionFilter.of((tr) =>
        tr.newDoc.length > Math.max(30000, tr.startState.doc.length) ? [] : tr,
      ),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) change(update.state.doc.toString(), update.state.field(origins))
        if (
          (update.docChanged || update.selectionSet) &&
          update.view.hasFocus &&
          update.view.contentDOM.querySelector('.active-formula')
        ) {
          // Keep the result visible near the bottom of long notes, but
          // never scroll the insertion point off the top of the editor.
          update.view.requestMeasure({
            key: liveMarkdown,
            read(view) {
              const result = view.contentDOM.querySelector('.active-formula')
              const caret = view.coordsAtPos(view.state.selection.main.head)
              if (!result || !caret) return 0
              const bounds = view.scrollDOM.getBoundingClientRect()
              return Math.max(
                0,
                Math.min(
                  caret.top - bounds.top - 8,
                  result.getBoundingClientRect().bottom - bounds.bottom + 10,
                ),
              )
            },
            write(delta, view) {
              if (delta) view.scrollDOM.scrollTop += delta
            },
          })
        }
      }),
    ],
  })
}

export function formatNote(view: EditorView, kind: NoteFormat) {
  const { from, to } = view.state.selection.main
  const edit = noteChange(view.state.doc.toString(), from, to, kind)
  view.dispatch({
    changes: { from: edit.from, to: edit.to, insert: edit.text },
    selection: { anchor: edit.select, head: edit.until },
    scrollIntoView: true,
    userEvent: 'input.format',
  })
  view.focus()
}
