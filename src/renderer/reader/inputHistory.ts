import type { TextSpan } from '../../shared/model'

type Entry<T> = { text: string; value: T }
type Field = Pick<HTMLTextAreaElement, 'value' | 'selectionStart' | 'selectionEnd'>
type Input = Pick<InputEvent, 'inputType' | 'data'>

// A diff cannot tell which copy of a repeated word was removed. The native
// caret follows the insertion (or marks the deletion). Check both untouched
// sides before relying on it, since an IME can also move the selection.
function inputRange(
  before: string,
  { value, selectionStart, selectionEnd }: Field,
  { inputType, data }: Input,
): TextSpan | undefined {
  if (selectionStart !== selectionEnd) return
  const inserted = inputType?.startsWith('delete')
    ? ''
    : inputType === 'insertLineBreak'
      ? '\n'
      : data
  if (inserted == null) return
  const start = selectionStart - inserted.length
  const end = selectionStart + before.length - value.length
  if (start >= 0 && end >= start && before.slice(0, start) + inserted + before.slice(end) === value)
    return { start, end }
}

// Native textareas group keystrokes, and an Undo can cross several input
// events. Restore the ranges for the value the browser actually reinstated.
export class InputHistory<T> {
  private past: Entry<T>[] = []
  private future: Entry<T>[] = []

  change(before: string, value: T, field: Field, event: Input, edit: (range?: TextSpan) => T): T {
    const type = event.inputType
    if (type === 'historyUndo' || type === 'historyRedo') {
      const redo = type === 'historyRedo'
      const from = redo ? this.future : this.past
      const to = redo ? this.past : this.future
      const index = from.findLastIndex((entry) => entry.text === field.value)
      if (index >= 0) {
        const [match, ...group] = from.splice(index)
        to.push({ text: before, value }, ...group.reverse())
        return match.value
      }
    }
    this.future = []
    this.past.push({ text: before, value })
    if (this.past.length > 100) this.past.shift()
    return edit(inputRange(before, field, event))
  }
}
